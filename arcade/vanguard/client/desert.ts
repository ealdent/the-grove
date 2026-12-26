import * as THREE from 'three'
import { BASES, DEPOTS, ROCKS, SIZE } from '../shared/map.ts'
import type { Circle } from '../shared/types.ts'

type Point = [number, number, number]
type Waypoint = [number, number]
type Random = () => number
const TAU = Math.PI * 2
const BORDER = 14
const WIDTH = SIZE + 2 * BORDER
const HORIZON = 500

function seededRandom(seed: number): Random {
  return () => ((seed = Math.imul(seed, 1664525) + 1013904223) >>> 0) / 4294967296
}

function surface(size: number) {
  const canvas = document.createElement('canvas')
  canvas.width = canvas.height = size
  return canvas.getContext('2d', { willReadFrequently: true })!
}

// Continuous value noise on a torus, for both the basin and the wind-blown sand.
function noiseField(random: Random) {
  const grid = Float32Array.from({ length: 256 * 256 }, () => random() - .5)
  const at = (x: number, y: number, mask: number) => grid[(x & mask) + ((y & mask) << 8)]
  const smooth = (t: number) => t * t * (3 - 2 * t)
  return (x: number, y: number, period = 256) => {
    const i = Math.floor(x), j = Math.floor(y)
    const u = smooth(x - i), v = smooth(y - j)
    const m = period - 1
    return (at(i, j, m) * (1 - u) + at(i + 1, j, m) * u) * (1 - v)
      + (at(i, j + 1, m) * (1 - u) + at(i + 1, j + 1, m) * u) * v
  }
}

// Bake the drainage patterns, roads, markings and contact shadows into one albedo.
function sand(random: Random) {
  const noise = noiseField(random)
  const ctx = surface(2048)
  const field = surface(512)
  const data = field.createImageData(512, 512)
  for (let y = 0, i = 0; y < 512; y++) {
    for (let x = 0; x < 512; x++, i += 4) {
      const v = y + noise(x / 61, y / 51) * 37 + noise(x / 13, y / 11) * 5
      const bed = noise(x / 76, v / 75)
      const relief = 44 * bed + 25 * noise(x / 29, v / 21)
        + 19 * noise(x / 18, v / 5) + 9 * noise(x / 7, y / 3) + 7 * random()
      const chalk = Math.max(0, noise(x / 50, v / 35) - 0.06) * 79
      data.data[i] = 199 + relief
      data.data[i + 1] = 142 + relief + chalk
      data.data[i + 2] = 86 + relief + chalk * 1.36
      data.data[i + 3] = 255
    }
  }
  field.putImageData(data, 0, 0)
  ctx.drawImage(field.canvas, 0, 0, 2048, 2048)
  const scale = ctx.canvas.width / WIDTH
  ctx.scale(scale, scale)
  ctx.translate(BORDER, BORDER)

  const smudge = surface(64)
  const shade = smudge.createRadialGradient(32, 32, 0, 32, 32, 32)
  shade.addColorStop(0, '#3f190f')
  shade.addColorStop(.5, '#51231399')
  shade.addColorStop(1, '#6c372000')
  smudge.fillStyle = shade
  smudge.fillRect(0, 0, 64, 64)
  function shadow(x: number, z: number, r: number, a: number) {
    ctx.globalAlpha = a
    ctx.drawImage(smudge.canvas, x - r, z - r, r * 2, r * 2)
    ctx.globalAlpha = 1
  }

  function road(points: Waypoint[], width: number, wear: number, loop = false) {
    const spline = new THREE.CatmullRomCurve3(points.map(([x, z]) => new THREE.Vector3(x, 0, z)), loop)
    const center = spline.getSpacedPoints(Math.ceil(spline.getLength() * 2))
    const normals = center.map((p, i) => {
      const dir = center[i + 1]?.clone().sub(p) ?? p.clone().sub(center[i - 1])
      return new THREE.Vector2(-dir.z, dir.x).normalize()
    })
    function trail(offset: number, breadth: number, ink: string, dash: number[] = [], wobble = 0) {
      ctx.beginPath()
      for (let i = 0; i < center.length; i++) {
        const p = center[i], n = normals[i]
        const d = offset + wobble * (noise(i * .1, offset) + .32 * noise(i * .4, offset + 7))
        ctx.lineTo(p.x + n.x * d, p.z + n.y * d)
      }
      if (loop) ctx.closePath()
      ctx.strokeStyle = ink
      ctx.lineWidth = breadth
      ctx.setLineDash(dash)
      ctx.stroke()
    }
    ctx.save()
    ctx.globalAlpha = wear
    ctx.lineJoin = 'round'
    for (let j = 0; j < 6; j++) {
      trail(0, width * (1.46 - j * .098), '#7a4d3812', [], .74)
    }
    trail(0, width * .83, '#ffe5b83f', [], .41)
    trail(0, width * .62, '#ffe4b51e', [], .71)
    for (const side of [-1, 1]) {
      const d = width * .31 * side
      trail(d, width * .17, '#a565392b', [], .32)
      trail(d + .13, .09, '#6c36132a', [], .33)
      trail(d, .29, '#80471d60', [.09, .13], .33)
      trail(d + .06 * side, .06, '#ffebac55', [], .36)
      trail(d * .55, .2, '#73351519', [], .64)
    }
    for (let i = 0; i < center.length; i++) {
      const p = center[i], n = normals[i]
      const d = (random() - .5) * width * 1.8
      ctx.fillStyle = random() < .6 ? '#8b532829' : '#ffffdd33'
      ctx.beginPath()
      ctx.ellipse(p.x + n.x * d, p.z + n.y * d, random() * .32, random() * .13, random() * TAU, 0, TAU)
      ctx.fill()
    }
    ctx.restore()
  }

  const gate = BASES[0], yard = DEPOTS[0]
  const mirrored = ([x, z]: Waypoint): Waypoint => [SIZE - x, SIZE - z]
  const tracks: [Waypoint[], number, number, boolean?][] = [
    [[[gate.x, gate.z], [13, 79], [9, 68], [yard.x, yard.z]], 3.7, .91],
    [[[yard.x, yard.z], [19, 51], [28, 49], [43, 52], [50, 50]], 2.8, .61],
    [[[yard.x, yard.z], [13, 44], [24, 35], [39, 26], [58, 35], [72, 23], [86, 14]], 2.1, .29],
    [[[gate.x, gate.z], [25, 82], [35, 74], [40, 63], [50, 50]], 4.4, .83],
    [[[11, 93], [10, 89], [14, 81], [21, 80], [23, 82], [22, 85], [16, 92], [13, 93.5]], 2.7, .56, true],
  ]
  for (const [points, width, wear, loop] of tracks) {
    road(points, width, wear, loop)
    road(points.map(mirrored), width, wear, loop)
  }

  // Broken pavement and approach chevrons around both vehicle bays.
  for (const { x, z } of [...BASES, ...DEPOTS]) {
    const hq = BASES.some(b => x === b.x && z === b.z)
    const radius = hq ? 5.15 : 4.48
    shadow(x, z, radius * 1.55, .53)
    ctx.save()
    ctx.translate(x, z)
    if (z < 50) ctx.rotate(Math.PI)
    ctx.beginPath()
    for (let i = 0; i < 8; i++) {
      const a = (i + .5) * TAU / 8
      ctx.lineTo(Math.cos(a) * radius, Math.sin(a) * radius)
    }
    ctx.closePath()
    ctx.clip()
    ctx.fillStyle = hq ? '#605d58be' : '#746552aa'
    ctx.fill()
    ctx.lineWidth = .4
    ctx.strokeStyle = '#f1deb198'
    ctx.stroke()
    for (let i = -4; i <= 4; i += 2) {
      ctx.fillStyle = '#2f251d4f'
      ctx.fillRect(i, -5, .06, 10)
      ctx.fillRect(-5, i, 10, .06)
    }
    for (let side = 0; side < 4; side++) {
      ctx.rotate(Math.PI / 2)
      ctx.fillStyle = '#edd9ab9e'
      for (let i = -2; i <= 2; i++) ctx.fillRect(i * .87 - .22, radius - .96, .44, .12)
      ctx.fillStyle = '#ffad34bb'
      for (let i = 0; i < 4; i++) {
        ctx.save()
        ctx.translate(2.24 + i * .27, -radius + 1.92 + i * .27)
        ctx.rotate(-.76)
        ctx.fillRect(-.34, -.07, .68, .14)
        ctx.restore()
      }
    }
    ctx.restore()
    shadow(x, z, radius * 1.05, .89)
  }

  ctx.strokeStyle = '#fff2ca9c'
  ctx.lineWidth = .12
  ctx.setLineDash([1.25, 1.25])
  ctx.strokeRect(0, 0, SIZE, SIZE)
  ctx.setLineDash([])

  function finish() {
    // One small tile for the detail pass. All noise is periodic across its edges.
    const grain = surface(512), pixels = grain.createImageData(512, 512)
    for (let y = 0, i = 0; y < 512; y++) {
      for (let x = 0; x < 512; x++, i += 4) {
        const phase = (x * 13 + y * 71) * TAU / 512
          + 1.3 * noise(x / 4, y / 4, 128)
          + 12 * noise(x / 64, y / 64, 8)
        const ripple = Math.cos(phase) * (1 + Math.sin(phase))
        const value = 128 + (random() - .5) * 25 + 11 * noise(x / 4, y / 4, 128)
          + ripple * (9 + 24 * noise(x / 32, y / 32, 16))
        pixels.data[i] = pixels.data[i + 1] = pixels.data[i + 2] = value
        pixels.data[i + 3] = 255
      }
    }
    grain.putImageData(pixels, 0, 0)
    ctx.resetTransform()
    ctx.globalCompositeOperation = 'soft-light'
    ctx.fillStyle = ctx.createPattern(grain.canvas, 'repeat')!
    ctx.fillRect(0, 0, 2048, 2048)
    ctx.globalCompositeOperation = 'source-over'
    const fade = ctx.createLinearGradient(0, 0, 126, 0)
    fade.addColorStop(0, '#cc975f')
    fade.addColorStop(1, '#cc975f00')
    ctx.fillStyle = fade
    for (let side = 0; side < 4; side++) {
      ctx.fillRect(0, 0, 126, 2048)
      ctx.translate(2048, 0)
      ctx.rotate(Math.PI / 2)
    }
    const map = new THREE.CanvasTexture(ctx.canvas)
    // Clamp the flat outer texels across the horizon. Detail UVs continue
    // uninterrupted over the whole ground plane.
    map.repeat.setScalar(HORIZON / WIDTH)
    map.offset.setScalar((1 - HORIZON / WIDTH) / 2)
    map.colorSpace = THREE.SRGBColorSpace
    map.anisotropy = 4
    return map
  }
  return { shadow, finish }
}

// The broad color wash can stay coarse. A separate, tiling layer gives the
// sand sharp grit at close range and the walls their fine sediment bands.
function surfaceDetail(stone: boolean) {
  const random = seededRandom(4049)
  const noise = noiseField(random)
  const pixels = new Uint8Array(512 * 512)
  for (let y = 0, i = 0; y < 512; y++) {
    for (let x = 0; x < 512; x++, i++) {
      const grain = random() - .5
      if (stone) {
        const v = y + noise(x / 128, y / 128, 4) * 17
        const strata = 67 * noise(x / 64, v / 16, 8) + 28 * noise(x / 32, v / 4, 16)
        pixels[i] = Math.min(255, 220 + strata + 24 * grain)
      } else {
        pixels[i] = Math.min(255, 199 + grain * 149 + 63 * noise(x / 4, y / 4, 128))
      }
    }
  }
  const texture = new THREE.DataTexture(pixels, 512, 512, THREE.RedFormat)
  texture.wrapS = texture.wrapT = THREE.RepeatWrapping
  texture.repeat.setScalar(stone ? 1 : HORIZON / 7)
  texture.magFilter = THREE.LinearFilter
  texture.minFilter = THREE.LinearMipmapLinearFilter
  texture.generateMipmaps = true
  texture.needsUpdate = true
  return texture
}

// Flat faces share a material, so thousands of rocks, agaves and stakes take just
// two draws. Small pieces have baked contact shade and can skip the shadow map.
class Faces {
  private positions: number[] = []
  private colors: number[] = []
  private color = new THREE.Color()

  triangle(a: Point, b: Point, c: Point, color: number, light = 1) {
    this.positions.push(...a, ...b, ...c)
    const { r, g, b: blue } = this.color.setHex(color).multiplyScalar(light)
    for (let i = 0; i < 3; i++) this.colors.push(r, g, blue)
  }

  quad(a: Point, b: Point, c: Point, d: Point, color: number, light = 1) {
    this.triangle(a, b, c, color, light)
    this.triangle(a, c, d, color, light)
  }

  post(x: number, z: number, bottom: number, top: number, w: number, d: number, ink: number) {
    const corners: Point[] = [[x - w, top, z - d], [x + w, top, z - d],
      [x + w, top, z + d], [x - w, top, z + d]]
    for (let i = 0; i < 4; i++) {
      const a = corners[i], b = corners[(i + 1) % 4]
      this.quad([a[0], bottom, a[2]], a, b, [b[0], bottom, b[2]], ink)
    }
    this.quad(corners[3], corners[2], corners[1], corners[0], ink)
  }

  addTo(scene: THREE.Scene, cast: boolean) {
    const geometry = new THREE.BufferGeometry()
    geometry.setAttribute('position', new THREE.Float32BufferAttribute(this.positions, 3))
    geometry.setAttribute('color', new THREE.Float32BufferAttribute(this.colors, 3))
    geometry.computeVertexNormals()
    const material = new THREE.MeshLambertMaterial({ vertexColors: true })
    if (cast) {
      const uv: number[] = []
      for (let i = 0; i < this.positions.length; i += 3) {
        const x = this.positions[i], y = this.positions[i + 1], z = this.positions[i + 2]
        uv.push((x - .64 * z) / 7, (y + .13 * z + .09 * x) / 5)
      }
      geometry.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2))
      material.aoMap = surfaceDetail(true)
      material.aoMapIntensity = 1.75
    }
    const mesh = new THREE.Mesh(geometry, material)
    mesh.castShadow = cast
    mesh.receiveShadow = true
    scene.add(mesh)
  }
}

export function makeDesert(scene: THREE.Scene) {
  const random = seededRandom(9834)
  const ground = sand(seededRandom(4912))
  const rock = new Faces(), detail = new Faces()

  // A common, slightly tilted bedding plane runs through all the crags of one
  // formation. Eroded ledges become dark seams under the exposed sandstone.
  function mesa(x: number, z: number, r: number, height: number, slope: number, light: number, cover?: Circle) {
    const n = Math.floor(7 + random() * 4)
    const phase = random() * TAU
    const sides = Array.from({ length: n }, (_, i) => {
      const a = phase + (i + random() * .3) * TAU / n
      const edge = r * (.76 + random() * .31)
      return { x: Math.cos(a) * edge, z: Math.sin(a) * edge,
        lean: random() * .18, rise: random() * .07, value: .8 + random() * .3 }
    })
    const shift = (random() - .5) * r * .56
    const taper = random() * .23
    let prev: Point[] = []
    // The near face can rise steeply. Grade the far face so a buggy hugging
    // cover still has its turret visible from the angled tactical camera.
    function grade(x: number, z: number) {
      if (!cover) return 1
      return 1 - (.56 * Math.max(0, cover.z - z) + .17 * Math.abs(x - cover.x)) / cover.r
    }

    function shelf(y: number, radius: number, ink: number, brightness = 1) {
      const ring: Point[] = sides.map(s => {
        const reach = radius - y * (taper + s.lean)
        const px = x + s.x * reach + shift * y, pz = z + s.z * reach
        return [px, (y + s.rise + slope * s.x / r) * height * grade(px, pz), pz]
      })
      if (prev.length) {
        for (let i = 0; i < n; i++) {
          const j = (i + 1) % n
          rock.quad(prev[i], ring[i], ring[j], prev[j], ink,
            brightness * light * sides[i].value * (.94 + random() * .12))
        }
      }
      prev = ring
    }
    shelf(-.17, 1.01, 0)
    shelf(.19, .88, 0x9f5941, .78)
    const ledge = .34 + .31 * random()
    shelf(ledge, .84, 0xaf6547)
    shelf(ledge + .025, .82, 0xbb7252)
    shelf(ledge + .074, .8, 0x713c30)
    shelf(ledge + .087, .86, 0x86462f)
    shelf(.88, .85, 0xb76949)
    shelf(.95, .84, 0xca825c)
    shelf(1, .74, 0xe0a16e)
    for (let i = 0; i < n; i++) {
      rock.triangle([x + shift, height * 1.037 * grade(x + shift, z), z], prev[(i + 1) % n], prev[i],
        0xc5835c, light * (.96 + random() * .08))
    }
  }

  function stone(x: number, z: number, r: number, color: number) {
    const batch = r < .36 ? detail : rock
    const sides = r < .36 ? 4 : 6
    const angle = random() * TAU
    const height = r * (.34 + .67 * random())
    const top: Point = [x + r * .25, height, z - r * .19]
    const value = .76 + random() * .4
    const base: Point[] = [], rim: Point[] = []
    for (let i = 0; i < sides; i++) {
      const a = angle + i * TAU / sides
      const reach = r * (.83 + random() * .31)
      const dx = Math.cos(a) * reach, dz = Math.sin(a) * reach
      base.push([x + dx, -.06 * r, z + dz])
      rim.push([x + dx * .81, height * (.5 + .48 * random()), z + dz * .72])
    }
    for (let i = 0; i < sides; i++) {
      const j = (i + 1) % sides
      batch.quad(base[i], rim[i], rim[j], base[j], color, value * .7)
      batch.triangle(top, rim[j], rim[i], color, value)
    }
    ground.shadow(x, z, r * 1.96, .51)
  }

  function scrub(x: number, z: number, size: number) {
    const shade = random() < .55 ? 0x808152 : random() < .55 ? 0x687658 : 0xb08441
    ground.shadow(x, z, size * 1.7, .51)
    for (let i = 0; i < 10; i++) {
      const a = 2.4 * i + random() * .52
      const dx = Math.sin(a), dz = Math.cos(a)
      const h = size * (.58 + i * .09) * (.58 + random() * .45)
      const w = size * (.9 - i * .07)
      const apex: Point = [x + dx * w, h, z + dz * w]
      const ridge: Point = [x + dx * w * .42, h * .7, z + dz * w * .42]
      const base: Point = [x, 0, z]
      for (const sign of [-1, 1]) {
        const edge: Point = [ridge[0] + sign * dz * size * .12, h * .53,
          ridge[2] - sign * dx * size * .12]
        const l = sign === -1 ? edge : ridge, r = sign === -1 ? ridge : edge
        detail.triangle(base, l, r, shade, .69)
        detail.triangle(l, apex, r, shade, 1.08 + sign * .2)
      }
    }
  }

  for (const cover of ROCKS) {
    const { x, z, r } = cover
    ground.shadow(x, z, r * 2, .5)
    const slope = (random() - .5) * .19
    const height = Math.min(3.9, r * (.51 + random() * .75))
    const phase = random() * TAU
    mesa(x, z, r, height, slope, 1, cover)
    for (let j = 0; j < 4; j++) {
      const a = phase + j * 1.7
      mesa(x + Math.cos(a) * r * .61, z + Math.sin(a) * r * .61, r * (.31 + random() * .18),
        height * (.27 + .73 * random()), slope, .88 + random() * .17, cover)
    }
    for (let i = 0; i < 34; i++) {
      const a = random() * TAU
      const reach = r * (.84 + .48 * random())
      const px = x + Math.cos(a) * reach, pz = z + Math.sin(a) * reach
      if (i % 5 === 0) scrub(px, pz, .23 + .54 * random())
      else stone(px, pz, .09 + (.15 + Math.max(0, r - reach)) * random(), 0xb67951)
    }
  }

  // Larger silhouettes stand back from the playable boundary, particularly on
  // the camera side where tall foreground cliffs would hide vehicles.
  function perimeter(side: number, t: number, d: number): Waypoint {
    switch (side) {
      case 0: return [t, -d]
      case 1: return [SIZE + d, t]
      case 2: return [SIZE - t, SIZE + d]
      default: return [-d, SIZE - t]
    }
  }

  for (let side = 0; side < 4; side++) {
    for (let i = -1; i < 12; i++) {
      const r = 4 + random() * 9
      const [x, z] = perimeter(side, i * 10, r + 4 + random() * 10)
      const height = r * (side === 2 ? .61 : .63 + .8 * random())
      mesa(x, z, r, height, .04, .96)
      const [cx, cz] = perimeter(side, i * 10 + 5, 25 + random() * 12)
      mesa(cx, cz, 12 + 11 * random(), height * 1.58, -.03, 1.2)
      if (random() < .28) continue
      const [bx, bz] = perimeter(side, i * 10 + 6, 7)
      mesa(bx, bz, 3 + 2 * random(), (side === 2 ? 1.3 : 3) + 1.1 * random(), .05, 1.06)
      for (let j = 0; j < 12; j++) {
        const [px, pz] = perimeter(side, i * 10 + 1 + random() * 10, 2 + random() * 4)
        stone(px, pz, .15 + random() * 1.15, 0xb37855)
      }
    }

    // Black and white stakes with amber reflective caps mark the combat boundary.
    for (let t = 0; t < SIZE; t += 10) {
      const [x, z] = perimeter(side, t, .49)
      let bottom = 0
      for (const [top, w, ink] of [[.18, .16, 0x484242], [.53, .086, 0x383633],
        [.74, .086, 0xf6edd9], [.88, .086, 0xf58824]]) {
        rock.post(x, z, bottom, top, w, w, ink)
        bottom = top
      }
      ground.shadow(x, z, .58, .52)
    }
  }

  // The depots sit beside a pair of utility lines just outside the boundary.
  for (const x of [-1.78, SIZE + 1.78]) {
    for (let z = 4; z <= SIZE; z += 16) {
      rock.post(x, z, 0, .7, .2, .2, 0x514a42)
      rock.post(x, z, .7, 4.18, .11, .11, 0x714a39)
      rock.post(x, z, 1, 1.36, .12, .12, 0xe9d5a9)
      rock.post(x, z, 3.65, 3.8, 1, .1, 0x523d31)
      ground.shadow(x, z, .87, .68)
      for (const dx of [-.8, .8]) {
        const px = x + dx
        rock.post(px, z, 3.8, 4.06, .085, .085, 0xa7b1ae)
        rock.post(px, z, 3.9, 3.98, .12, .12, 0x485556)
        if (z + 16 > SIZE) continue
        const line = (t: number, edge: number): Point => [px + edge, 4.06 - t * (1 - t) * 4, z + 16 * t]
        for (let i = 0; i < 10; i++) {
          const a = i / 10, b = (i + 1) / 10
          rock.quad(line(a, -.023), line(b, -.023), line(b, .023), line(a, .023), 0x27252a)
        }
      }
    }
  }

  for (let i = 0; i < 164; i++) {
    const x = random() * 114 - 7, z = random() * 114 - 7
    if ([...BASES, ...DEPOTS].some(p => Math.hypot(x - p.x, z - p.z) < 6.3)) continue
    for (let j = 0; j < 7; j++) {
      const px = x + (random() - .5) * 4, pz = z + (random() - .5) * 3
      if (j <= 1 && random() < .52) scrub(px, pz, .18 + .22 * random())
      else stone(px, pz, .04 + .15 * random(), random() < .3 ? 0x765043 : 0xc18962)
    }
  }

  rock.addTo(scene, true)
  detail.addTo(scene, false)
  const floor = new THREE.Mesh(new THREE.PlaneGeometry(HORIZON, HORIZON),
    new THREE.MeshLambertMaterial({ map: ground.finish(), aoMap: surfaceDetail(false) }))
  floor.rotation.x = -Math.PI / 2
  floor.position.set(SIZE / 2, 0, SIZE / 2)
  floor.receiveShadow = true
  scene.add(floor)
  return wind(scene, random)
}

// Thin gusts of dust skim the ground. Keep them translucent enough to read
// vehicle silhouettes even when several sheets of sand cross the same road.
function wind(scene: THREE.Scene, random: Random) {
  const mask = surface(128)
  const noise = noiseField(random)
  const img = mask.createImageData(128, 128)
  for (let y = 0, i = 0; y < 128; y++) {
    for (let x = 0; x < 128; x++, i += 4) {
      const falloff = Math.max(0, 1 - ((x - 64) ** 2 + (y - 64) ** 2) / 4096)
      const cloud = .47 + noise(x / 41, y / 11) + .35 * noise(x / 25, y / 2)
      img.data[i] = 255
      img.data[i + 1] = 225
      img.data[i + 2] = 175
      img.data[i + 3] = 255 * falloff * falloff * cloud
    }
  }
  mask.putImageData(img, 0, 0)
  const texture = new THREE.CanvasTexture(mask.canvas)
  texture.colorSpace = THREE.SRGBColorSpace
  const material = new THREE.MeshBasicMaterial({
    map: texture, transparent: true, depthWrite: false, opacity: .21,
  })
  const geometry = new THREE.PlaneGeometry(1, 1)
  const gusts = new THREE.InstancedMesh(geometry, material, 24)
  gusts.frustumCulled = false
  scene.add(gusts)
  const ribbons = Array.from({ length: gusts.count }, () => ({
    x: random() * 140, z: random() * 110 - 5, speed: 1.7 + 2.8 * random(),
    size: 13 + random() * 16,
  }))
  const placement = new THREE.Object3D()
  placement.rotation.set(-Math.PI / 2, 0, .18, 'YXZ')
  return (timeSeconds: number, _dtSeconds: number) => {
    ribbons.forEach((r, i) => {
      const x = ((r.x + timeSeconds * r.speed) % 140) - 20
      placement.position.set(x, .28, r.z - (x - 50) * .18)
      placement.scale.set(r.size, r.size * (.17 + .03 * Math.sin(timeSeconds + r.x)), 1)
      placement.updateMatrix()
      gusts.setMatrixAt(i, placement.matrix)
    })
    gusts.instanceMatrix.needsUpdate = true
  }
}
