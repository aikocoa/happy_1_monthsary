import { Color, Vector3 } from 'three'
import type { Add } from './surface'

const { PI, sin, cos, abs, exp, min, max } = Math
const TAU = 2 * PI
const waist = -2.3
const ramp = (x: number) => min(1, max(0, x))
const bell = (x: number) => exp(-x * x)
const crease = (a: number) => (2 * Math.asin(sin(a))) / PI
const polar = (a: number, y: number, r: number) => new Vector3(r * sin(a), y, r * cos(a))

// A cut runs up from the tucked corner to a high point, then down to
// the opposite edge. The panels overlap in pairs at the front and back.
interface Cut {
  angle: number
  sweep: number
  corner: number
  low: number
  peak: number
  end: number
  lift: number
  tone: string
}

const cuts: Cut[] = [
  {
    angle: 1.08,
    sweep: 1.32,
    corner: 0.45,
    low: 0.26,
    peak: 1.2,
    end: 0.18,
    lift: -0.01,
    tone: '#e8c2c8',
  },
  {
    angle: -1.1,
    sweep: -1.3,
    corner: 0.56,
    low: 0.37,
    peak: 1.14,
    end: 0.31,
    lift: -0.03,
    tone: '#e6bbc2',
  },
  {
    angle: PI + 0.2,
    sweep: -1.19,
    corner: 0.69,
    low: -0.19,
    peak: 0.98,
    end: 0.46,
    lift: 0.04,
    tone: '#cc90a3',
  },
  {
    angle: PI - 0.22,
    sweep: 1.23,
    corner: 0.77,
    low: -0.25,
    peak: 0.89,
    end: 0.34,
    lift: 0.11,
    tone: '#daa6b6',
  },
  {
    angle: 0.35,
    sweep: -1.72,
    corner: 0.81,
    low: -0.5,
    peak: 1.04,
    end: 0.57,
    lift: 0.08,
    tone: '#d793aa',
  },
  {
    angle: -0.6,
    sweep: 1.94,
    corner: 0.84,
    low: -0.97,
    peak: 1.0,
    end: 0.51,
    lift: 0.17,
    tone: '#d79bb0',
  },
]

function panel(add: Add, cut: Cut, index: number, liner: boolean) {
  const { angle, sweep, corner, low, peak, end, lift } = cut
  const side = Math.sign(sweep)
  const start = 26 + 0.77 * index - (liner ? 0.24 : 0)
  const tone = new Color(liner ? '#f6e3dc' : cut.tone)
  const selvedge = new Color('#fff2e9')
  const peakV = corner - (liner ? 0.115 : 0)
  const folds = (u: number, v: number) => {
    const a = 15 * v + index + 1.7 * (1 - u)
    // Two pitches of pleats converge toward the cinched waist.
    return 0.71 * crease(a) + 0.29 * crease(a * 1.78 + 2 * u)
  }
  add({
    kind: 'paper',
    rows: liner ? 6 : 20,
    cols: 36,
    start,
    duration: 2.9,
    point(u, v, t) {
      const s = liner ? 0.8 + 0.2 * u : u
      const loose = 1 - t
      const cutY =
        v < peakV ? low + ((peak - low) * v) / peakV : peak + ((end - peak) * (v - peakV)) / (1 - peakV)
      const dy = s * (cutY - waist + (liner ? 0.15 : 0))
      const a = angle + sweep * v + side * (1 - s) * (0.074 - 0.095 * v) + loose * side * (0.5 * v - 0.95)
      const lap = index === 3 || index === 5 ? 0.135 * ramp(2 - 3 * v) : 0
      const r =
        0.453 +
        dy * (1.0 - 0.069 * dy) +
        s * (lift + lap + 0.12 * folds(s, v) - (liner ? 0.34 : 0)) +
        loose * s * (0.58 + 0.44 * v)
      const p = polar(a, waist + dy * (1 - loose * (0.28 + 0.27 * v)), r)
      p.z *= 1 - 0.09 * s
      return p
    },
    color(u, v) {
      const s = liner ? 0.8 + 0.2 * u : u
      const fold = folds(s, v)
      const shade =
        0.58 + 0.34 * s + 0.26 * fold - 0.17 * bell((v - 0.97) / 0.03) + 0.22 * bell((v - 0.015) / 0.018)
      const edge = ramp((u - (liner ? 0.92 : 0.982)) * (liner ? 13 : 58))
      return tone
        .clone()
        .multiplyScalar(shade)
        .lerp(selvedge, edge * 0.79)
    },
    arrival: (u, v) => start + (liner ? 1.26 + 0.38 * u : 0.16 + 1.7 * u) + 0.75 * v,
  })
}

function skirt(add: Add) {
  // Pleated paper flares below the band and tucks under the cut stems.
  const edge = (a: number) => 0.97 + 0.115 * crease(8 * a + sin(3 * a)) + 0.06 * sin(11 * a)
  const hem = (a: number) => -3.4 + 0.144 * crease(5 * a) + 0.062 * sin(7 * a)
  add({
    kind: 'paper',
    rows: 11,
    cols: 80,
    start: 29.2,
    duration: 3.2,
    point(u, v, t) {
      const a = v * TAU + 0.17 * u
      const r = 0.45 + (edge(a) - 0.45) * u
      return polar(a + (1 - t) * 0.67, waist + (hem(a) - waist) * u, r + 0.34 * (1 - t))
    },
    color: (u, v) =>
      new Color('#d892a8').multiplyScalar(0.75 + 0.53 * (edge(v * TAU + 0.17 * u) - 0.97) + 0.13 * u),
    arrival: (u, v) => 29.4 + 1.36 * u + 1.1 * v,
  })
  add({
    kind: 'paper',
    rows: 8,
    cols: 80,
    start: 30.5,
    duration: 2.2,
    point(u, v, t) {
      const a = v * TAU + 0.17
      const y = hem(a) * (1 - u) - 3.29 * u
      return polar(a + 0.67 * (1 - t), y - 0.3 * u * (1 - t), edge(a) * (1 - u) + 0.34 * (1 - t))
    },
    color: (_, v) => new Color('#b6778b').multiplyScalar(0.68 + 0.24 * crease(9 * TAU * v)),
    arrival: (u, v) => 30.77 + 0.85 * u + 1.1 * v,
  })
}

// The warp follows a curved path and the weft rotates about its tangent.
// A shallow crosswise flute catches the light along the satin selvedges.
type Path = (u: number, loose: number) => Vector3
function strip(path: Path, u: number, v: number, t: number, half: number, roll: number, side: number) {
  const p = path(u, 1 - t)
  const tangent = path(u + 0.001, 1 - t)
    .sub(path(u - 0.001, 1 - t))
    .normalize()
  const across = new Vector3(-tangent.y, tangent.x, 0)
    .normalize()
    .multiplyScalar(side)
    .applyAxisAngle(tangent, side * roll)
  const normal = tangent.cross(across).multiplyScalar(side)
  const w = 2 * v - 1
  return p
    .addScaledVector(across, half * w)
    .addScaledVector(normal, half * (0.12 * cos(4 * w) + 0.055 * sin(8 * w + u * 5)))
}

function satin(u: number, v: number, shine: number) {
  const rim = bell((abs(2 * v - 1) - 0.94) / 0.058)
  const glint = 0.52 * shine + 0.25 * bell((v - 0.32 - 0.14 * sin(4 * u)) / 0.11)
  return new Color('#bc537e').lerp(new Color('#ffd6e1'), ramp(glint + 0.68 * rim))
}

function bow(add: Add, side: number) {
  const offset = side === 1 ? 0.34 : 0
  const loop: Path = (u, loose) => {
    const s = sin(PI * u)
    return new Vector3(
      side * (0.025 + s * (1.14 + side * 0.065 + 0.31 * loose) - 0.066 * sin(TAU * u)),
      waist + s * (0.301 - 0.052 * side) + 0.251 * sin(TAU * u) + 0.17 * loose,
      0.82 + 0.188 * s + 0.166 * sin(TAU * u) + 0.37 * loose,
    )
  }
  add({
    kind: 'ribbon',
    rows: 38,
    cols: 12,
    density: 1.7,
    start: 33.9 + offset,
    duration: 2.86,
    point: (u, v, t) =>
      strip(
        loop,
        u,
        v,
        t,
        0.074 + 0.15 * sin(u * PI) ** 0.72,
        0.21 - 0.54 * sin(PI * u) + 1.12 * ramp(3 * (u - 0.32)),
        side,
      ),
    color: (u, v) =>
      satin(u, v, bell((u - 0.36) * 10) + 0.6 * bell((u - 0.85) * 15)).multiplyScalar(
        0.7 + 0.46 * sin(PI * u) - 0.36 * ramp((u - 0.49) * 7),
      ),
    arrival: (u, v) => 33.9 + offset + 1.87 * u + 0.06 * v,
  })

  const tail: Path = (u, loose) =>
    new Vector3(
      side * (0.05 + (0.94 + 0.11 * side) * u - 0.131 * sin(PI * 2 * u) + 0.55 * loose * u),
      waist - (1.37 - 0.115 * side) * u + loose * (0.12 + 0.31 * u),
      0.74 + 0.29 * u + 0.112 * sin(TAU * u) + 0.35 * loose * u,
    )
  add({
    kind: 'ribbon',
    rows: 22,
    cols: 12,
    density: 1.6,
    start: 35.25 + offset,
    duration: 2.35,
    point(u, v, t) {
      const p = strip(tail, u, v, t, 0.115 + 0.132 * u, 0.64 * sin(TAU * u + side * 0.7 * t), side)
      p.y += (0.2 * (1 - abs(2 * v - 1)) + 0.048 * (2 * v - 1)) * ramp(5 * u - 4)
      return p
    },
    color: (u, v) =>
      satin(u, v, bell(9 * (u - 0.32)) + 0.83 * bell(11 * (u - 0.829))).multiplyScalar(
        0.54 + 0.55 * ramp(3.6 * u),
      ),
    arrival: (u, v) => 35.33 + offset + 1.69 * u + 0.13 * v,
  })
}

function ribbon(add: Add) {
  add({
    kind: 'ribbon',
    rows: 52,
    cols: 10,
    density: 1.4,
    start: 33,
    duration: 2.54,
    point(u, v, t) {
      const y = 0.31 * (v - 0.5) + 0.031 * sin(TAU * u)
      const cinch = bell(24 * min(u, 1 - u))
      const r = 0.545 + 3.9 * y * y + 0.01 * sin(3 * PI * v) + 0.264 * cinch
      return polar(TAU * u, waist + y, r + 0.42 * (1 - t))
    },
    color: (u, v) => satin(u, v, 0.74 * bell((v - 0.71) * 20)),
    arrival: (u, v) => 33 + 1.71 * u + 0.23 * v,
  })
  bow(add, -1)
  bow(add, 1)
  add({
    kind: 'ribbon',
    rows: 20,
    cols: 10,
    density: 2,
    start: 35.28,
    duration: 1.95,
    point(u, v, t) {
      const w = 2 * v - 1
      const r = 0.18 + 0.022 * cos(4.4 * w) + 0.034 * w * w + 0.145 * (1 - t)
      return new Vector3(
        0.164 * w + 0.037 * sin(TAU * u),
        waist + r * sin(TAU * u),
        0.856 + r * cos(TAU * u) + 0.11 * (1 - t),
      )
    },
    color: (u, v) => satin(u, v, 0.73 * bell((u - 0.103) / 0.107)),
    arrival: (u, v) => 35.55 + 0.83 * u + 0.24 * v,
  })
}

export function wrap(add: Add) {
  cuts.forEach((cut, i) => {
    panel(add, cut, i, true)
    panel(add, cut, i, false)
  })
  skirt(add)
  ribbon(add)
}
