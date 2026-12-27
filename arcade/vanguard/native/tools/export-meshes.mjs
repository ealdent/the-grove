// Optional offline art bake. From arcade/vanguard, install playwright-core and run
// node native/tools/export-meshes.mjs with Chrome installed. No browser at runtime.
import { build } from 'esbuild'
import { chromium } from 'playwright-core'
import { mkdir, writeFile } from 'node:fs/promises'
import { resolve } from 'node:path'

async function bake() {
  const THREE = await import('three')
  const { GLTFExporter } = await import('three/addons/exporters/GLTFExporter.js')
  const { mergeVertices } = await import('three/addons/utils/BufferGeometryUtils.js')
  const { makeDesert } = await import('./client/desert.ts')
  const { makeModel } = await import('./client/models.ts')

  async function save(name, object) {
    const glb = await new GLTFExporter().parseAsync(object, { binary: true })
    const reader = new FileReader()
    const done = new Promise(resolve => reader.onload = () => resolve(reader.result.split(',')[1]))
    reader.readAsDataURL(new Blob([glb]))
    await window.store(name, await done)
  }

  // Systole generates face normals on import. Index by position and paint alone.
  function painted(mesh) {
    const g = mesh.geometry.clone()
    g.deleteAttribute('normal')
    const c = g.attributes.color
    const rgba = new Uint8Array(c.count * 4)
    for (let i = 0; i < c.count; ++i) {
      for (let j = 0; j < 3; ++j)
        rgba[i * 4 + j] = Math.min(255, Math.round(255 * c.array[i * 3 + j]))
      rgba[i * 4 + 3] = 255
    }
    g.setAttribute('color', new THREE.Uint8BufferAttribute(rgba, 4, true))
    const mat = new THREE.MeshStandardMaterial({ vertexColors: true })
    if (mesh.material.aoMap) {
      // The outcrops use fine sediment bands. Bake the AO pass into a grey albedo.
      const samples = mesh.material.aoMap.image.data
      const texels = new Uint8ClampedArray(512 * 512 * 4)
      for (let i = 0; i < samples.length; ++i) {
        const t = 255 * Math.pow(Math.max(0, 1 - (1 - samples[i] / 255) * 1.75), 1 / 2.2)
        texels.set([t, t, t, 255], 4 * i)
      }
      const surface = document.createElement('canvas')
      surface.width = surface.height = 512
      surface.getContext('2d').putImageData(new ImageData(texels, 512), 0, 0)
      mat.map = new THREE.CanvasTexture(surface)
      mat.map.colorSpace = THREE.SRGBColorSpace
      mat.map.wrapS = mat.map.wrapT = THREE.RepeatWrapping
      mat.map.flipY = false
    }
    return new THREE.Mesh(mergeVertices(g, .00001), mat)
  }

  const scene = new THREE.Scene()
  makeDesert(scene)
  const [rock, brush, floor] = scene.children
  // glTF starts UVs at the top left. Clamp the outer sand across the horizon.
  const map = floor.material.map
  map.offset.set(0, 0)
  map.repeat.set(1, 1)
  map.flipY = false
  floor.updateMatrix()
  const g = floor.geometry.applyMatrix4(floor.matrix)
  for (let i = 0; i < g.attributes.position.count; ++i)
    g.attributes.uv.setXY(i, (g.attributes.position.getX(i) + 14) / 128, (g.attributes.position.getZ(i) + 14) / 128)
  const desert = new THREE.Group()
  desert.add(painted(rock), painted(brush), new THREE.Mesh(g, new THREE.MeshStandardMaterial({ map })))
  await save('basin', desert)

  // Lift the second band enough to keep the green core clear of the dark rim.
  const marker = new THREE.Group()
  function ring(group, inner, outer, color, height, start = 0, span = 2 * Math.PI) {
    const g = new THREE.RingGeometry(inner, outer, 80, 1, start, span)
    g.rotateX(-Math.PI / 2).translate(0, height, 0)
    group.add(new THREE.Mesh(g, new THREE.MeshBasicMaterial({ color })))
  }
  ring(marker, .928, 1.022, 0x164d33, 0)
  ring(marker, .954, 1, 0x68ff83, .012)
  await save('selected', marker)
  const facing = new THREE.Group()
  ring(facing, 1.048, 1.14, 0x68ff83, 0, -.75 * Math.PI, Math.PI / 2)
  const pointer = new THREE.Shape()
  pointer.moveTo(-.17, -1.17)
  pointer.lineTo(0, -1.42)
  pointer.lineTo(.17, -1.17)
  facing.add(new THREE.Mesh(new THREE.ShapeGeometry(pointer).rotateX(-Math.PI / 2),
    new THREE.MeshBasicMaterial({ color: 0x68ff83, side: THREE.DoubleSide })))
  await save('facing', facing)
  const wave = new THREE.Group()
  ring(wave, .942, 1, 0xffffff, 0)
  await save('wave', wave)

  // Soft camera-facing light and smoke masks, tinted at the point of impact.
  // Systole batches GLBs in filename order. Blend the cloud before adding light.
  for (const name of ['cloud', 'flare']) {
    const canvas = document.createElement('canvas')
    canvas.width = canvas.height = 128
    const ctx = canvas.getContext('2d')
    let seed = 257
    const random = () => ((seed = Math.imul(seed, 1664525) + 1013904223) >>> 0) / 4294967296
    for (let i = 0; i < (name === 'cloud' ? 140 : 1); ++i) {
      const a = random() * Math.PI * 2, r = i ? 43 * random() ** .6 : 0
      const x = 64 + r * Math.cos(a), y = 64 + r * Math.sin(a)
      const gradient = ctx.createRadialGradient(x, y, 0, x, y, i ? 6 + random() * 15 : 63)
      gradient.addColorStop(0, i ? '#ffffff9f' : '#ffffff')
      gradient.addColorStop(.4, i ? '#dddddd66' : '#ffffff4d')
      gradient.addColorStop(1, '#ffffff00')
      ctx.fillStyle = gradient
      ctx.fillRect(0, 0, 128, 128)
    }
    const map = new THREE.CanvasTexture(canvas)
    map.colorSpace = THREE.SRGBColorSpace
    await save(name, new THREE.Mesh(new THREE.PlaneGeometry(),
      new THREE.MeshBasicMaterial({ map, transparent: true })))
  }

  // Preserve rigid assemblies so Blood can animate them independently in world space.
  async function assemblies(kind, team, names) {
    const parts = new Map()
    makeModel(kind, team).root.traverse(mesh => {
      if (mesh.isMesh) parts.set(mesh.name.replace(/\d+$/, ''), mesh)
    })
    for (const [part, asset] of Object.entries(names)) {
      if (!parts.has(part)) throw new Error(`Missing ${kind} part "${part}"`)
      await save(asset, painted(parts.get(part)))
    }
  }
  await assemblies('depot', 0, { depot: 'depot', winch: 'winch' })
  for (const team of [0, 1]) {
    await assemblies('hq', team, { citadel: 'hq' + team, ...(!team && { uplink: 'dish' }) })
    await assemblies('tank', team, { hull: 'tank' + team, turret: 'turret' + team, smoothbore: 'barrel' + team })
    await assemblies('buggy', team, { racer: 'buggy' + team, scout: 'buggyAxle' + team, gunpod: 'pod' + team })
    await assemblies('truck', team, { flatbed: 'truck' + team, hauler: 'truckAxle' + team, ...(!team && { cargo: 'cargo' }) })
  }
}

const out = resolve('native/assets/terrain')
await mkdir(out, { recursive: true })
const result = await build({
  stdin: { contents: 'window.bake = ' + bake.toString(), resolveDir: process.cwd() },
  bundle: true, write: false,
})
const browser = await chromium.launch({ channel: 'chrome', args: ['--mute-audio'] })
try {
  const page = await browser.newPage()
  await page.exposeFunction('store', (name, encoded) =>
    writeFile(resolve(out, name + '.glb'), Buffer.from(encoded, 'base64')))
  await page.addScriptTag({ content: result.outputFiles[0].text })
  await page.evaluate(() => window.bake())
} finally {
  await browser.close()
}
