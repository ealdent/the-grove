import * as THREE from 'three'
import { DEPOTS, SIZE } from '../shared/map.ts'
import { STATS, type Unit, type Team, type State, type Point, type Vehicle } from '../shared/types.ts'
import { makeDesert } from './desert.ts'
import { makeModel, type Model } from './models.ts'
import { Effects } from './effects.ts'
import { sound } from './sound.ts'
import { clamp, el } from './ui.ts'

type Actor = Model & { marker: THREE.Group; recoil: number }
interface Label extends Point {
  text: string
  color: string
  age: number
  height: number
}
const tau = Math.PI * 2
const circle = new THREE.RingGeometry(0.96, 1, 80).rotateX(-Math.PI / 2)
const edge = new THREE.RingGeometry(0.94, 1.02, 80).rotateX(-Math.PI / 2)
const arc = new THREE.RingGeometry(1.04, 1.135, 30, 1, -Math.PI * 0.75, Math.PI * 0.5).rotateX(-Math.PI / 2)
const shape = new THREE.Shape()
shape.moveTo(-0.17, -1.17)
shape.lineTo(0, -1.42)
shape.lineTo(0.17, -1.17)
const pointer = new THREE.ShapeGeometry(shape).rotateX(-Math.PI / 2)
const green = new THREE.MeshBasicMaterial({ color: 0x68ff83, toneMapped: false, side: THREE.DoubleSide })
const rim = new THREE.MeshBasicMaterial({ color: 0x164d33, toneMapped: false })
const selection = (u: Unit) => {
  const g = new THREE.Group()
  const outline = new THREE.Mesh(edge, rim)
  outline.position.y = -0.007
  g.add(outline, new THREE.Mesh(circle, green))
  if (u.kind === 'tank') g.add(new THREE.Mesh(arc, green), new THREE.Mesh(pointer, green))
  g.scale.setScalar(STATS[u.kind].r * 1.31)
  g.position.y = 0.075
  return g
}

export class World {
  scene = new THREE.Scene()
  camera = new THREE.PerspectiveCamera(38, 1, 0.2, 250)
  renderer: THREE.WebGLRenderer
  private actors = new Map<number, Actor>()
  private depots: Model[] = []
  private wind: (t: number, dt: number) => void
  private effects: Effects
  private labels: Label[] = []
  private overlay = el<HTMLCanvasElement>('fx').getContext('2d')!
  private ray = new THREE.Raycaster()
  private plane = new THREE.Plane(new THREE.Vector3(0, 1, 0), 0)
  private aim = new THREE.Vector3()
  private pulse?: Point & { age: number; attack: boolean }
  private shake = 0
  private motion = !matchMedia('(prefers-reduced-motion: reduce)').matches
  private zoomTo = 32
  private zoom = 32
  focus: Point = { x: 50, z: 50 }
  hover?: number
  terrain = document.createElement('canvas')
  portraits = new Map<string, string>()
  constructor() {
    const scene = this.scene
    this.renderer = new THREE.WebGLRenderer({
      canvas: el<HTMLCanvasElement>('world'),
      antialias: true,
      alpha: true,
      powerPreference: 'high-performance',
    })
    const r = this.renderer
    r.shadowMap.enabled = true
    r.shadowMap.type = THREE.PCFShadowMap
    r.toneMapping = THREE.ACESFilmicToneMapping
    r.toneMappingExposure = 1.08
    scene.background = new THREE.Color(0xebd2aa)
    scene.fog = new THREE.Fog(0xebd2aa, 70, 145)
    const sun = new THREE.DirectionalLight(0xffe1b6, 3.1)
    sun.target.position.set(50, 0, 50)
    sun.position.set(12, 55, 78)
    sun.castShadow = true
    const size = innerWidth >= 950 ? 4096 : 2048
    sun.shadow.mapSize.setScalar(Math.min(size, r.capabilities.maxTextureSize))
    Object.assign(sun.shadow.camera, { left: -75, right: 75, top: 75, bottom: -75, near: 0.1, far: 165 })
    sun.shadow.normalBias = 0.024
    sun.shadow.bias = -0.00013
    scene.add(sun, sun.target, new THREE.HemisphereLight(0xcce7ff, 0xffd29b, 1.8))
    this.wind = makeDesert(scene)
    for (const d of DEPOTS) {
      const m = makeModel('depot', 0)
      m.root.position.set(d.x, 0, d.z)
      this.depots.push(m)
      scene.add(m.root)
    }
    // Capture the real topography and supply roads before adding any live units.
    const top = new THREE.OrthographicCamera(-50, 50, 50, -50, 0.1, 90)
    top.up.set(0, 0, -1)
    top.position.set(50, 55, 50)
    top.lookAt(50, 0, 50)
    r.setSize(420, 420, false)
    r.render(scene, top)
    this.terrain.width = this.terrain.height = 420
    const radar = this.terrain.getContext('2d')!
    radar.drawImage(r.domElement, 0, 0)
    radar.fillStyle = '#0b2027ad'
    radar.fillRect(0, 0, 420, 420)
    this.effects = new Effects(scene)
    addEventListener('resize', () => this.resize())
  }

  // Use the actual assemblies for the build menu, including team paint.
  private portrait(kind: Vehicle, team: Team) {
    const r = this.renderer,
      scene = new THREE.Scene()
    const camera = new THREE.OrthographicCamera(-2.45, 2.45, 1.37, -1.37, 0.05, 30)
    const model = makeModel(kind, team)
    model.update?.(0, 0, true, 0)
    const sun = new THREE.DirectionalLight(0xffedc6, 3.2)
    sun.position.set(-1, 4, 2)
    scene.add(sun, new THREE.HemisphereLight(0xeaf6ff, 0xffd29b, 2), model.root)
    camera.position.set(5, 3.6, 3.6)
    camera.lookAt(0, 0.68, kind === 'tank' ? 0.28 : 0)
    r.setPixelRatio(1)
    r.setSize(256, 144, false)
    r.render(scene, camera)
    this.portraits.set(team + kind, r.domElement.toDataURL())
  }

  reset(team: Team) {
    for (const a of this.actors.values()) this.scene.remove(a.root)
    this.actors.clear()
    this.labels = []
    this.pulse = undefined
    this.hover = undefined
    this.shake = 0
    this.effects.reset()
    for (const k of ['tank', 'buggy', 'truck'] as const) if (!this.portraits.has(team + k)) this.portrait(k, team)
    this.focus = { x: team ? 82 : 18, z: team ? 20 : 83 }
    this.zoom = this.zoomTo = innerHeight > innerWidth ? 43 : 30
    this.resize()
  }
  resize() {
    const ratio = Math.min(devicePixelRatio, 1.75, Math.sqrt(3800000 / (innerWidth * innerHeight)))
    this.renderer.setPixelRatio(ratio)
    this.renderer.setSize(innerWidth, innerHeight, false)
    const ctx = this.overlay
    ctx.canvas.width = innerWidth * ratio
    ctx.canvas.height = innerHeight * ratio
    ctx.setTransform(ratio, 0, 0, ratio, 0, 0)
    this.camera.aspect = innerWidth / innerHeight
    this.camera.updateProjectionMatrix()
    this.syncCamera()
  }
  private syncCamera() {
    const { x, z } = this.focus
    const drift = (Math.random() - 0.5) * this.shake
    this.camera.position.set(x + drift, this.zoom, z + this.zoom * 0.719 + drift)
    this.camera.lookAt(x + drift, 0, z + drift)
    this.camera.updateMatrixWorld()
  }
  pan(dx: number, dz: number) {
    this.focus.x = clamp(this.focus.x + dx, 0, SIZE)
    this.focus.z = clamp(this.focus.z + dz, 0, SIZE)
    this.syncCamera()
  }
  center(p: Point) {
    this.pan(p.x - this.focus.x, p.z - this.focus.z)
  }
  magnify(factor: number) {
    this.zoomTo = clamp(this.zoomTo * factor, 11, 68)
  }
  get scale() {
    return this.zoom
  }
  ground(x: number, y: number): Point {
    this.ray.setFromCamera(new THREE.Vector2((2 * x) / innerWidth - 1, 1 - (2 * y) / innerHeight), this.camera)
    this.ray.ray.intersectPlane(this.plane, this.aim)
    return { x: this.aim.x, z: this.aim.z }
  }
  project(p: Point, h = 0) {
    const v = this.aim.set(p.x, h, p.z).project(this.camera)
    return { x: (1 + v.x) * innerWidth * 0.5, y: (1 - v.y) * innerHeight * 0.5, visible: v.z < 1 && v.z > 0 }
  }
  viewport() {
    return [
      [0, 0],
      [innerWidth, 0],
      [innerWidth, innerHeight],
      [0, innerHeight],
    ].map(([x, y]) => this.ground(x, y))
  }
  // Pick the visible hull. Its interpolated position can be a full buggy
  // length behind the latest network snapshot.
  bounds(u: Unit) {
    const center = this.actors.get(u.id)?.root.position ?? u
    const h = u.kind === 'hq' ? 1.65 : 0.6
    const p = this.project(center, h)
    const radius = this.project({ x: center.x + STATS[u.kind].r, z: center.z }, h).x - p.x
    return { ...p, radius }
  }
  hit(x: number, y: number, units: Unit[], touch = false) {
    let closest: Unit | undefined,
      score = Infinity
    for (const u of units) {
      const p = this.bounds(u)
      if (!p.visible) continue
      const padding = u.kind === 'hq' ? 0 : 5
      const d = Math.hypot(x - p.x, y - p.y) / Math.max(touch ? 23 : 15, p.radius * 1.22 + padding)
      if (d <= 1 && d < score) {
        closest = u
        score = d
      }
    }
    return closest
  }
  preview(start: Point, end: Point, slots: Point[], attack: boolean) {
    const ctx = this.overlay
    const a = this.project(start), b = this.project(end)
    const color = attack ? '#ffac67' : '#abffa1'
    ctx.save()
    ctx.lineCap = 'round'
    ctx.strokeStyle = color
    ctx.fillStyle = attack ? '#54241957' : '#14392d57'
    ctx.lineWidth = 2
    ctx.shadowColor = '#18281fb8'
    ctx.shadowBlur = 3
    for (const p of slots) {
      const s = this.project(p)
      if (!s.visible) continue
      const r = Math.max(5, this.project({ x: p.x + 0.86, z: p.z }).x - s.x)
      ctx.beginPath()
      ctx.ellipse(s.x, s.y, r, r * 0.78, 0, 0, tau)
      ctx.fill()
      ctx.stroke()
    }
    const length = Math.hypot(b.x - a.x, b.y - a.y)
    if (length > 6 && a.visible && b.visible) {
      ctx.translate(b.x, b.y)
      ctx.rotate(Math.atan2(b.y - a.y, b.x - a.x))
      const size = Math.min(17, length * 0.6)
      ctx.beginPath()
      ctx.moveTo(-length, 0)
      ctx.lineTo(-size * 0.5, 0)
      ctx.lineWidth = 3
      ctx.stroke()
      ctx.beginPath()
      ctx.moveTo(0, 0)
      ctx.lineTo(-size, size * 0.56)
      ctx.lineTo(-size * 0.68, 0)
      ctx.lineTo(-size, -size * 0.56)
      ctx.closePath()
      ctx.fillStyle = color
      ctx.fill()
    }
    ctx.restore()
  }
  ping(p: Point, attack: boolean) {
    this.pulse = { x: p.x, z: p.z, age: 0, attack }
  }
  ingest(state: State, team: Team) {
    const alive = new Set(state.units.map((u) => u.id))
    for (const [id, actor] of this.actors)
      if (!alive.has(id)) {
        this.scene.remove(actor.root)
        this.actors.delete(id)
      }
    for (const u of state.units)
      if (!this.actors.has(u.id)) {
        const m = makeModel(u.kind, u.team)
        const marker = selection(u)
        m.root.add(marker)
        m.root.position.set(u.x, 0, u.z)
        m.root.rotation.y = u.kind === 'hq' ? (u.team ? Math.PI : 0) : u.heading
        this.actors.set(u.id, { ...m, marker, recoil: 0 })
        this.scene.add(m.root)
      }
    for (const e of state.events) {
      if (e.type === 'destroy' && e.kind === 'hq') {
        this.center(e)
        if (this.motion) this.zoomTo = 21
      }
      const pan = (e.x - this.focus.x) / this.zoom
      const volume = clamp(1 - Math.hypot(pan, (e.z - this.focus.z) / this.zoom), 0, 1)
      this.effects.event(e)
      if (e.type === 'deposit' || e.type === 'spawn') {
        if (e.team !== team) continue
        this.labels.push({
          x: e.x,
          z: e.z,
          text: e.type === 'deposit' ? '+100' : 'READY',
          age: 0,
          height: 2,
          color: '#ffd56a',
        })
      } else if (e.type === 'hit' && e.arc === 'rear') {
        const last = this.labels.find((l) => l.age < 0.36 && Math.hypot(l.x - e.x, l.z - e.z) < 2)
        if (!last) this.labels.push({ x: e.x, z: e.z, text: 'FLANK! 2x', age: 0, height: 2.3, color: '#ff7253' })
      } else if (e.type === 'fire') {
        const actor = this.actors.get(e.id)
        if (actor) actor.recoil = 1
      } else if (e.type === 'destroy' && this.motion) {
        this.shake = volume * (e.kind === 'hq' ? 1 : 0.28)
      }
      if (volume > 0.025 || (e.team === team && (e.type === 'deposit' || e.type === 'spawn')))
        sound.event(e, pan, volume)
    }
  }
  render(state: State, selected: Set<number>, time: number, dt: number) {
    const smoothing = 1 - Math.exp(-dt * 23)
    this.shake *= Math.exp(-dt * 9)
    this.zoom += (this.zoomTo - this.zoom) * smoothing * 0.58
    this.syncCamera()
    this.wind(time, dt)
    for (const m of this.depots) m.update?.(time, 0, false, 0)
    for (const u of state.units) {
      const a = this.actors.get(u.id)!
      a.marker.visible = selected.has(u.id)
      const root = a.root
      root.position.x += (u.x - root.position.x) * smoothing
      root.position.z += (u.z - root.position.z) * smoothing
      if (u.kind !== 'hq') root.rotation.y += (u.heading - root.rotation.y) * smoothing
      if (a.turret) a.turret.rotation.y += (u.turret - root.rotation.y - a.turret.rotation.y) * smoothing
      a.update?.(time, u.moving ? STATS[u.kind].speed : 0, u.cargo, a.recoil)
      a.recoil = Math.max(0, a.recoil - dt * 5)
    }
    this.effects.update(state, dt, time)
    this.renderer.render(this.scene, this.camera)
    this.drawOverlay(state, selected, dt)
  }

  private drawOverlay(state: State, selected: Set<number>, dt: number) {
    const ctx = this.overlay
    ctx.clearRect(0, 0, innerWidth, innerHeight)
    ctx.textAlign = 'center'
    ctx.lineJoin = 'round'
    for (const u of state.units) {
      const hq = u.kind === 'hq',
        picked = selected.has(u.id),
        over = u.id === this.hover
      const spec = STATS[u.kind]
      if (picked && u.goal) {
        const p = this.project(u, 0.2),
          q = this.project(u.goal, 0.2)
        if (q.visible && p.visible) {
          ctx.beginPath()
          ctx.moveTo(p.x, p.y)
          ctx.lineTo(q.x, q.y)
          ctx.setLineDash([5, 6])
          ctx.lineWidth = 1.5
          ctx.strokeStyle = u.order === 'attack' ? '#ff5e50cb' : '#ddffcfba'
          ctx.stroke()
          ctx.setLineDash([])
        }
      }
      if (!hq && !picked && !over && u.hp === spec.hp) continue
      const center = this.actors.get(u.id)!.root.position
      const p = this.project(center, hq ? 3.4 : 1.4)
      if (!p.visible || p.x < -100 || p.x > innerWidth + 100) continue
      const w = hq ? 94 : clamp((innerHeight / this.zoom) * 1.22, 24, 56)
      const x = Math.round(p.x - w / 2),
        y = Math.round(p.y - w * (hq ? 0.4 : 0.61))
      ctx.fillStyle = '#121b20ea'
      ctx.fillRect(x - 2, y - 2, w + 4, hq ? 10 : 7)
      ctx.fillStyle = u.hp < spec.hp * 0.22 ? '#ffbb49' : u.team ? '#ff5647' : '#4ca8ff'
      ctx.fillRect(x, y, (w * u.hp) / spec.hp, hq ? 6 : 3)
      if (hq || over) {
        ctx.fillStyle = '#10171ceb'
        ctx.fillRect(x - 2, y - 21, w + 4, 20)
        ctx.font = '600 13px "Barlow Condensed"'
        ctx.fillStyle = '#fffcf3'
        ctx.fillText(hq ? 'COMMAND CENTER' : String(Math.ceil(u.hp)), p.x, y - 7)
      }
    }
    for (const d of DEPOTS) {
      const p = this.project(d, 3.7)
      if (!p.visible) continue
      ctx.fillStyle = '#1a1b19db'
      ctx.fillRect(p.x - 42, p.y - 21, 84, 20)
      ctx.fillStyle = '#ffcb61'
      ctx.font = '700 13px "Barlow Condensed"'
      ctx.fillText('SUPPLY DEPOT', p.x, p.y - 7)
    }
    if (this.pulse) {
      const a = this.pulse,
        p = this.project(a)
      a.age += dt
      if (a.age > 0.7) this.pulse = undefined
      else if (p.visible) {
        ctx.strokeStyle = a.attack ? '#ff493a' : '#adff9c'
        ctx.lineWidth = 2.5
        ctx.globalAlpha = 1 - a.age / 0.7
        for (const r of [10, 18]) {
          ctx.beginPath()
          ctx.ellipse(p.x, p.y, r + a.age * 14, r * 0.72 + a.age * 10, 0, 0, tau)
          ctx.stroke()
        }
        ctx.globalAlpha = 1
      }
    }
    this.labels = this.labels.filter((l) => (l.age += dt) < 1.3)
    for (const l of this.labels) {
      const p = this.project(l, l.height)
      if (!p.visible) continue
      ctx.globalAlpha = Math.min(1, (1.3 - l.age) * 3)
      ctx.font = '700 22px "Barlow Condensed"'
      ctx.lineWidth = 4
      ctx.strokeStyle = '#181618e0'
      ctx.fillStyle = l.color
      ctx.strokeText(l.text, p.x, p.y - 28 - l.age * 42)
      ctx.fillText(l.text, p.x, p.y - 28 - l.age * 42)
    }
    ctx.globalAlpha = 1
  }
}
