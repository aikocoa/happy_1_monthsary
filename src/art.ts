import './art.css'
import {
  Color,
  DoubleSide,
  GLSL3,
  InstancedBufferAttribute,
  MathUtils,
  Mesh,
  OrthographicCamera,
  RawShaderMaterial,
  Scene,
  Vector3,
  Vector4,
  WebGLRenderer,
} from 'three'
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js'
import { batchSize, pages } from './batch'
import { Orbit } from './orbit'
import { sculpture } from './surface'
import { makeAtlas, indexText, layout, assign } from './type'
import { celebration } from './celebration'
import { vertex, fragment, occlusionVertex } from './shaders'

const formation = [
  [0, 'CHARACTER_GATHERING'],
  [4, 'STEM_GROWTH'],
  [8, 'LEAF_GROWTH'],
  [11, 'BUD_FORMATION'],
  [15, 'FLOWER_BLOOM'],
  [25.5, 'WRAPPING_FORMATION'],
  [33, 'RIBBON_FORMATION'],
  [41, 'BOUQUET_INSPECTION'],
] as const
const ending = [
  [0, 'BOUQUET_DISSOLUTION'],
  [6, 'ANNIVERSARY_FORMATION'],
  [10.8, 'TYPOGRAPHIC_FIREWORKS'],
  [25.8, 'CHARACTER_REASSEMBLY'],
  [41.5, 'LETTER_READING'],
] as const
type State = 'SCRAMBLED_CHARACTER_FIELD' | (typeof formation)[number][1] | (typeof ending)[number][1]
function cue<T extends string>(list: ReadonlyArray<readonly [number, T]>, t: number) {
  return list.findLast(([seconds]) => seconds <= t)![1]
}
const ease = MathUtils.smoothstep
const reduced = matchMedia('(prefers-reduced-motion: reduce)')
const night = [0x000000, 0x252326, 0x827977, 0xf2dcdb, 0xfff9ee, 0xffffff].map((hex) =>
  new Color(hex).convertLinearToSRGB(),
)
const sky = new Color()
function background(progress: number) {
  const k = progress * (night.length - 1),
    j = Math.min(night.length - 2, Math.floor(k))
  return sky.lerpColors(night[j], night[j + 1], k - j).convertSRGBToLinear()
}

function ui(text: string) {
  const stage = document.createElement('main')
  stage.id = 'stage'
  stage.innerHTML = `
    <canvas aria-label="Drag or use arrow keys to turn. Pinch, scroll or use plus and minus to zoom. Press Enter to touch a flower, brackets to choose another, or Home to reset."></canvas>
    <button id="reset" hidden>Reset view</button>
    <button id="skip">Skip animation</button>
    <div id="actions" hidden>
      <p id="hint" hidden></p>
      <button id="next">Continue</button>
    </div>`
  const reader = document.createElement('main')
  reader.id = 'letter'
  reader.inert = true
  reader.innerHTML = '<article tabindex="-1"></article><button id="again">see your flowers again</button>'
  const article = reader.querySelector('article')!
  const node = document.createTextNode(text)
  article.append(node)
  document.body.classList.add('showing')
  document.body.append(reader, stage)
  const hint = stage.querySelector<HTMLElement>('#hint')!
  hint.textContent = matchMedia('(pointer:coarse)').matches
    ? 'drag to turn · pinch to look closer'
    : 'drag to turn · zoom to look closer'
  return {
    stage,
    reader,
    node,
    article,
    hint,
    canvas: stage.querySelector('canvas')!,
    reset: stage.querySelector<HTMLButtonElement>('#reset')!,
    skip: stage.querySelector<HTMLButtonElement>('#skip')!,
    actions: stage.querySelector<HTMLElement>('#actions')!,
    next: stage.querySelector<HTMLButtonElement>('#next')!,
    again: reader.querySelector<HTMLButtonElement>('#again')!,
  }
}

async function authorized() {
  try {
    return (await (await fetch('/status')).json()).authenticated === true
  } catch {
    return false
  }
}

export async function start() {
  const res = await fetch('/letter')
  if (!res.ok) throw Error()
  const text = new TextDecoder('utf-8', { fatal: true, ignoreBOM: true }).decode(await res.arrayBuffer())
  const { stage, reader, node, article, hint, canvas, reset, skip, actions, next, again } = ui(text)
  let state: State = 'SCRAMBLED_CHARACTER_FIELD'
  let orbit: Orbit | undefined
  let raf = 0,
    lost = false,
    restoreTimer = 0
  function read(failed = false) {
    cancelAnimationFrame(raf)
    state = 'LETTER_READING'
    if (orbit) orbit.enabled = false
    stage.hidden = true
    reader.classList.add('landed')
    reader.style.removeProperty('opacity')
    reader.inert = false
    document.body.classList.remove('showing')
    again.hidden = failed
    scrollTo(0, 0)
    article.focus({ preventScroll: true })
  }
  skip.onclick = () => read()
  scrollTo(0, 0)
  await Promise.all([
    document.fonts.load('20px "Source Serif"'),
    document.fonts.load('200px "Instrument Serif"'),
  ])
  if (!canvas.getContext('webgl2', { alpha: false, antialias: false })) return read(true)
  const renderer = new WebGLRenderer({ canvas, alpha: false, antialias: false })
  renderer.debug.onShaderError = (_gl, _prog, vs, fs) => {
    console.error(_gl.getShaderInfoLog(vs), _gl.getShaderInfoLog(fs))
    throw Error('Graphics unavailable')
  }
  const scene = new Scene()
  const camera = new OrthographicCamera(-5, 5, 5, -5, 0.1, 60)
  const index = indexText(text)
  const smallDisplay = matchMedia('(pointer:coarse)').matches
  const { geometry, proxy, centres, count, levels, ids } = sculpture(smallDisplay ? 340000 : 488000)
  const originals = assign(index, ids, levels[0])
  const targets = new InstancedBufferAttribute(new Float32Array(count * 4), 4)
  geometry.setAttribute('reading', targets)
  const flowers = centres.map((p) => new Vector4(p.x, p.y, p.z, -100))
  geometry.setAttribute('party', new InstancedBufferAttribute(new Float32Array(count * 4), 4))
  const batch = pages(geometry)
  const uniforms = {
    ...batch.uniforms,
    clockTime: { value: 0 },
    grow: { value: -1 },
    depart: { value: -1 },
    aspect: { value: 1 },
    pixelHeight: { value: 1 },
    atlasSide: { value: index.side },
    detail: { value: 1 },
    titleScale: { value: 1 },
    daylight: { value: 0 },
    flowers: { value: flowers },
    smallType: { value: makeAtlas(index, false) },
    bookType: { value: makeAtlas(index, true) },
  }
  const material = new RawShaderMaterial({
    uniforms,
    glslVersion: GLSL3,
    vertexShader: vertex,
    fragmentShader: fragment,
    side: DoubleSide,
    transparent: true,
    depthWrite: true,
  })
  material.forceSinglePass = true
  const object = new Mesh(batch.geometry, material)
  object.frustumCulled = false
  scene.add(object)
  const bias = { value: 0.03 }
  const depthOnly = new Mesh(
    mergeGeometries(proxy.children.map((m) => (m as Mesh).geometry)),
    new RawShaderMaterial({
      uniforms: { bias },
      glslVersion: GLSL3,
      vertexShader: occlusionVertex,
      fragmentShader: 'precision highp float; out vec4 c; void main(){c=vec4(0.);}',
      side: DoubleSide,
      colorWrite: false,
      depthWrite: true,
    }),
  )
  scene.add(depthOnly)
  let clock = 0,
    grow = -1,
    depart = -1,
    previous = 0,
    lastTouch = -10
  orbit = new Orbit(canvas, camera, proxy, (id) => {
    if (reduced.matches) return
    flowers[id].w = clock
    lastTouch = clock
  })
  const controls = orbit
  reset.onclick = () => controls.reset(reduced.matches)
  const origin = new Vector3()
  let aspect = 1
  let quality = 1,
    avg = 0,
    samples = 0,
    frames = 0
  let ratio = Math.min(devicePixelRatio, 2)
  function resolution() {
    renderer.setPixelRatio(ratio)
    renderer.setSize(innerWidth, innerHeight, false)
    uniforms.pixelHeight.value = canvas.height
  }
  function resize() {
    lastLimit = 0
    resolution()
    aspect = innerWidth / innerHeight
    uniforms.aspect.value = aspect
    const h = Math.max(innerHeight < 720 ? 5.32 : 5.03, 3.3 / aspect)
    const gutter = innerHeight < 480 ? 0 : 0.32
    camera.top = h - gutter
    camera.bottom = -h - gutter
    camera.left = -h * aspect
    camera.right = h * aspect
    camera.updateProjectionMatrix()
    if (depart >= 0) prepareTargets()
  }
  function prepareTargets() {
    const values = celebration(count, aspect)
    const party = geometry.getAttribute('party')
    party.array.set(values)
    uniforms.celebrationTable.value.needsUpdate = true
    uniforms.landing.value.needsUpdate = true
    layout(node, index, originals, targets)
  }
  // One persistent prefix of shuffled originals with progressively denser
  // interleaved copies. Conserve fill rate before reducing the type budget.
  function adapt(dt: number) {
    if (dt <= 0 || frames < 5 || resting) return
    avg += dt
    if (++samples < 30 && (samples < 8 || avg / samples < 0.068)) return
    if (avg / samples > 0.039) {
      if (ratio > 1.25) {
        ratio = Math.max(1, ratio - 0.5)
        resolution()
      } else quality = Math.max(0, quality - 1)
    } else if (avg / samples < 0.019 && quality < 2 && grow >= 0) quality++
    avg = 0
    samples = 0
  }
  let resting = false
  let lod = 1,
    lastHeight = 0,
    lastWidth = 0,
    lastLimit = 0
  const lastView = camera.matrixWorld.clone(),
    lastProjection = camera.projectionMatrix.clone()
  function draw(dt: number) {
    frames++
    adapt(dt)
    if (state === 'BOUQUET_INSPECTION' || depart >= 0) controls.update(dt)
    else {
      const close = ease(grow, 18.5, 22.5) * (1 - ease(grow, 24.1, 28.5))
      const yaw =
        0.31 * Math.sin(grow * 0.126) * (1 - ease(grow, 13, 21)) -
        0.21 * ease(grow, 25, 32) * (1 - ease(grow, 33, 40))
      const focus = origin.clone().lerp(centres[0], close)
      camera.position.setFromSphericalCoords(20, Math.PI / 2 - 0.13963 - 0.095 * close, yaw).add(focus)
      camera.lookAt(focus)
      camera.zoom = 1 + close * 1.28
      camera.updateProjectionMatrix()
    }
    const wanted = Math.min(2, quality + ease(camera.zoom, 2, 6))
    if (controls.enabled) hint.hidden = camera.zoom > 1.12
    lod += MathUtils.clamp(wanted - lod, -dt * 1.4, dt * 1.4)
    const level = Math.floor(lod)
    const limit = Math.round(MathUtils.lerp(levels[level], levels[Math.min(2, level + 1)], lod - level))
    uniforms.activeCount.value = grow < 0 ? Math.min(limit, 54000) : depart > 31 ? levels[0] : limit
    batch.geometry.instanceCount = Math.ceil(uniforms.activeCount.value / batchSize)
    uniforms.detail.value = Math.sqrt(count / limit)
    uniforms.titleScale.value = 1.65 * Math.sqrt(230000 / limit)
    uniforms.clockTime.value = clock
    uniforms.grow.value = grow
    uniforms.depart.value = depart
    const dawn = ease(depart, 31.2, 40.1)
    uniforms.daylight.value = dawn
    renderer.setClearColor(background(dawn))
    stage.classList.toggle('light', dawn > 0.51)
    material.depthWrite = grow >= 0 && depart < 6
    if (depart >= 40.4) {
      skip.hidden = true
      const mix = ease(depart, 40.4, 41.5)
      reader.style.opacity = '1'
      stage.style.opacity = String(1 - mix)
    }
    depthOnly.visible = grow === 41 && camera.zoom > 1.2 && depart < 1
    bias.value =
      0.026 + 7.5 * (1 - ease(camera.zoom, 1.2, 3.7)) ** 4 + 0.145 * (1 - ease(clock - lastTouch, 1.4, 3))
    // Avoid repainting a motionless, high-density sculpture indefinitely.
    const rest = controls.enabled && clock - lastTouch > 3.6 && Math.abs(wanted - lod) < 0.001
    resting =
      rest &&
      lastView.equals(camera.matrixWorld) &&
      lastProjection.equals(camera.projectionMatrix) &&
      lastHeight === canvas.height &&
      lastWidth === canvas.width &&
      lastLimit === limit
    if (resting) return
    if (rest) {
      lastView.copy(camera.matrixWorld)
      lastProjection.copy(camera.projectionMatrix)
      lastHeight = canvas.height
      lastWidth = canvas.width
      lastLimit = limit
    } else lastLimit = 0
    renderer.render(scene, camera)
  }
  function inspect() {
    state = 'BOUQUET_INSPECTION'
    grow = 41
    depart = -1
    controls.reset(true)
    controls.enabled = true
    lastLimit = 0
    actions.inert = false
    actions.hidden = hint.hidden = reset.hidden = false
  }
  function frame(ms: number) {
    if (document.hidden || lost || state === 'LETTER_READING') return
    try {
      const dt = previous ? Math.max(0, Math.min(0.25, (ms - previous) / 1000)) : 0
      previous = ms
      clock += dt
      if (depart >= 0) {
        depart += dt
        state = cue(ending, depart)
        if (state === 'LETTER_READING') return read()
      } else if (grow >= 0 && grow < 41) {
        grow += dt
        state = cue(formation, grow)
        if (state === 'BOUQUET_INSPECTION') inspect()
      } else if (grow < 0 && clock >= 3) actions.hidden = false
      draw(dt)
      schedule()
    } catch {
      read(true)
    }
  }
  function schedule() {
    cancelAnimationFrame(raf)
    if (!document.hidden && !lost && state !== 'LETTER_READING') raf = requestAnimationFrame(frame)
  }
  next.onclick = () => {
    if (actions.hidden || actions.inert) return
    actions.inert = true
    const outgoing = actions.animate([{ opacity: 1 }, { opacity: 0 }], reduced.matches ? 0 : 400)
    outgoing.onfinish = () => {
      if (actions.inert) actions.hidden = true
    }
    if (state === 'SCRAMBLED_CHARACTER_FIELD') {
      grow = 0
      state = 'CHARACTER_GATHERING'
    } else if (state === 'BOUQUET_INSPECTION') {
      if (reduced.matches) return read()
      controls.enabled = false
      controls.reset()
      reset.hidden = true
      depart = 0
      state = 'BOUQUET_DISSOLUTION'
      try {
        prepareTargets()
      } catch {
        read(true)
      }
    }
  }
  again.onclick = async () => {
    if (state !== 'LETTER_READING' || again.disabled || lost) return
    again.disabled = true
    if (!(await authorized())) return location.replace('/')
    again.disabled = false
    scrollTo(0, 0)
    document.body.classList.add('showing')
    reader.inert = true
    reader.classList.remove('landed')
    skip.hidden = false
    stage.hidden = false
    stage.style.opacity = '1'
    flowers.forEach((f) => (f.w = -100))
    inspect()
    previous = 0
    resize()
    schedule()
    again.blur()
  }
  window.addEventListener('resize', () => {
    if (state !== 'LETTER_READING') resize()
  })
  document.addEventListener('visibilitychange', async () => {
    cancelAnimationFrame(raf)
    if (document.hidden) return
    if (!(await authorized())) return location.replace('/')
    lastLimit = 0
    previous = 0
    schedule()
  })
  canvas.addEventListener('webglcontextlost', (e) => {
    e.preventDefault()
    lost = true
    cancelAnimationFrame(raf)
    restoreTimer = window.setTimeout(() => {
      if (lost) {
        if (state !== 'LETTER_READING') read(true)
        else again.hidden = true
      }
    }, 4500)
  })
  canvas.addEventListener('webglcontextrestored', () => {
    clearTimeout(restoreTimer)
    lost = false
    again.hidden = false
    lastLimit = 0
    previous = 0
    resize()
    schedule()
  })
  reduced.addEventListener('change', () => {
    if (reduced.matches && state !== 'LETTER_READING') read()
  })
  if (reduced.matches || reader.classList.contains('landed')) return read()
  resize()
  schedule()
}
