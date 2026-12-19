import { MathUtils, Raycaster, Vector2, Vector3 } from 'three'
import type { Object3D, OrthographicCamera } from 'three'

const homePitch = MathUtils.degToRad(8)
const limit = MathUtils.degToRad(86)
const clampPitch = (angle: number) => MathUtils.clamp(angle, -limit, limit)
const centre = new Vector2()

export class Orbit {
  private readonly canvas: HTMLCanvasElement
  private readonly camera: OrthographicCamera
  private readonly proxy: Object3D
  private readonly onFlower: (id: number) => void
  private readonly flowers: number[]
  private readonly listeners = new AbortController()
  private readonly ray = new Raycaster()
  private readonly pointers = new Map<number, Vector2>()
  private readonly velocity = new Vector2()
  private readonly focus = new Vector3()
  private readonly targetFocus = new Vector3()
  private readonly down = new Vector2()
  private downTime = 0
  private moveTime = 0
  private tapping = false
  private active = false
  private flower = 0
  private yaw = 0
  private targetYaw = 0
  private pitch = homePitch
  private targetPitch = homePitch
  private scale = 1
  private targetScale = 1

  constructor(
    canvas: HTMLCanvasElement,
    camera: OrthographicCamera,
    proxy: Object3D,
    onFlower: (id: number) => void,
  ) {
    this.canvas = canvas
    this.camera = camera
    this.proxy = proxy
    this.onFlower = onFlower
    const ids = new Set<number>()
    proxy.traverse((object) => {
      if (typeof object.userData.flower === 'number') ids.add(object.userData.flower)
    })
    this.flowers = [...ids].sort((a, b) => a - b)
    const signal = this.listeners.signal
    canvas.tabIndex = -1
    canvas.addEventListener('pointerdown', this.begin, { signal })
    canvas.addEventListener('pointermove', this.move, { signal })
    canvas.addEventListener('pointerup', this.end, { signal })
    canvas.addEventListener('pointercancel', this.end, { signal })
    canvas.addEventListener('lostpointercapture', this.end, { signal })
    canvas.addEventListener('wheel', this.wheel, { signal, passive: false })
    window.addEventListener('keydown', this.key, { signal })
    window.addEventListener('blur', this.cancel, { signal })
  }

  get enabled() {
    return this.active
  }
  set enabled(value: boolean) {
    this.active = value
    this.canvas.tabIndex = value ? 0 : -1
    if (!value) this.cancel()
  }

  private cancel = () => {
    this.tapping = false
    this.velocity.set(0, 0)
    for (const id of this.pointers.keys()) {
      if (this.canvas.hasPointerCapture(id)) this.canvas.releasePointerCapture(id)
    }
    this.pointers.clear()
  }

  private ndc(point: Vector2) {
    const box = this.canvas.getBoundingClientRect()
    return new Vector2(
      (2 * (point.x - box.left)) / box.width - 1,
      1 - (2 * (point.y - box.top)) / box.height,
    )
  }

  private hit(point: Vector2) {
    this.ray.setFromCamera(point, this.camera)
    return this.ray.intersectObject(this.proxy, true)[0]
  }

  private touch(id: number | undefined) {
    if (typeof id !== 'number') return
    this.flower = id
    this.onFlower(id)
  }

  private zoom(multiplier: number, point: Vector2, destination = point) {
    this.velocity.set(0, 0)
    const scale = MathUtils.clamp(this.targetScale * multiplier, 1 / 24, 1)
    const camera = this.camera
    const right = new Vector3().setFromMatrixColumn(camera.matrixWorld, 0)
    const up = new Vector3().setFromMatrixColumn(camera.matrixWorld, 1)
    const width = (camera.right - camera.left) / 2
    const height = (camera.top - camera.bottom) / 2
    if (scale < this.targetScale) {
      // Keep the picked surface under the pointer. Moving the pivot along
      // the view ray also lets the next drag turn around the chosen petal.
      const picked = this.hit(point)
      const hit = picked ?? this.hit(centre)
      if (hit) {
        const axis = new Vector3().setFromMatrixColumn(camera.matrixWorld, 2)
        const depth = hit.point.sub(this.targetFocus).dot(axis)
        this.targetFocus.addScaledVector(axis, depth * (1 - scale / this.targetScale))
        // Integrate from the previous target, not the still-easing camera.
        // The fingers of a pinch can emit separate events in the same frame.
        if (picked) {
          this.targetFocus
            .addScaledVector(right, point.x * width * (this.targetScale - scale))
            .addScaledVector(up, point.y * height * (this.targetScale - scale))
        }
      }
    } else if (scale > this.targetScale) {
      // Unwind to a perfectly centred full view even after changing fingers.
      this.targetFocus.multiplyScalar((1 - scale) / (1 - this.targetScale))
    }
    if (point !== destination) {
      const pan = scale * Math.min(1, (1 - scale) * 4)
      this.targetFocus
        .addScaledVector(right, (point.x - destination.x) * width * pan)
        .addScaledVector(up, (point.y - destination.y) * height * pan)
        .clampLength(0, 4.8)
    }
    this.targetScale = scale
  }

  private wheel = (e: WheelEvent) => {
    if (!this.active) return
    e.preventDefault()
    this.tapping = false
    const unit = e.deltaMode === 1 ? 16 : e.deltaMode === 2 ? this.canvas.clientHeight : 1
    const speed = e.ctrlKey ? 0.009 : 0.002
    this.zoom(
      Math.exp(MathUtils.clamp(e.deltaY * speed * unit, -2, 2)),
      this.ndc(new Vector2(e.clientX, e.clientY)),
    )
  }

  private begin = (e: PointerEvent) => {
    if (!this.active || e.button !== 0 || this.pointers.size >= 2) return
    this.canvas.setPointerCapture(e.pointerId)
    this.down.set(e.clientX, e.clientY)
    this.downTime = this.moveTime = e.timeStamp
    this.tapping = this.pointers.size === 0
    this.pointers.set(e.pointerId, this.down.clone())
    this.velocity.set(0, 0)
  }

  private move = (e: PointerEvent) => {
    const point = this.pointers.get(e.pointerId)
    if (!point) return
    const next = new Vector2(e.clientX, e.clientY)
    if (this.tapping && this.down.distanceTo(next) < (e.pointerType === 'mouse' ? 4 : 8)) return
    this.tapping = false
    if (this.pointers.size === 2) {
      for (const other of this.pointers.values()) {
        if (point === other) continue
        const from = Math.max(10, point.distanceTo(other))
        const to = Math.max(10, next.distanceTo(other))
        this.zoom(
          from / to,
          this.ndc(point.clone().lerp(other, 0.5)),
          this.ndc(next.clone().lerp(other, 0.5)),
        )
      }
    } else {
      const sensitivity =
        (Math.PI * Math.sqrt(this.scale)) / Math.min(this.canvas.clientWidth, this.canvas.clientHeight)
      const dx = (point.x - next.x) * sensitivity
      const dy = (next.y - point.y) * sensitivity
      this.targetYaw += dx
      this.targetPitch = clampPitch(this.targetPitch + dy)
      const dt = Math.max(8, e.timeStamp - this.moveTime) / 1000
      this.velocity.lerp(new Vector2(dx / dt, dy / dt), 0.55).clampLength(0, 3)
    }
    this.moveTime = e.timeStamp
    point.copy(next)
  }

  private end = (e: PointerEvent) => {
    if (!this.pointers.delete(e.pointerId)) return
    const point = new Vector2(e.clientX, e.clientY)
    const up = e.type === 'pointerup'
    if (!up || e.timeStamp - this.moveTime > 70) this.velocity.set(0, 0)
    if (up && this.tapping && e.timeStamp - this.downTime < 550 && this.down.distanceTo(point) < 8) {
      this.touch(this.hit(this.ndc(point))?.object.userData.flower)
    }
    this.tapping = false
  }

  private key = (e: KeyboardEvent) => {
    if (!this.active || e.altKey || e.metaKey || e.ctrlKey || this.pointers.size) return
    if (e.target !== this.canvas && e.target !== document.body) return
    const step = (Math.PI / 12) * Math.sqrt(this.scale)
    switch (e.key) {
      case 'ArrowLeft':
        this.targetYaw -= step
        break
      case 'ArrowRight':
        this.targetYaw += step
        break
      case 'ArrowUp':
        this.targetPitch = clampPitch(this.targetPitch + step)
        break
      case 'ArrowDown':
        this.targetPitch = clampPitch(this.targetPitch - step)
        break
      case '+':
      case '=':
        this.zoom(0.7, centre)
        break
      case '-':
      case '_':
        this.zoom(1 / 0.7, centre)
        break
      case '0':
      case 'Home':
        this.reset()
        break
      case 'Enter':
      case ' ':
        if (!e.repeat) this.touch(this.hit(centre)?.object.userData.flower ?? 0)
        break
      case '[':
      case ']': {
        const n = this.flowers.length
        const i = this.flowers.indexOf(this.flower) + (e.key === ']' ? 1 : -1)
        if (n && !e.repeat) this.touch(this.flowers[(i + n) % n])
        break
      }
      default:
        return
    }
    e.preventDefault()
    this.velocity.set(0, 0)
  }

  reset(immediate = false) {
    this.cancel()
    this.yaw = Math.atan2(Math.sin(this.yaw), Math.cos(this.yaw))
    this.targetYaw = 0
    this.targetPitch = homePitch
    this.targetScale = 1
    this.targetFocus.set(0, 0, 0)
    if (immediate) this.update(1)
  }

  update(dt: number) {
    if (!this.pointers.size) {
      const decay = Math.exp(-8 * dt)
      this.targetYaw += (this.velocity.x * (1 - decay)) / 8
      this.targetPitch = clampPitch(this.targetPitch + (this.velocity.y * (1 - decay)) / 8)
      this.velocity.multiplyScalar(decay)
    }
    const ease = dt >= 1 ? 1 : 1 - Math.exp(-(this.pointers.size ? 30 : 11) * dt)
    this.yaw += (this.targetYaw - this.yaw) * ease
    this.pitch += (this.targetPitch - this.pitch) * ease
    this.focus.lerp(this.targetFocus, ease)
    this.scale += (this.targetScale - this.scale) * ease
    const camera = this.camera
    // Optical zoom only. At this radius even a pivot on the farthest
    // surface keeps the entire sculpture comfortably inside both planes.
    camera.position.setFromSphericalCoords(20, Math.PI / 2 - this.pitch, this.yaw).add(this.focus)
    camera.lookAt(this.focus)
    camera.zoom = 1 / this.scale
    camera.updateProjectionMatrix()
    camera.updateMatrixWorld()
  }

  dispose() {
    this.enabled = false
    this.listeners.abort()
  }
}
