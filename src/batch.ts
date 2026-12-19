import {
  BufferAttribute,
  DataTexture,
  FloatType,
  InstancedBufferGeometry,
  RGBAFormat,
  RGFormat,
} from 'three'

// Some drivers implement each tiny instance as a separate internal draw.
// Give one hardware instance a page of 256 indexed quads. Every glyph still
// has its own source ID, trajectory, surface and quad. The vertex shader
// fetches only the tables needed by the current phase.
export const batchSize = 256
export const rowSize = 1024
export function pages(tables: InstancedBufferGeometry) {
  const geometry = new InstancedBufferGeometry()
  const indices: number[] = []
  const corners: number[] = []
  for (let j = 0; j < batchSize; j++) {
    const i = 4 * j
    corners.push(-0.5, -0.5, 0, 0.5, -0.5, 0, 0.5, 0.5, 0, -0.5, 0.5, 0)
    indices.push(i, i + 1, i + 2, i, i + 2, i + 3)
  }
  geometry.setIndex(indices)
  geometry.setAttribute('position', new BufferAttribute(new Float32Array(corners), 3))
  const records = tables.getAttribute('identity').count
  const height = records / rowSize
  const axes = new Uint8Array(records * 4 * 6)
  for (let i = 0; i < 6; i++) {
    const name = (i < 3 ? 'normal' : 'across') + (i % 3)
    const data = tables.getAttribute(name).array
    tables.deleteAttribute(name)
    for (let src = 0, dst = i * records * 4; src < data.length; src += 3, dst += 4) {
      axes[dst] = 128 + data[src]
      axes[dst + 1] = 128 + data[src + 1]
      axes[dst + 2] = 128 + data[src + 2]
    }
  }
  const frames = new DataTexture(axes, rowSize, height * 6)
  frames.needsUpdate = true
  function floats(name: string) {
    const a = tables.getAttribute(name)
    const value = new DataTexture(
      a.array as Float32Array,
      rowSize,
      height,
      a.itemSize === 2 ? RGFormat : RGBAFormat,
      FloatType,
    )
    value.needsUpdate = true
    return { value }
  }
  return {
    geometry,
    uniforms: {
      frames: { value: frames },
      rows: { value: height },
      activeCount: { value: 0 },
      poseA: floats('pose0'),
      poseB: floats('pose1'),
      poseC: floats('pose2'),
      pigment: floats('ink'),
      sheet: floats('surface'),
      source: floats('identity'),
      celebrationTable: floats('party'),
      landing: floats('reading'),
    },
  }
}
