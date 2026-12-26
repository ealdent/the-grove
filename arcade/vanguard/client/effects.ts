import * as THREE from 'three'
import { STATS, TICK_RATE, type GameEvent, type State, type Unit } from '../shared/types.ts'

const TAU = Math.PI * 2
const random = Math.random
const signed = () => random() * 2 - 1
const hitColor = { front: 0x1588ff, side: 0xffcf17, rear: 0xff210f, base: 0xff821b }

// The same tileable turbulence breaks up the edges of smoke, dust and impact scars.
function turbulence() {
  const size = 128, pixels = new Uint8Array(size * size)
  const noise = Float32Array.from(pixels, random)
  for (let z = 0; z < size; z++) for (let x = 0; x < size; x++) {
    let value = 0
    for (let step = 32; step >= 1; step /= 2) {
      const u = x / step, v = z / step
      const i = Math.floor(u), j = Math.floor(v), n = size / step
      const sample = (a: number, b: number) => noise[a % n + (b % n) * n]
      const row = (y: number) => sample(i, y) * (i + 1 - u) + sample(i + 1, y) * (u - i)
      value += (row(j) * (j + 1 - v) + row(j + 1) * (v - j)) * Math.sqrt(step)
    }
    pixels[z * size + x] = value * 15
  }
  const texture = new THREE.DataTexture(pixels, size, size, THREE.RedFormat)
  texture.wrapS = texture.wrapT = THREE.RepeatWrapping
  texture.magFilter = texture.minFilter = THREE.LinearFilter
  texture.needsUpdate = true
  return texture
}

const ground = `
  vec2 d = position.xy * shape.xy;
  vec2 offset = mat2(cos(shape.z), -sin(shape.z), sin(shape.z), cos(shape.z)) * d;
  vec4 point = viewMatrix * vec4(origin + vec3(offset.x, 0., offset.y), 1.);
`
const billboard = `
  vec4 point = viewMatrix * vec4(origin, 1.);
  mat2 turn = mat2(cos(shape.z), -sin(shape.z), sin(shape.z), cos(shape.z));
  vec2 offset = turn * (position.xy * shape.xy);
  elevation = origin.y + dot(viewMatrix[1].xy, offset);
  point.xy += offset;
`
// Extrude the projectile in view space so even a nearly head-on shot keeps its width.
const ribbon = `
  vec4 point = viewMatrix * vec4(origin, 1.);
  vec3 dir = mat3(viewMatrix) * shape.xyz;
  vec2 side = vec2(-dir.y, dir.x) / max(length(dir.xy), .0001);
  point.xyz -= dir * (1. - uv.y);
  point.xy += side * position.x * shape.w;
`

const groundMask = `
  if (style < 1.7) {
    // Both wheel prints fit on a single quad, with a recessed center in each cleat.
    float x = abs(local.x);
    float groove = abs(x - .7);
    float cleat = abs(fract(local.y * 2. + groove * .74) - .5);
    alpha *= (1. - smoothstep(.08 * style, .18 * style, groove))
      * (.56 + .44 * smoothstep(.05, .23, cleat));
  } else if (style < 2.5) {
    float charred = length(local) + (texture2D(mist, local * .71).r - .5) * .51;
    alpha *= 1. - smoothstep(.18, .93, charred);
  } else {
    float r = length(local);
    alpha *= smoothstep(.35, .87, r) * (1. - smoothstep(.87, 1., r));
  }
`
const spriteMask = `
  float r = length(local);
  alpha *= smoothstep(.0, .54, elevation);
  if (style < .5) {
    float noise = texture2D(mist, local * .51 + .49).r - .45;
    alpha *= (1. - smoothstep(.03, .93, r + noise * .7)) * (.82 + noise * .63);
    rgb *= .92 + .85 * noise - local.y * .16;
  } else {
    if (style > 1.5) {
      float edges = (texture2D(mist, local * .63).r - .46) * .61;
      r = max(.0, r + edges);
      float core = 1. - smoothstep(.09, .45, r);
      rgb = mix(rgb, vec3(1., .88, .54), core);
      alpha *= 2.;
    }
    alpha *= pow(max(0., 1. - r), 2.);
  }
`
const lineMask = `
  float along = local.y * .5 + .5;
  float core = 1. - smoothstep(.06, .98, abs(local.x));
  alpha *= core * (.2 + .8 * along) * (1. - smoothstep(.86, 1., along));
  rgb = mix(rgb, vec3(1.), pow(core * along, 4.));
`

// All geometry stays resident. Each frame uploads only the active instance prefix.
class Batch {
  private geo = new THREE.InstancedBufferGeometry()
  private positions: THREE.InstancedBufferAttribute
  private shapes: THREE.InstancedBufferAttribute
  private colors: THREE.InstancedBufferAttribute
  private tint = new THREE.Color()
  private count = 0

  constructor(scene: THREE.Scene, size: number, texture: THREE.Texture,
    vertex: string, fragment: string, order: number) {
    const plane = new THREE.PlaneGeometry()
    this.geo.index = plane.index
    this.geo.setAttribute('position', plane.attributes.position)
    this.geo.setAttribute('uv', plane.attributes.uv)
    const attribute = (name: string, dimensions: number) => {
      const data = new THREE.InstancedBufferAttribute(new Float32Array(dimensions * size), dimensions)
      this.geo.setAttribute(name, data)
      data.setUsage(THREE.DynamicDrawUsage)
      return data
    }
    this.positions = attribute('origin', 3)
    this.shapes = attribute('shape', 4)
    this.colors = attribute('ink', 4)
    const varyings = 'varying vec2 local; varying vec4 colorIn; varying float style, elevation;'
    const material = new THREE.ShaderMaterial({
      transparent: true, depthWrite: false, toneMapped: false, side: THREE.DoubleSide,
      uniforms: { mist: { value: texture } },
      vertexShader: `
        attribute vec3 origin;
        attribute vec4 shape;
        attribute vec4 ink;
        ${varyings}
        void main() {
          local = position.xy * 2.;
          elevation = origin.y;
          style = shape.w;
          colorIn = ink;
          ${vertex}
          gl_Position = projectionMatrix * point;
        }
      `,
      fragmentShader: `
        uniform sampler2D mist;
        ${varyings}
        void main() {
          float alpha = colorIn.a;
          vec3 rgb = colorIn.rgb;
          ${fragment}
          gl_FragColor = vec4(rgb, min(1., alpha));
          #include <colorspace_fragment>
        }
      `,
    })
    material.forceSinglePass = true
    const mesh = new THREE.Mesh(this.geo, material)
    mesh.frustumCulled = false
    mesh.renderOrder = order
    this.geo.instanceCount = 0
    scene.add(mesh)
  }

  add(x: number, y: number, z: number, a: number, b: number, c: number, d: number,
    color: number, alpha: number) {
    if (this.count >= this.positions.count || alpha <= 0) return
    const i = this.count++
    this.positions.setXYZ(i, x, y, z)
    this.shapes.setXYZW(i, a, b, c, d)
    this.tint.setHex(color)
    this.colors.setXYZW(i, this.tint.r, this.tint.g, this.tint.b, alpha)
  }

  upload() {
    this.geo.instanceCount = this.count
    if (!this.count) return
    for (const data of [this.positions, this.shapes, this.colors]) {
      data.clearUpdateRanges()
      data.addUpdateRange(0, this.count * data.itemSize)
      data.needsUpdate = true
    }
    this.count = 0
  }
}

type Kind = 'smoke' | 'flash' | 'flame' | 'spark' | 'debris' | 'scorch' | 'wave'
interface Particle {
  kind: Kind
  color: number
  x: number; y: number; z: number
  vx: number; vy: number; vz: number
  age: number; life: number; size: number; spin: number; alpha: number
}
interface Print { x: number; z: number; width: number; yaw: number; length: number; age: number }

export class Effects {
  private lastPrint = new Map<number, { x: number; z: number }>()
  private vehicles = new Map<number, Unit>()
  private particles: Particle[] = []
  private tracks: Print[] = []
  private marks: Batch
  private clouds: Batch
  private lines: Batch
  private debris = new THREE.InstancedMesh(
    new THREE.BoxGeometry(), new THREE.MeshLambertMaterial(), 192,
  )
  private placement = new THREE.Object3D()
  private tint = new THREE.Color()
  private tick = -1
  private lead = 0

  constructor(scene: THREE.Scene) {
    const noise = turbulence()
    this.marks = new Batch(scene, 2200, noise, ground, groundMask, 1)
    this.clouds = new Batch(scene, 1600, noise, billboard, spriteMask, 3)
    this.lines = new Batch(scene, 1800, noise, ribbon, lineMask, 4)
    this.debris.frustumCulled = false
    this.debris.instanceMatrix.setUsage(THREE.DynamicDrawUsage)
    this.debris.count = 0
    scene.add(this.debris)
  }

  reset() {
    this.particles.length = this.tracks.length = this.debris.count = 0
    this.vehicles.clear()
    this.lastPrint.clear()
    this.tick = -1
    this.lead = 0
    this.marks.upload()
    this.clouds.upload()
    this.lines.upload()
  }

  private emit(kind: Kind, color: number, x: number, y: number, z: number, size: number,
    life: number, vx = 0, vy = 0, vz = 0, alpha = 1, delay = 0) {
    this.particles.push({ kind, color, x, y, z, vx, vy, vz, life, size,
      age: -delay, spin: signed() * Math.PI, alpha })
  }

  event(e: GameEvent) {
    const { x, z } = e
    if (e.type === 'fire') {
      const tank = e.kind === 'tank'
      // The authority starts a shell at the collision radius. Match the rig's longer barrel.
      const dx = Math.sin(e.heading), dz = Math.cos(e.heading)
      const extension = tank ? .96 : .12
      const mx = x + dx * extension, mz = z + dz * extension, y = tank ? 1.021 : 1.057
      const s = tank ? 1.07 : .56
      this.emit('flash', 0xff840f, mx, y, mz, 3.35 * s, .14, 0, 0, 0, 1.65)
      this.emit('flame', 0xffba28, mx, y, mz, 1.45 * s, .12, dx * 5, .36, dz * 5)
      this.emit('spark', 0xffe78a, mx, y, mz, .23 * s, .103, dx * 12 * s, .17, dz * 12 * s)
      if (tank) {
        for (const side of [-1, 1]) {
          this.emit('smoke', 0xcdc7b6, mx, y, mz, 1.39, .53,
            dx + side * dz * 1.7, 1.14, dz - side * dx * 1.7, .64)
        }
      }
    } else if (e.type === 'hit') {
      const color = hitColor[e.arc], rear = e.arc === 'rear', tank = e.damage >= 20
      const s = (tank ? 1.22 : .81) * (rear ? 1.23 : 1)
      const y = e.arc === 'base' ? 1.68 : .92
      const unit = this.vehicles.get(e.id)
      const normal = unit ? Math.atan2(x - unit.x, z - unit.z) : TAU * random()
      this.emit('flash', color, x, y, z, 3.5 * s, rear ? .38 : .26, 0, .51, 0, 1.94)
      this.emit('flame', color, x, y, z, 1.49 * s, .167, 0, .14, 0, 1.65)
      this.emit('wave', color, x, .051, z, 2.73 * s, .295, 0, 0, 0, .79)
      if (rear || tank) this.emit('smoke', 0x765a46, x, y, z, 1.74 * s, .8, .56, 1.9, 0, .64, .11)
      for (let i = 0; i < (tank ? 15 : 9); ++i) {
        const angle = normal + signed() * (i < 3 ? 3.14 : 1.58)
        const speed = (2 + 5.6 * random()) * s
        this.emit('spark', color, x, y, z, .078 + random() * .088, .21 + .247 * random(),
          Math.sin(angle) * speed, .52 + random() * 6, Math.cos(angle) * speed)
      }
    } else if (e.type === 'destroy') {
      this.explode(e)
      this.lastPrint.delete(e.id)
    }
  }

  private explode(e: GameEvent & { type: 'destroy' }) {
    const { x, z } = e
    const hq = e.kind === 'hq', s = STATS[e.kind].r ** .8
    this.emit('scorch', 0x281811, x, .029, z, 5.31 * s, 22, 0, 0, 0, .94)
    this.emit('wave', 0xffedb9, x, .044, z, 9.73 * s, .57, 0, 0, 0, .83)
    this.emit('flash', 0xff9b25, x, s, z, 8.27 * s, .48, 0, .67, 0, 2.7)
    for (let i = 0; i < (hq ? 24 : 11); i++) {
      const a = i * 2.4, dx = Math.sin(a), dz = Math.cos(a)
      const delay = i === 0 ? 0 : random() * (hq ? 1.32 : .37)
      const px = x + dx * random() * s, pz = z + dz * random() * s
      this.emit('flame', i % 2 ? 0xff5a09 : 0xe82a08, px, .57 * s, pz, (1.8 + random() * 1.7) * s,
        .32 + random() * .47, dx * 1.43, 1.7 + random() * 2.5, dz * 1.43, 1.62, delay)
      this.emit('smoke', i % 2 ? 0x51463f : 0x2e2a28, px, .71 * s, pz, (2.55 + random() * 1.62) * s,
        1.63 + random() * 1.46, dx * .78 + .87, 1.31 + random() * 1.31, dz * .78 - .11, .97, delay + .18)
      this.emit('smoke', 0xd8ad7f, x, .24, z, 2.96 * s, .74 + random() * .61,
        dx * 3.71 * s, .45, dz * 3.71 * s, .73)
    }
    for (let i = 0; i < (hq ? 46 : 17); ++i) {
      const color = i % 5 === 0 ? (e.team === 0 ? 0x215499 : 0x98281e) : 0x423b37
      this.emit('debris', color, x, .57 * s, z, (.077 + random() * .236) * s, 2.9 + random() * 3,
        signed() * 3.8 * s, 2.7 + random() * 7.8, signed() * 3.8 * s)
      this.emit('spark', 0xffaa12, x, s, z, .11, .49 + .35 * random(),
        signed() * 7.9, 1.6 + random() * 9.7, signed() * 7.9)
    }
  }

  private trail(unit: Unit, dt: number, time: number) {
    const { x, z, kind, heading, hp, id } = unit
    const body = STATS[kind], strength = hp / body.hp
    const forwardX = Math.sin(heading), forwardZ = Math.cos(heading)
    const cx = x - forwardX * body.r * .68, cz = z - forwardZ * body.r * .68
    if (strength < .5 && hp > 0) {
      const period = strength < .24 ? .113 : .235
      const phase = (time + id * .371) % period
      if (phase < dt) {
        const scale = kind === 'hq' ? 2.3 : 1
        this.emit('smoke', strength < .24 ? 0x302c2a : 0x655c51, cx, scale, cz,
          (1.09 + random() * .89) * scale, 1.4, 1.1 + signed() * .38, 1.88, -.36 + signed() * .19, .8)
        if (strength < .24) this.emit('flame', 0xff5700, cx, scale, cz, .69 * scale, .39, .27, 1.13, -.15)
      }
    }
    if (kind === 'hq') return
    // Stamp by distance travelled. This keeps the tread spacing independent of frame rate.
    const previous = this.lastPrint.get(id)
    if (previous && unit.moving) {
      const dx = cx - previous.x, dz = cz - previous.z, length = Math.hypot(dx, dz)
      if (length < .34) return
      if (length < 2.5) {
        const tank = kind === 'tank'
        this.tracks.push({ x: cx - dx * .5, z: cz - dz * .5, yaw: Math.atan2(dx, dz),
          length: length + .048, width: tank ? 1.951 : 1.492, age: 0 })
        const side = signed() * (tank ? .72 : .53)
        this.emit('smoke', 0xffd49a, cx + forwardZ * side, .195, cz - forwardX * side,
          1.3 + random() * .82, .65 + .42 * random(), .63 - forwardX, .52 + random() * .4,
          -.19 - forwardZ, tank ? .45 : .39)
      }
    }
    this.lastPrint.set(id, { x: cx, z: cz })
  }

  private drawParticle(p: Particle, dt: number) {
    const { kind, color, x, y, z, size, spin, vx, vy, vz } = p
    const t = p.age / p.life, fade = 1 - t
    if (kind === 'smoke') {
      const d = size * (.39 + .84 * Math.sqrt(t))
      this.clouds.add(x, y, z, d * 1.23, d, spin * (1 + .37 * t), 0, color,
        p.alpha * Math.min(1, .41 + t * 7) * fade)
    } else if (kind === 'flash' || kind === 'flame') {
      const d = size * (kind === 'flash' ? .77 + .45 * t : .76 + .35 * Math.sin(t * Math.PI))
      this.clouds.add(x, y, z, d, d, spin + t * .37, kind === 'flash' ? 1 : 2, color, p.alpha * fade)
    } else if (kind === 'spark') {
      const tail = Math.min(.091, p.age + .022)
      this.lines.add(x, y, z, vx * tail, vy * tail, vz * tail, size * (1 - .67 * t), color,
        Math.min(1.6, fade * 2.8))
      p.vy -= 18 * dt
      if (y < 0) p.age = p.life
    } else if (kind === 'scorch' || kind === 'wave') {
      const wave = kind === 'wave'
      const d = size * (wave ? .09 + .91 * (1 - fade * fade) : 1)
      this.marks.add(x, y, z, d, d, spin, wave ? 3 : 2, color,
        p.alpha * (wave ? fade * fade : Math.min(1, fade * 2)))
    } else if (kind === 'debris' && this.debris.count < this.debris.instanceMatrix.count) {
      const d = size * Math.min(1, fade * 4)
      const turn = spin * 4 * Math.min(p.age, 1)
      this.placement.position.set(x, Math.max(.038, y), z)
      this.placement.rotation.set(turn, turn * .7, spin)
      this.placement.scale.set(d, d * .43, d * .69)
      this.placement.updateMatrix()
      this.debris.setMatrixAt(this.debris.count, this.placement.matrix)
      this.debris.setColorAt(this.debris.count++, this.tint.setHex(color))
      if (y < 1) this.marks.add(x, .021, z, d * 2.86, d * 2.24, spin, 2, 0x271913, .63 * (1 - y))
      p.vy -= 18 * dt
      if (p.y < .063 && p.vy < 0) {
        p.y = .063
        p.vy = p.vy < -2 ? -.24 * p.vy : 0
        p.vx *= .39
        p.vz *= .39
      }
    }
    p.x += p.vx * dt
    p.y += p.vy * dt
    p.z += p.vz * dt
  }

  update(state: State, dtSeconds: number, timeSeconds: number) {
    const dt = Math.max(0, Math.min(dtSeconds, .085))
    this.debris.count = 0
    this.vehicles.clear()
    for (const unit of state.units) {
      this.vehicles.set(unit.id, unit)
      this.trail(unit, dt, timeSeconds)
    }
    if (this.tracks.length > 2000) this.tracks.splice(0, this.tracks.length - 2000)
    let active = 0
    for (const mark of this.tracks) {
      mark.age += dt
      if (mark.age >= 6) continue
      const heavy = mark.width > 1.6
      this.marks.add(mark.x, .022, mark.z, mark.width, mark.length, mark.yaw, heavy ? 1.42 : .98,
        0x532e18, (heavy ? .43 : .315) * (1 - mark.age / 6))
      this.tracks[active++] = mark
    }
    this.tracks.length = active
    // Cap the burst load during synchronized attacks and reuse the active prefix.
    if (this.particles.length > 2600) this.particles.splice(0, this.particles.length - 2600)
    active = 0
    for (const particle of this.particles) {
      if (particle.age >= particle.life) continue
      if (particle.age >= 0) this.drawParticle(particle, dt)
      particle.age += dt
      this.particles[active++] = particle
    }
    this.particles.length = active

    // Extrapolate at most one server tick, stopping at the target's collision hull.
    this.lead = this.tick === state.tick ? Math.min(this.lead + dt, 1 / TICK_RATE) : 0
    this.tick = state.tick
    for (const shot of state.projectiles) {
      const target = this.vehicles.get(shot.target)
      if (!target) continue
      const dx = target.x - shot.x, dz = target.z - shot.z
      const length = Math.hypot(dx, dz)
      if (!length) continue
      const tank = shot.kind === 'tank'
      const travel = Math.min(this.lead * (tank ? 44 : 68), Math.max(0, length - STATS[target.kind].r))
      const x = shot.x + dx * travel / length, z = shot.z + dz * travel / length
      const tail = (tank ? 2.59 : 1.74) / length
      this.lines.add(x, 1.045, z, dx * tail, 0, dz * tail, tank ? .28 : .151, 0xff7612, 1.48)
      this.lines.add(x, 1.045, z, dx * tail * .83, 0, dz * tail * .83, tank ? .113 : .074, 0xfff7b9, 2.12)
      const width = tank ? .86 : .51
      this.clouds.add(x, 1.045, z, width, width, 0, 2, 0xffb625, 1.41)
    }
    if (this.debris.count) {
      this.debris.instanceMatrix.needsUpdate = true
      this.debris.instanceColor!.needsUpdate = true
    }
    this.marks.upload()
    this.clouds.upload()
    this.lines.upload()
  }
}
