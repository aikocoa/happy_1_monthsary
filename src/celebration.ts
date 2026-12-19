// The canvas only defines sampling boundaries. The renderer still draws each
// mark with the glyph and source index it had on the bouquet.
function titleMask() {
  const canvas = document.createElement('canvas')
  const width = (canvas.width = 2048)
  const height = (canvas.height = 576)
  const ctx = canvas.getContext('2d', { willReadFrequently: true })!
  const face = '"Instrument Serif", Georgia, "Times New Roman", serif'

  function line(text: string, tracking: number, span: number) {
    ctx.font = `200px ${face}`
    const steps = [...text].map((ch) => ctx.measureText(ch).width + tracking)
    const advance = steps.reduce((sum, n) => sum + n, 0) - tracking
    const scale = span / advance
    const metrics = ctx.measureText(text)
    const ascent = metrics.actualBoundingBoxAscent
    return {
      height: scale * (ascent + metrics.actualBoundingBoxDescent),
      draw(top: number) {
        ctx.save()
        ctx.translate((width - span) / 2, top + scale * ascent)
        ctx.scale(scale, scale)
        let x = 0
        for (let i = 0; i < text.length; ++i) {
          ctx.fillText(text[i], x, 0)
          x += steps[i]
        }
        ctx.restore()
      },
    }
  }

  const first = line('HAPPY ONE MONTH', 52, width * 0.82)
  const second = line('ANNIVERSARY', 20, width * 0.98)
  const gap = 64
  const top = (height - first.height - second.height - gap) / 2
  first.draw(top)
  second.draw(top + first.height + gap)
  const pixels = ctx.getImageData(0, 0, width, height).data
  const active = []
  for (let i = 0; i < width * height; ++i) {
    if (pixels[4 * i + 3] > 127) active.push(i)
  }
  if (!active.length) throw new Error('Text sampling unavailable')
  return { active: Uint32Array.from(active), width, height }
}

let mask: ReturnType<typeof titleMask> | undefined

/** The same prefix is usable at every detail level. xy is a title position or
 * a local burst vector. z selects the choreography and w controls particle lag.
 */
export function celebration(count: number, aspect: number): Float32Array {
  const { active, width, height } = (mask ??= titleMask())
  const scale = Math.min(1.8 * aspect, 2.08) / width
  const result = new Float32Array(count * 4)
  let state = 0x6a09e667
  function random() {
    state ^= state << 13
    state ^= state >>> 17
    state ^= state << 5
    return (state >>> 0) / 4294967296
  }
  let cursor = 0.5
  for (let offset = 0; offset < result.length; offset += 4) {
    const seed = random()
    const id = Math.max(0, Math.ceil(random() * 25) - 19)
    if (id === 0) {
      // Golden-ratio stride for even coverage at any budget, then subpixel
      // jitter inside the chosen cell to avoid a visible grid.
      cursor += 0.6180339887498949
      if (cursor >= 1) cursor--
      const pixel = active[Math.floor(cursor * active.length)]
      result[offset] = ((pixel % width) + random() - width / 2) * scale
      result[offset + 1] = (height / 2 - Math.floor(pixel / width) - random()) * scale
    } else {
      // Curved pairs of tepal edges, a secondary whorl and fine flying pollen.
      // The other two blooms break into narrower, weeping chrysanthemum rays.
      const lily = id !== 2 && id !== 4
      const rays = lily ? 6 : 13 + id
      const ray = Math.floor(random() * rays)
      const inner = seed < 0.29
      const pollen = seed > 0.84
      const along = 0.07 + 0.91 * Math.sqrt(random())
      const phase = (2 * Math.PI * (ray + (inner ? 0.5 : 0))) / rays
      const side = random() < 0.5 ? -1 : 1
      const edge = side * (lily ? 0.235 : 0.032) * Math.sin(Math.PI * along)
      const spread = pollen ? 0.82 : 0.024 + 0.11 * random() ** 4
      const twist = (id % 2 ? 1 : -1) * (0.26 + 0.1 * Math.sin(phase)) * along
      const angle = id * 2.4 + phase + edge + twist + (random() - 0.5) * spread
      const length = along * (inner ? 0.64 : 1) * (0.94 + 0.06 * Math.cos(phase * 3 + id))
      result[offset] = Math.cos(angle) * length
      result[offset + 1] = Math.sin(angle) * length
    }
    result[offset + 2] = id
    result[offset + 3] = seed
  }
  return result
}

export const celebrationShader = /* glsl */ `
void celebrate(vec4 target, float seconds, float aspect, out vec2 position,
               out vec3 ink, out float size, out float alpha) {
  float seed = target.w;
  float span = min(aspect * 1.8, 2.08);
  if (target.z < .5) {
    position = target.xy;
    float tint = smoothstep(-.06, .07, -position.y / span);
    ink = mix(vec3(1., .938, .849), vec3(1., .69, .79), tint);
    ink *= .83 + .17 * seed;
    size = max(.0012, .0024 * span / 2.08);
    alpha = 1.;
    return;
  }

  // Centre, radius, and launch time. The clear strip around y = 0 protects
  // the lettering even as the sparks fall. All paths are in height units.
  int id = int(target.z);
  vec4 cue;
  if      (id == 1) cue = vec4(-.48,  .60, .291, .12);
  else if (id == 2) cue = vec4( .38,  .63, .325, 1.71);
  else if (id == 3) cue = vec4( .52, -.54, .228, 3.02);
  else if (id == 4) cue = vec4(-.39, -.565, .286, 5.04);
  else if (id == 5) cue = vec4(-.14,  .63, .337, 6.67);
  else              cue = vec4( .29,  .54, .233, 8.34);
  float portrait = 1. - smoothstep(.45, 1., aspect);
  float radius = min(cue.z, aspect * cue.z * 1.77);
  vec2 center = vec2(cue.x * min(aspect, 2.) * (1. - .35 * portrait),
                     cue.y * (1. - .13 * portrait));
  float age = seconds - cue.w;
  float lag = fract(71.63 * seed);
  float burst = age - .93 - .18 * lag;
  float rise = clamp(1. + burst, 0., 1.);
  float flight = max(burst, 0.);
  float opening = 1. - exp(-2.04 * flight);
  float arc = .12 * opening + flight * .067;
  if (id == 1 || id == 4) arc *= -1.;
  vec2 plume = mat2(cos(arc), sin(arc), -sin(arc), cos(arc)) * target.xy;
  plume.y *= .91 + .08 * seed;
  float depth = .80 + .20 * lag;
  vec2 lift = vec2(.061 * sin(3.14159 * rise), -.375 * (1. - rise) * (1. - rise));
  float gravity = 1. - exp(-.19 * flight * flight);
  vec2 drift = vec2(.031 * opening, -.073 * gravity) * depth;
  position = center + lift + drift + plume * radius * (.013 + opening);
  float d = length(target.xy);
  vec3 ivory = vec3(1., .93, .81);
  vec3 pink = mix(vec3(.82, .285, .486), vec3(1., .738, .818), lag);
  if (id == 2 || id == 5) pink = mix(pink, ivory, .46);
  ink = mix(ivory, pink, smoothstep(.14, .68, d * opening));
  if (seed > .84) ink = mix(ivory, vec3(1., .72, .42), lag);
  size = .0045 * depth * (.79 + .32 * radius / .33);
  // Only a thin strand is visible during ascent. Stagger each release and
  // leave a few faint embers for the return to the opening field.
  float release = smoothstep(.0, .32, flight);
  float fade = smoothstep(1.23 + .56 * seed, 2.83 + .51 * seed, flight);
  float strand = 1. - smoothstep(.018, .053, seed);
  alpha = smoothstep(.0, .31, age) * mix(strand, .92, release)
        * mix(1., .025 * lag, fade);
}
`
