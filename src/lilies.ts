import { Color, CubicBezierCurve3, Vector3 } from 'three'
import type { Add } from './surface'

const { PI, sin, cos, abs, pow } = Math
const circle = PI * 2
const up = new Vector3(0, 1, 0)
const front = new Vector3(0, 0, 1)
const ink = (rgb: number) => new Color(rgb)
const blend = (a: number, b: number, f: number) => a + (b - a) * f
const fract = (x: number) => x - Math.floor(x)
const noise = (x: number) => fract(sin(x * 71.157 + 0.492) * 13513.438)
function ease(a: number, b: number, value: number) {
  const x = Math.min(1, Math.max(0, (value - a) / (b - a)))
  return x * x * (3 - 2 * x)
}

// A florist's pin map, from the outer skirt to the crown.
// Each tuple gives the calyx, flower axis, scale, roll, opening and first bloom time.
type Pin = [number, number, number, number, number, number, number, number, number, number]
const flowers: Pin[] = [
  [0.05, 1.08, 1.97, 0.03, 0.2, 0.98, 1.21, 1.4, 1.0, 20.0],
  [-1.49, 1.18, 1.37, -0.49, 0.25, 0.91, 1.05, 1.13, 0.93, 16.8],
  [1.42, 1.17, 1.32, 0.54, 0.22, 0.86, 1.03, 0.73, 0.89, 18.5],
  [-2.1, 1.51, 0.23, -0.86, 0.34, 0.42, 1.03, 0.46, 0.86, 18.0],
  [2.03, 1.42, 0.28, 0.85, 0.42, 0.35, 1.09, 0.19, 0.92, 15.4],
  [-1.8, 1.08, -0.96, -0.81, 0.15, -0.57, 0.96, 1.73, 0.81, 15.9],
  [1.72, 1.22, -1.06, 0.79, 0.31, -0.52, 0.99, 0.17, 0.96, 17.8],
  [-0.68, 1.24, -1.58, -0.39, 0.26, -0.88, 1.13, 1.43, 0.98, 16.0],
  [0.69, 1.2, -1.53, 0.25, 0.13, -0.96, 1.04, 1.15, 0.87, 18.9],
  [-0.79, 2.37, 1.12, -0.25, 0.53, 0.81, 1.08, 0.37, 0.97, 15.3],
  [0.87, 2.32, 1.23, 0.32, 0.59, 0.76, 1.03, 0.81, 0.94, 17.3],
  [1.31, 2.24, -0.24, 0.71, 0.69, -0.14, 1.01, 1.02, 0.81, 16.3],
  [0.5, 2.24, -1.18, 0.27, 0.73, -0.63, 1.03, 0.24, 0.92, 18.0],
  [-0.86, 2.26, -1.01, -0.51, 0.65, -0.55, 1.04, 0.62, 0.89, 15.0],
  [-1.3, 2.28, 0.04, -0.68, 0.72, -0.14, 1.02, 1.28, 0.71, 16.2],
  [0.06, 2.69, 0.03, 0.14, 0.98, 0.09, 1.13, 0.57, 0.95, 18.7],
]

// Slender unopened buds break up the rim at different heights.
const buds = [
  [-1.91, 1.93, 0.9, -0.62, 0.76, 0.19, 1.14],
  [2.06, 1.67, 0.96, 0.69, 0.7, 0.15, 0.98],
  [1.18, 2.45, 0.3, 0.5, 0.86, -0.06, 1.14],
  [-0.88, 2.56, -0.53, -0.42, 0.91, 0.03, 1.09],
  [-1.93, 1.57, -0.65, -0.44, 0.79, -0.43, 1.2],
  [0.04, 0.86, -1.91, -0.22, 0.91, -0.35, 0.92],
  [1.11, 1.63, -1.49, 0.48, 0.66, -0.61, 1.19],
]

function frame(axis: Vector3) {
  const x = new Vector3().crossVectors(abs(axis.y) > 0.94 ? front : up, axis).normalize()
  const y = new Vector3().crossVectors(axis, x)
  return (angle: number) => x.clone().multiplyScalar(cos(angle)).addScaledVector(y, sin(angle))
}

// Stems thread through the constriction in the paper then diverge towards each calyx.
function foliage(add: Add, base: Vector3, axis: Vector3, id: number) {
  const phi = id * 2.39996
  const offset = new Vector3(cos(phi), 0, sin(phi)).multiplyScalar(
    0.29 * Math.sqrt((id + 1) / (flowers.length + buds.length)),
  )
  const path = new CubicBezierCurve3(
    offset.clone().setY(-3.12),
    offset.clone().setY(-0.26),
    base.clone().addScaledVector(axis, -0.62).addScaledVector(up, -0.11),
    base,
  )
  const radius = 0.026 + 0.011 * noise(id)
  const start = 4 + 1.35 * noise(id + 1)
  add({
    kind: 'stem',
    rows: 20,
    cols: 8,
    density: 0.56,
    start,
    duration: 5,
    arrival: (u) => start + 4.68 * u,
    point(u, v) {
      const n = path.getTangent(u)
      const a = new Vector3().crossVectors(n, front).normalize()
      const b = new Vector3().crossVectors(n, a)
      return path
        .getPoint(u)
        .addScaledVector(a, radius * cos(circle * v))
        .addScaledVector(b, radius * sin(circle * v))
    },
    color: (u, v) => ink(0x385e46).lerp(ink(0x9aad83), 0.18 + 0.24 * u + 0.1 * sin(11 * circle * v)),
  })
  const azimuth = Math.atan2(base.z, base.x)
  for (let k = 0; k < (id < 12 ? 2 : 1); k++) {
    const seed = id * 2 + k
    const origin = path.getPoint((k ? 0.71 : 0.53) + 0.074 * noise(seed + 1))
    const theta = azimuth + (k ? -1 : 1) * (0.27 + noise(seed + 2) * 0.65)
    const length = (k ? 1.16 : 1.55) + 0.53 * noise(seed + 8)
    const width = 0.11 + 0.074 * noise(seed + 9)
    const side = new Vector3(-sin(theta), 0, cos(theta))
    const radial = new Vector3(cos(theta), 0, sin(theta))
    const rise = 0.94 + 0.52 * noise(seed + 11)
    const roll = 1.7 * noise(seed + 3) - 0.85
    const leafStart = 7.94 + noise(seed) * 3.26
    add({
      kind: 'leaf',
      rows: 23,
      cols: 8,
      density: 0.75,
      start: leafStart,
      duration: 3.4,
      arrival: (u) => leafStart + 2.84 * u,
      point(u, v, t) {
        const s = v * 2 - 1
        const f = 0.58 + 0.42 * t
        const w = width * (0.017 + pow(sin(PI * u), 0.8)) * (1.2 - 0.55 * u) * f
        const tilt = roll + 0.77 * u
        const fold = w * (abs(s) * 0.34 + 0.1 * s * s * sin(17 * u + seed))
        return origin
          .clone()
          .addScaledVector(radial, length * f * u * (0.42 + 0.49 * u))
          .addScaledVector(up, length * f * u * (rise - 0.47 * t * u) + s * w * sin(tilt) + fold)
          .addScaledVector(side, s * w * cos(tilt) + 0.18 * sin(PI * u) * roll)
      },
      color(u, v) {
        const d = abs(2 * v - 1)
        const vein = 1 - ease(0.02, 0.13, d)
        const stria = sin(d * 37 - u * 4) * 0.047
        return ink(0x234736).lerp(ink(0x9aad83), 0.14 * u + 0.23 * d + 0.42 * vein + stria)
      },
    })
  }
}

function bud(add: Add, base: Vector3, axis: Vector3, size: number, id: number) {
  const radial = frame(axis)
  const start = 10.6 + noise(id) * 4.28
  add({
    kind: 'bud',
    rows: 24,
    cols: 24,
    start,
    duration: 4,
    arrival: (u, v) => start + 2.85 * u + 0.33 * sin(circle * 3 * v),
    point(u, v, t) {
      const a = circle * v + 0.52 * u
      const lobe = 0.96 + 0.044 * cos(circle * 6 * v) + 0.034 * sin(circle * 3 * v)
      const width = (0.014 + 0.131 * pow(sin(PI * u), 0.54) * (1.19 - 0.37 * u)) * size
      return base
        .clone()
        .addScaledVector(axis, size * (0.44 + 0.56 * t) * u)
        .addScaledVector(radial(a), width * lobe * (0.55 + 0.45 * t))
        .addScaledVector(radial(id), 0.094 * sin(PI * u))
    },
    color(u, v) {
      const ridge = 0.5 + 0.5 * cos(circle * 6 * v)
      const pink = ease(0.24, 0.96, u + 0.19 * ridge)
      return ink(0x628057)
        .lerp(ink(0xe3e4af), ease(0.05, 0.48, u))
        .lerp(ink(0xee8eab), pink)
        .lerp(ink(0xb13a62), pink * ridge * 0.68)
    },
  })
}

// Jittered almond-shaped flecks taper away toward the tip.
function freckle(u: number, v: number, seed: number) {
  const x = u * 14
  const y = v * 15
  const cell = Math.floor(x) + Math.floor(y) * 31 + seed * 641
  if (noise(cell + 3) > 0.52 || u < 0.17 || u > 0.74) return 0
  const dx = fract(x) - 0.25 - noise(cell) * 0.5
  const dy = fract(y) - 0.25 - noise(cell + 1) * 0.5
  return (1 - ease(0.013, 0.078, dx * dx + 1.48 * dy * dy)) * (1 - ease(0.53, 0.74, u))
}

function pigment(u: number, v: number, seed: number, warmth: number) {
  const d = abs(2 * v - 1)
  const grain = 0.03 * sin(66 * v - 3 * u) + 0.017 * cos(137 * v + 4 * u)
  const venation = d + grain + 0.028 * sin(18 * u + seed)
  const heart = ink(0xa61c57).lerp(ink(0xd84478), warmth)
  const margin = ease(0.56, 0.94, venation + 0.27 * ease(0.84, 1, u))
  const hue = heart
    .lerp(ink(0xef83a8), 0.55 * ease(0.16, 0.66, venation) + 0.38 * u)
    .lerp(ink(0xfff3f7), margin)
    .lerp(ink(0xffc3d7), 0.22 * (1 - ease(0.012, 0.065, d)))
  const throat = 1 - ease(0.06, 0.28, u - 0.065 * d + grain)
  hue.lerp(ink(0x91a244).lerp(ink(0xffefc4), ease(0.04, 0.17, u)), throat)
  if (d < 0.78) hue.lerp(ink(0x740834), 0.95 * freckle(u, v, seed))
  return hue.multiplyScalar(0.65 + 0.35 * ease(0.06, 0.53, u))
}

function bloom(add: Add, pin: Pin, flower: number) {
  const [x, y, z, nx, ny, nz, size, roll, openness, time] = pin
  const base = new Vector3(x, y, z)
  const axis = new Vector3(nx, ny, nz).normalize()
  const radial = frame(axis)
  const warmth = noise(31 * flower + 17)
  foliage(add, base, axis, flower)

  for (let k = 0; k < 6; k++) {
    const seed = flower * 6 + k
    const outer = k % 2
    const phi = roll + (k * PI) / 3 + 0.11 * (noise(seed + 2) - 0.5)
    const out = radial(phi)
    const side = radial(phi + PI / 2)
    const curl = 0.11 + 0.18 * noise(seed + 49)
    const length = size * (0.94 + 0.13 * noise(seed + 1))
    const width = size * (0.363 - 0.049 * outer + 0.038 * noise(seed + 6))
    const twist = 0.76 * (noise(seed + 22) - 0.5)
    const start = time + (1 - outer) * 0.46 + 0.3 * noise(seed + 9)
    add({
      kind: 'petal',
      flower,
      rows: 32,
      cols: 16,
      density: 1.42,
      start,
      duration: 4.25,
      arrival: (u, v) => time - 4.4 + 3.17 * u + 0.51 * v + 0.45 * noise(seed),
      color: (u, v) => pigment(u, v, seed, warmth),
      point(u, v, t) {
        // Across × length faces the open throat so touched glyphs lift clear.
        const s = 1 - 2 * v
        const opening = t * openness
        const bell = sin(PI * u)
        const tight = size * (0.038 - 0.022 * u + 0.119 * pow(bell, 0.68))
        const r = length * (0.046 + 0.37 * u + 1.18 * u * u - 0.55 * u ** 3)
        const h = length * (1.19 * u - 0.42 * u * u - (0.37 + curl) * u ** 3 - 0.094 * outer * u)
        const w = width * (0.026 + pow(bell, 0.77) * (0.88 + 0.23 * u))
        const edge = s * s * (0.082 + 0.016 * sin(u * 26 + seed) + 0.01 * sin(u * 46))
        const ridge = 0.021 * Math.exp(-240 * (v - 0.5) ** 2)
        const fold = size * bell * (edge + ridge + s * u * twist * 0.36)
        // Closed overlapping tepals follow a spindle. Mid-bloom lifts the tips
        // into an erect funnel before extension, torsion and final recurvature.
        const spread = blend(tight * cos(0.58 * s), r - fold * (1 - u), opening)
        const span = blend(tight * sin(0.58 * s), s * w + twist * u * u * size * 0.29, opening)
        const height =
          blend(0.89 * size * u, h + fold * (0.6 + 0.4 * u), opening) +
          size * sin(PI * opening) * u * 0.33
        const p = base
          .clone()
          .addScaledVector(out, spread)
          .addScaledVector(side, span)
          .addScaledVector(axis, height)
        // Gently tuck the lowest tepals into the sides of the wrapping.
        if (flower !== 0 && p.y < 1.42) {
          const r = Math.hypot(p.x, p.z)
          const excess = r - 1.98 - 0.72 * p.y
          const pinch = (0.5 * (excess + Math.hypot(excess, 0.074)) * (1 - ease(1.22, 1.42, p.y))) / r
          p.x *= 1 - pinch
          p.z *= 1 - pinch
        }
        return p
      },
    })
  }
  centres(add, base, axis, size, roll, flower, time)
  return base.clone().addScaledVector(axis, size * 0.3)
}

function centres(
  add: Add,
  base: Vector3,
  axis: Vector3,
  size: number,
  roll: number,
  flower: number,
  time: number,
) {
  const radial = frame(axis)
  for (let k = 0; k < 7; k++) {
    const pistil = k === 6
    const seed = flower * 7 + k
    const a = roll + (k * PI) / 3 + 0.33 + 0.31 * noise(seed)
    const out = radial(a)
    const side = radial(a + PI / 2)
    const rise = pistil ? 0.733 : 0.51 + 0.161 * noise(seed + 1)
    const reach = pistil ? 0.043 : 0.183 + 0.131 * noise(seed + 4)
    const start = time + 2.36 + noise(seed + 1) * 0.57
    const filament = (u: number, t: number) =>
      base
        .clone()
        .addScaledVector(axis, size * rise * u * (0.6 + 0.4 * t))
        .addScaledVector(out, size * reach * u * (0.35 + 0.65 * u) * (0.24 + 0.76 * t))
        .addScaledVector(up, 0.04 * size * u ** 3)
    add({
      kind: 'centre',
      flower,
      rows: 15,
      cols: 6,
      density: 2.54,
      start,
      duration: 1.9,
      arrival: (u) => start + u * 1.1,
      point(u, v, t) {
        const radius = size * (pistil ? 0.021 : 0.013) * (1.23 - 0.42 * u)
        return filament(u, t).addScaledVector(radial(circle * v), radius)
      },
      color: (u) => ink(0xa1a965).lerp(ink(0xffefc8), ease(0.05, 0.56, u)),
    })
    const tilt = noise(seed + 12) * 0.86 - 0.43
    const long = side.clone().addScaledVector(out, tilt).addScaledVector(axis, 0.32).normalize()
    const short = new Vector3().crossVectors(long, axis).normalize()
    const normal = new Vector3().crossVectors(short, long)
    add({
      kind: 'centre',
      flower,
      rows: 10,
      cols: 10,
      density: 3.25,
      start,
      duration: 1.9,
      arrival: (u) => start + 1.1 + 0.41 * u,
      point(u, v, t) {
        const q = u * 2 - 1
        const end = filament(1, t)
        if (pistil) {
          const lobes = 0.91 + 0.13 * cos(3 * circle * v)
          return end
            .addScaledVector(axis, size * 0.036 * q)
            .addScaledVector(radial(circle * v), size * 0.047 * lobes * (0.06 + sin(PI * u)))
        }
        const r = size * 0.029 * (0.1 + pow(sin(PI * u), 0.46))
        return end
          .addScaledVector(long, size * q * 0.092)
          .addScaledVector(short, r * cos(circle * v))
          .addScaledVector(normal, r * sin(circle * v) - size * q * q * 0.025)
      },
      color: (u, v) =>
        pistil
          ? ink(0xd4c673).lerp(ink(0xfaf2c5), u)
          : ink(0x8b361a).lerp(ink(0xee9039), 0.26 + 0.28 * sin(circle * v) ** 2 + 0.28 * u),
    })
  }
}

export function lilies(add: Add): Vector3[] {
  const centres = flowers.map((pin, i) => bloom(add, pin, i))
  buds.forEach(([x, y, z, nx, ny, nz, size], k) => {
    const base = new Vector3(x, y, z)
    const axis = new Vector3(nx, ny, nz).normalize()
    const id = k + flowers.length
    foliage(add, base, axis, id)
    bud(add, base, axis, size, id)
  })
  return centres
}
