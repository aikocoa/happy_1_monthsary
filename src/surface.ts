import {
  BufferGeometry,
  InstancedBufferAttribute,
  InstancedBufferGeometry,
  Mesh,
  Group,
  MeshBasicMaterial,
  DoubleSide,
  Vector3,
  Color,
} from 'three'
import { lilies } from './lilies'
import { rowSize } from './batch'
import { wrap } from './wrap'

const materials = ['stem', 'leaf', 'bud', 'petal', 'centre', 'paper', 'ribbon'] as const
type Sheet = {
  kind: (typeof materials)[number]
  flower?: number
  rows: number
  cols: number
  point(u: number, v: number, t: number): Vector3
  color(u: number, v: number): Color
  arrival(u: number, v: number): number
  start: number
  duration: number
  density?: number
}
export type Add = (sheet: Sheet) => void

function frame(s: Sheet, t: number) {
  const { rows, cols } = s
  const stride = cols + 1
  const points: Vector3[] = [],
    normals: Vector3[] = [],
    across: Vector3[] = []
  const indices: number[] = []
  for (let i = 0; i <= rows; i++)
    for (let j = 0; j <= cols; j++) {
      points.push(s.point(i / rows, j / cols, t))
      const k = i * stride + j
      if (i && j) indices.push(k - stride - 1, k - stride, k, k, k - 1, k - stride - 1)
    }
  for (let i = 0; i <= rows; i++)
    for (let j = 0; j <= cols; j++) {
      const k = i * stride + j
      const x = points[j < cols ? k + 1 : k]
        .clone()
        .sub(points[j ? k - 1 : k])
        .normalize()
      const y = points[i < rows ? k + stride : k].clone().sub(points[i ? k - stride : k])
      normals.push(new Vector3().crossVectors(x, y).normalize())
      across.push(x)
    }
  return { points, normals, across, indices }
}

// Stratify by measured lengths, not by raw parameter intervals. A tapered
// end gets fewer marks per row, and curved areas get more rows.
function measure(s: Sheet) {
  const end = frame(s, 1)
  const { rows, cols } = s
  const stride = cols + 1
  const length = [0]
  let area = 0
  for (let i = 0; i <= rows; i++) {
    let w = 0,
      h = 0
    for (let j = 0; j <= cols; j++) {
      const k = i * stride + j,
        p = end.points[k]
      if (j) w += p.distanceTo(end.points[k - 1])
      if (i) h += p.distanceTo(end.points[k - stride])
    }
    if (i) {
      length.push(length[i - 1] + h / stride)
      area += (w * h) / stride
    }
  }
  return { s, end, length, area: area * (s.density ?? 1) }
}

type Band = { row: number; count: number; u: number; across: number[]; pitch: number }
function bands(m: ReturnType<typeof measure>, step: number) {
  const { s, end, length } = m
  const { rows, cols } = s
  const pitch = step / Math.sqrt(s.density ?? 1)
  const n = Math.max(2, Math.round(length[rows] / (pitch * 1.18)))
  const result: Band[] = []
  let i = 1
  const p = new Vector3(),
    q = new Vector3()
  for (let row = 0; row < n; row++) {
    const d = (length[rows] * (row + 0.5)) / n
    while (i < rows && length[i] < d) i++
    const a = (d - length[i - 1]) / Math.max(0.000001, length[i] - length[i - 1])
    const across = [0]
    for (let j = 0; j <= cols; j++) {
      const k = (i - 1) * (cols + 1) + j
      p.lerpVectors(end.points[k], end.points[k + cols + 1], a)
      if (j) across.push(across[j - 1] + p.distanceTo(q))
      q.copy(p)
    }
    const count = Math.max(1, Math.round((across[cols] * 1.18) / pitch))
    result.push({ row, count, u: (i - 1 + a) / rows, across, pitch })
  }
  return result
}

export function sculpture(budget: number) {
  const surfaces: ReturnType<typeof measure>[] = []
  const add: Add = (s) => {
    surfaces.push(measure(s))
  }
  const centres = lilies(add)
  wrap(add)
  const step = Math.sqrt(surfaces.reduce((total, m) => total + m.area, 0) / budget)
  const samples = surfaces.map((m) => bands(m, step))
  // Successive checkerboard strata let us change the draw count without
  // reassigning characters. The first quarter always holds all originals.
  const tier = (row: number, col: number) => ((row & 1) === (col & 1) ? row & 1 : 2 + (row & 1))
  const counts = [0, 0, 0, 0]
  for (const rows of samples)
    for (const b of rows) for (let k = 0; k < b.count; k++) counts[tier(b.row, k)]++
  const offsets = [0, counts[0], counts[0] + counts[1], counts[0] + counts[1] + counts[2]]
  const levels = [offsets[1], offsets[2], offsets[3] + counts[3]]
  const count = Math.ceil(levels[2] / rowSize) * rowSize
  const proxy = new Group()
  const invisible = new MeshBasicMaterial({ side: DoubleSide, visible: false })
  const geometry = new InstancedBufferGeometry()
  function attribute(name: string, width: number, packed = false) {
    const array = packed ? new Int8Array(count * width) : new Float32Array(count * width)
    const a = new InstancedBufferAttribute(array, width, packed)
    geometry.setAttribute(name, a)
    return a
  }
  const poses = [0, 1, 2].map((i) => ({
    p: attribute('pose' + i, 4),
    n: attribute('normal' + i, 3, true),
    x: attribute('across' + i, 3, true),
  }))
  const ink = attribute('ink', 4),
    uv = attribute('surface', 4),
    ids = attribute('identity', 2)
  let seed = 183103
  const rng = () => (seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0) / 4294967296
  const p = new Vector3(),
    q = new Vector3(),
    col = new Color()
  surfaces.forEach(({ s, end }, index) => {
    const { rows, cols } = s
    const stages = [frame(s, 0), frame(s, 0.5), end]
    const proxyGeometry = new BufferGeometry()
    proxyGeometry.setFromPoints(end.points)
    proxyGeometry.setIndex(end.indices)
    const mesh = new Mesh(proxyGeometry, invisible)
    mesh.userData.flower = s.flower
    proxy.add(mesh)
    const stride = cols + 1
    for (const b of samples[index]) {
      const { u: baseU, across, count: n, pitch, row } = b
      let j = 1
      for (let k = 0; k < n; k++) {
        const id = offsets[tier(row, k)]++
        const dist = ((k + 0.5 + 0.14 * ((row % 2) * 2 - 1) + 0.2 * (rng() - 0.5)) * across[cols]) / n
        while (j < cols && across[j] < dist) j++
        const v = (j - 1 + (dist - across[j - 1]) / Math.max(1e-7, across[j] - across[j - 1])) / cols
        const u = baseU + (0.12 * rng() - 0.06) * Math.min(baseU, 1 - baseU, 1 / samples[index].length)
        const i = Math.min(rows - 1, Math.floor(u * rows)),
          c = i * stride + j - 1
        const a = u * rows - i,
          b1 = v * cols - j + 1
        function sample(grid: Vector3[]) {
          p.lerpVectors(grid[c], grid[c + 1], b1)
          q.lerpVectors(grid[c + stride], grid[c + stride + 1], b1)
          return p.lerp(q, a)
        }
        for (let h = 0; h < 3; h++) {
          const pose = poses[h],
            grid = stages[h]
          sample(grid.points)
          pose.p.setXYZW(
            id,
            p.x,
            p.y,
            p.z,
            h === 0 ? s.start : h === 1 ? s.duration : s.arrival(u, v) + 0.36 * (rng() - 0.5),
          )
          sample(grid.normals).normalize()
          pose.n.setXYZ(id, p.x, p.y, p.z)
          sample(grid.across).normalize()
          pose.x.setXYZ(id, p.x, p.y, p.z)
        }
        col.copy(s.color(u, v)).convertLinearToSRGB()
        ink.setXYZW(id, col.r, col.g, col.b, materials.indexOf(s.kind))
        uv.setXYZW(id, pitch, s.flower ?? -1, u, v)
      }
    }
  })
  // A soft visibility approximation from three area lights. Calculated on
  // the final samples only, then introduced gradually as each surface opens.
  const exposed = new Float32Array(count)
  for (const axis of [
    new Vector3(-0.63, 0.92, 0.68),
    new Vector3(0.42, 1, -0.37),
    new Vector3(0.73, 0.35, 0.46),
  ]) {
    axis.normalize()
    const right = new Vector3(axis.z, 0, -axis.x).normalize()
    const up = new Vector3().crossVectors(axis, right)
    const depth = new Float32Array(256 * 256).fill(-10)
    const bins = new Uint16Array(count),
      z = new Float32Array(count)
    for (let i = 0; i < count; i++) {
      p.fromBufferAttribute(poses[2].p, i)
      const cell = Math.floor(128 + 24 * p.dot(right)) + 256 * Math.floor(128 + 24 * p.dot(up))
      bins[i] = cell
      z[i] = p.dot(axis)
      depth[cell] = Math.max(z[i], depth[cell])
    }
    for (let i = 0; i < count; i++) {
      let sum = 0
      for (let dy = -256; dy <= 256; dy += 256)
        for (let dx = -1; dx <= 1; dx++)
          sum += Math.min(1, Math.max(0, (depth[bins[i] + dy + dx] - z[i] - 0.06) * 4))
      exposed[i] += sum / 27
    }
  }
  for (let i = 0; i < count; i++) {
    const shade = 1 - 0.43 * exposed[i]
    ink.setXYZ(i, ink.getX(i) * shade, ink.getY(i) * shade, ink.getZ(i) * shade)
  }
  return { geometry, proxy, centres, count, levels, ids }
}
