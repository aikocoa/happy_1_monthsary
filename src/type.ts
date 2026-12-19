import { CanvasTexture, LinearMipMapLinearFilter, InstancedBufferAttribute } from 'three'

export const readingFace = '"Source Serif", Georgia, serif'

// Indices count UTF-16 units, just like the offsets accepted by DOM Range.
// Keep each grapheme intact, including any combining marks.
export function indexText(text: string) {
  const visible: { offset: number; glyph: number }[] = []
  const values: string[] = []
  const atlas = new Map<string, number>()
  for (const { segment, index } of new Intl.Segmenter(undefined, { granularity: 'grapheme' }).segment(
    text,
  )) {
    if (/^\s+$/u.test(segment)) continue
    if (!atlas.has(segment)) {
      atlas.set(segment, values.length)
      values.push(segment)
    }
    visible.push({ offset: index, glyph: atlas.get(segment)! })
  }
  if (!values.length || values.length > 400) throw Error('Use native reading')
  return { visible, values, side: Math.ceil(Math.sqrt(values.length)) }
}

type Index = ReturnType<typeof indexText>
export function makeAtlas({ values, side }: Index, reading: boolean) {
  const canvas = document.createElement('canvas')
  const cell = 96
  canvas.width = canvas.height = cell * side
  const ctx = canvas.getContext('2d')!
  ctx.fillStyle = '#fff'
  ctx.font = reading ? '64px ' + readingFace : 'bold 72px "Courier New", monospace'
  ctx.textAlign = 'center'
  ctx.textBaseline = 'alphabetic'
  const metrics = ctx.measureText('Hg')
  const shift = (metrics.fontBoundingBoxAscent - metrics.fontBoundingBoxDescent) / 2
  values.forEach((glyph, i) => {
    const x = cell * ((i % side) + 0.5),
      y = cell * (Math.floor(i / side) + 0.5)
    ctx.fillText(glyph, x, y + (shift || 21), 86)
  })
  const map = new CanvasTexture(canvas)
  map.minFilter = LinearMipMapLinearFilter
  return map
}

export function assign(index: Index, ids: InstancedBufferAttribute, baseCount: number) {
  const { visible } = index
  if (visible.length > baseCount) throw Error('Use native reading')
  let seed = 0x41ad31
  function random() {
    seed ^= seed << 13
    seed ^= seed >>> 17
    seed ^= seed << 5
    return (seed >>> 0) / 4294967296
  }
  const originals = Uint32Array.from({ length: baseCount }, (_, i) => i)
  for (let i = baseCount - 1; i > 0; i--) {
    const j = Math.floor(random() * (i + 1))
    const x = originals[i]
    originals[i] = originals[j]
    originals[j] = x
  }
  // The batch number and quad index form a stable key. A signed source offset distinguishes a
  // decorative copy (-offset-1) from the one canonical instance per glyph.
  for (let i = 0; i < ids.count; i++) {
    const { glyph, offset } = visible[Math.floor(random() * visible.length)]
    ids.setXY(i, glyph, -offset - 1)
  }
  visible.forEach(({ glyph, offset }, i) => ids.setXY(originals[i], glyph, offset))
  return originals.subarray(0, visible.length)
}

export function layout(
  node: Text,
  index: Index,
  originals: Uint32Array,
  targets: InstancedBufferAttribute,
) {
  const range = document.createRange()
  const style = getComputedStyle(node.parentElement!)
  const em = parseFloat(style.fontSize),
    height = innerHeight
  targets.array.fill(0)
  for (let i = 0; i < originals.length; i++) {
    const entry = index.visible[i]
    range.setStart(node, entry.offset)
    range.setEnd(node, entry.offset + index.values[entry.glyph].length)
    const rect = range.getBoundingClientRect()
    if (rect.top > height + em) break
    const x = (rect.left + rect.right - innerWidth) / height
    const y = 1 - (rect.top + rect.bottom) / height
    targets.setXYZW(
      originals[i],
      x,
      y,
      (3 * em) / height,
      Math.min(1, rect.top / height) * 0.9 + (0.1 * rect.left) / innerWidth,
    )
  }
  targets.needsUpdate = true
}
