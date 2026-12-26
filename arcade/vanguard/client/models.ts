import {
  BufferGeometry, Color, Euler, Float32BufferAttribute, Group,
  Mesh, MeshStandardMaterial, Quaternion, Vector3,
} from 'three'

export type ModelKind = 'hq' | 'tank' | 'buggy' | 'truck' | 'depot'
export interface Model {
  root: Group
  turret?: Group
  update?: (timeSeconds: number, speed: number, cargo: boolean, recoil: number) => void
}

type Point = [x: number, y: number, z: number]
type Course = [y: number, width: number, depth: number, cut: number, x?: number, z?: number]
type Paint = typeof paint[number]
const paint = [
  { base: 0x1874ee, light: 0x46aeff, dark: 0x1a4186 },
  { base: 0xe63728, light: 0xff7250, dark: 0x8b1f21 },
]
const black = 0x131c24, rubber = 0x252931, track = 0x373d43, steel = 0x515d66
const alloy = 0x889296, pale = 0xfbf5de, sand = 0xd4bd8e, khaki = 0x9d896b
const amber = 0xffae19, ochre = 0xa96515, glass = 0x112c42, glint = 0x53d6f8
const sides = [-1, 1]
const up = new Vector3(0, 1, 0)
const tau = 2 * Math.PI
const shell = new MeshStandardMaterial({ vertexColors: true, roughness: .72, metalness: .13 })
const geometry = new Map<string, BufferGeometry>()

// Bake each rigid assembly into a single vertex-painted mesh shared by every instance.
// Courses describe successive horizontal outlines, in increasing order of height.
class Parts {
  private readonly vertices: number[] = []
  private readonly pigments: number[] = []

  private solid(color: number, rings: Vector3[][]) {
    const tint = new Color(color)
    const face = (a: Vector3, b: Vector3, c: Vector3, shade: number) => {
      for (const v of [a, b, c]) {
        this.vertices.push(v.x, v.y, v.z)
        this.pigments.push(tint.r * shade, tint.g * shade, tint.b * shade)
      }
    }
    const bottom = rings[0], top = rings[rings.length - 1]
    for (let i = 2; i < bottom.length; ++i) {
      face(top[0], top[i - 1], top[i], 1.04)
      face(bottom[0], bottom[i], bottom[i - 1], .66)
    }
    for (let layer = 1; layer < rings.length; ++layer) {
      const a = rings[layer - 1], b = rings[layer]
      for (let i = 0; i < a.length; ++i) {
        const j = (i + 1) % a.length
        const shade = layer === 1 ? .9 : 1
        face(a[i], a[j], b[j], shade)
        face(a[i], b[j], b[i], shade)
      }
    }
  }

  hull(color: number, ...courses: Course[]) {
    this.solid(color, courses.map(([y, w, d, c, x = 0, z = 0]) => {
      const a = w / 2, b = d / 2
      return [
        [-a, c - b], [-a, b - c], [c - a, b], [a - c, b],
        [a, b - c], [a, c - b], [a - c, -b], [c - a, -b],
      ].map(([u, v]) => new Vector3(x + u, y, z + v))
    }))
  }

  block(color: number, [x, y, z]: Point, [w, h, d]: Point, rotation?: Point) {
    const q = rotation && new Euler(...rotation)
    this.solid(color, sides.map(side => [
      [-w, -d], [-w, d], [w, d], [w, -d],
    ].map(([u, v]) => {
      const p = new Vector3(u / 2, h * side / 2, v / 2)
      if (q) p.applyEuler(q)
      return p.add(new Vector3(x, y, z))
    })))
  }

  tube(color: number, a: Point, b: Point, r: number, n = 8, tip = r) {
    const from = new Vector3(...a), to = new Vector3(...b)
    const q = new Quaternion().setFromUnitVectors(up, to.clone().sub(from).normalize())
    this.solid(color, [from, to].map((v, layer) => Array.from({ length: n }, (_, i) => {
      const angle = tau * (i + .5) / n, radius = layer ? tip : r
      return new Vector3(Math.cos(angle) * radius, 0, -Math.sin(angle) * radius)
        .applyQuaternion(q).add(v)
    })))
  }

  dish() {
    // Travel from the back of the reflector to the rim and back into its bowl.
    const q = new Quaternion().setFromUnitVectors(up, new Vector3(0, .65, .76).normalize())
    const center = new Vector3(0, .337, -.1)
    this.solid(pale, [[.196, 0], [.513, .107], [.809, .326], [.809, .388], [.513, .198], [.15, .13]]
      .map(([radius, depth]) => Array.from({ length: 20 }, (_, i) => {
        const angle = tau * i / 20
        return new Vector3(Math.cos(angle) * radius, depth, -Math.sin(angle) * radius)
          .applyQuaternion(q).add(center)
      })))
  }

  // Vehicle identification mark on a horizontal surface, pointing along +Z.
  chevron(color: number, x: number, y: number, z: number, w: number) {
    for (const s of sides) {
      const outline = [[0, .061], [0, .233], [.5, -.076], [.424, -.216]]
      if (s < 0) outline.reverse()
      this.solid(color, [y - .008, y + .004].map(h =>
        outline.map(([u, v]) => new Vector3(x + s * w * u, h, z + w * v))))
    }
  }

  finish() {
    const g = new BufferGeometry()
    g.setAttribute('position', new Float32BufferAttribute(this.vertices, 3))
    g.setAttribute('color', new Float32BufferAttribute(this.pigments, 3))
    g.computeVertexNormals()
    return g
  }
}

function part(parent: Group, name: string, build: (p: Parts) => void, offset: Point = [0, 0, 0]) {
  let g = geometry.get(name)
  if (!g) {
    const p = new Parts()
    build(p)
    g = p.finish()
    geometry.set(name, g)
  }
  const mesh = new Mesh(g, shell)
  mesh.castShadow = mesh.receiveShadow = true
  mesh.position.set(...offset)
  mesh.name = name
  parent.add(mesh)
  return mesh
}

function pivot(parent: Group, x: number, y: number, z: number) {
  const g = new Group()
  g.position.set(x, y, z)
  parent.add(g)
  return g
}

function heavyTank(root: Group, t: Paint): Model {
  part(root, 'hull' + t.base, p => {
    p.hull(track, [.1, 1.12, 1.81, .13], [.44, 1.48, 2.15, .21])
    p.hull(t.dark, [.37, 1.49, 2.11, .16], [.57, 1.68, 2.25, .22])
    p.hull(t.base, [.56, 1.68, 2.26, .21], [.72, 1.42, 1.91, .18, 0, -.095])
    for (const s of sides) {
      // Wide continuous tracks with individual shoes over the end rollers.
      const x = .688 * s
      p.hull(rubber, [.014, .39, 1.81, .045, x], [.225, .39, 2.25, .045, x],
        [.46, .39, 2.15, .045, x])
      for (let i = -2; i <= 2; i++) {
        p.tube(steel, [.87 * s, .213, i * .376], [.898 * s, .213, i * .376], .16, 9)
        p.tube(track, [.898 * s, .213, i * .376], [.915 * s, .213, i * .376], .089)
      }
      for (const f of sides) {
        for (let i = 0; i < 4; i++) {
          const a = i * .67
          p.block(track, [x, .236 - .194 * Math.cos(a), f * (.96 + .174 * Math.sin(a))],
            [.412, .04, .085], [-f * a, 0, 0])
        }
        p.block(black, [s * .55, .567, f * 1.104], [.21, .115, .06])
        p.block(f > 0 ? pale : 0xf53b1f, [s * .55, .573, f * 1.14], [.14, .06, .023])
      }
      // Spaced, overlapping side armor with a white recognition band.
      for (let j = 0; j < 4; ++j) {
        const z = - .767 + j * .512
        p.hull(j === 2 ? pale : t.base, [.255, .245, .47, .038, .838 * s, z],
          [.573, .245, .496, .059, .838 * s, z], [.68, .215, .435, .055, .77 * s, z])
        p.block(j === 2 ? khaki : t.dark, [.964 * s, .426, z], [.014, .053, .215])
      }
      p.block(black, [s * .42, .73, -.765], [.32, .025, .47])
      for (let j = 0; j < 6; ++j) p.block(steel, [s * .42, .752, -.937 + j * .069], [.3, .028, .027])
      p.block(khaki, [s * .407, .724, .661], [.242, .047, .22])
      p.block(sand, [s * .407, .759, .661], [.21, .04, .198])
      p.block(track, [s * .407, .776, .751], [.155, .025, .033])
      p.block(glass, [s * .407, .776, .769], [.126, .019, .009])
      p.block(track, [s * .282, .52, -1.127], [.298, .134, .098])
      p.tube(steel, [s * .282, .541, -1.149], [s * .282, .555, -1.216], .08, 8)
      p.tube(black, [s * .282, .555, -1.211], [s * .282, .557, -1.224], .06, 8)
    }
    p.chevron(pale, 0, .73, .683, .48)
    p.tube(black, [0, .71, -.086], [0, .797, -.086], .514, 14)
  })

  const turret = pivot(root, 0, .778, -.086)
  part(turret, 'turret' + t.base, p => {
    p.hull(t.dark, [0, 1.16, 1.11, .23], [.145, 1.37, 1.22, .225])
    p.hull(t.base, [.141, 1.38, 1.25, .253], [.389, 1.06, .996, .208, 0, -.07])
    p.hull(t.light, [.385, 1.06, .996, .208, 0, -.07], [.402, 1, .948, .193, 0, -.07])
    p.hull(t.base, [.402, .97, .921, .18, 0, -.07], [.418, .952, .912, .175, 0, -.07])
    for (const s of sides) {
      p.block(track, [s * .45, .173, .433], [.25, .24, .32], [0, s * .34, 0])
      p.block(sand, [s * .454, .215, .455], [.277, .245, .32], [.12, s * .34, 0])
      p.block(pale, [s * .451, .363, .457], [.226, .045, .237], [.12, s * .34, 0])
      p.block(track, [s * .355, .191, -.628], [.383, .249, .156])
      p.block(khaki, [s * .355, .24, -.643], [.345, .22, .174])
      p.block(sand, [s * .345, .259, -.654], [.066, .239, .19])
      // Tactical number 07 follows the slope of the turret cheeks.
      const stripe = (z: number, y: number, w: number, h: number) =>
        p.block(pale, [s * (.701 - (y - .141) * .645), y, -s * z], [.011, h, w], [0, 0, s * .573])
      stripe(-.144, .272, .132, .033)
      stripe(-.144, .166, .132, .033)
      stripe(-.195, .219, .031, .11)
      stripe(-.093, .219, .031, .11)
      stripe(.034, .272, .117, .033)
      stripe(.077, .212, .032, .147)
      p.tube(steel, [s * .618, .205, -.293], [s * .675, .252, -.356], .033)
      p.tube(steel, [s * .618, .205, .189], [s * .675, .252, .221], .033)
    }
    p.tube(t.dark, [-.212, .409, -.191], [-.212, .457, -.191], .212, 12)
    p.tube(t.base, [-.212, .45, -.191], [-.212, .507, -.191], .177, 12)
    p.block(steel, [-.212, .516, -.191], [.125, .027, .04])
    p.block(black, [.237, .455, .085], [.243, .118, .138])
    p.block(glint, [.237, .463, .159], [.185, .055, .012])
    p.tube(steel, [.359, .39, -.382], [.396, .867, -.427], .015, 5, .008)
    p.chevron(pale, .002, .426, .252, .313)
    p.block(steel, [0, .22, .583], [.393, .346, .284])
    p.tube(track, [0, .243, .639], [0, .243, .954], .151, 10, .112)
  })
  const gun = part(turret, 'smoothbore' + t.base, p => {
    const collar = (color: number, a: number, b: number, r: number) =>
      p.tube(color, [0, .243, a], [0, .243, b], r, 10)
    collar(steel, .709, 2.067, .071)
    collar(t.base, .885, 1.424, .094)
    collar(pale, 1.29, 1.381, .096)
    collar(track, 1.41, 1.52, .095)
    collar(black, 1.953, 2.216, .11)
    p.block(steel, [0, .243, 2.097], [.249, .194, .274])
    for (const s of sides) p.block(black, [.126 * s, .243, 2.072], [.008, .094, .128])
    collar(black, 2.23, 2.244, .072)
  })
  return { root, turret, update(_time, _speed, _cargo, recoil) { gun.position.z = -.212 * recoil } }
}

function runningGear(root: Group, t: Paint, truck: boolean) {
  const radius = truck ? .254 : .239, span = truck ? .527 : .511
  const wheels = (truck ? [-.775, -.212, .708] : [-.523, .537]).map(z =>
    part(root, (truck ? 'hauler' : 'scout') + t.base, p => {
      p.tube(track, [-span, 0, 0], [span, 0, 0], .055)
      for (const s of sides) {
        const x = s * span
        p.tube(rubber, [x - .129, 0, 0], [x + .129, 0, 0], radius * .955, 12)
        for (let j = 0; j < 12; ++j) {
          const a = tau * j / 12, r = radius * .92
          p.block(track, [x, r * Math.cos(a), r * Math.sin(a)], [.274, .037, .062], [a, 0, 0])
        }
        p.tube(steel, [x + .121 * s, 0, 0], [x + .138 * s, 0, 0], radius * .65, 10)
        p.tube(t.dark, [x + .138 * s, 0, 0], [x + .147 * s, 0, 0], radius * .52, 10)
        p.tube(truck ? sand : t.light, [x + .147 * s, 0, 0], [x + .163 * s, 0, 0], radius * .3, 6)
        p.block(alloy, [x + .155 * s, .095, 0], [.018, .04, .028])
      }
    }, [0, radius, z]))
  let last = 0
  return (time: number, speed: number) => {
    const roll = speed * Math.min(.1, Math.max(0, time - last)) / radius
    for (const mesh of wheels) mesh.rotation.x += roll
    last = time
  }
}

function reconBuggy(root: Group, t: Paint): Model {
  const drive = runningGear(root, t, false)
  part(root, 'racer' + t.base, p => {
    p.hull(track, [.194, .59, 1.39, .123], [.389, .828, 1.491, .163])
    p.hull(t.base, [.385, .828, 1.499, .163], [.542, .738, 1.38, .112])
    p.hull(glass, [.541, .699, .831, .086, 0, -.035], [.846, .607, .523, .067, 0, -.101])
    p.hull(t.base, [.844, .711, .61, .049, 0, -.098], [.896, .624, .55, .049, 0, -.098])
    p.block(track, [0, .362, .765], [.851, .099, .112])
    p.block(black, [0, .48, .719], [.352, .087, .032])
    for (let i = -2; i <= 2; ++i) p.block(steel, [i * .061, .485, .742], [.019, .072, .019])
    p.block(glint, [0, .787, .209], [.475, .03, .021], [-.64, 0, 0])
    for (const s of sides) {
      p.tube(steel, [s * .334, .518, .353], [s * .298, .876, .16], .037, 6)
      p.tube(steel, [s * .334, .518, -.626], [s * .298, .876, -.374], .036, 6)
      p.tube(steel, [s * .361, .518, -.216], [s * .308, .877, -.216], .028, 6)
      p.tube(t.light, [s * .397, .421, .309], [s * .418, .563, -.355], .028, 6)
      p.block(track, [s * .432, .29, 0], [.105, .074, .489])
      p.block(black, [s * .253, .469, .709], [.124, .089, .073])
      p.block(pale, [s * .253, .475, .745], [.093, .056, .026])
      p.block(0xf54e17, [s * .258, .447, -.718], [.13, .073, .044])
      for (const f of sides) {
        p.block(t.base, [s * .494, .523, f * .531], [.29, .054, .435])
        p.block(t.dark, [s * .496, .495, f * .743], [.292, .061, .147], [f * .42, 0, 0])
        p.block(pale, [s * .492, .556, f * .521], [.287, .014, .094])
      }
    }
    p.chevron(pale, 0, .548, .538, .423)
    p.tube(rubber, [0, .671, -.68], [0, .671, -.811], .216, 12)
    p.tube(steel, [0, .671, -.805], [0, .671, -.825], .118)
    p.tube(track, [.281, .563, -.631], [.332, 1.169, -.788], .013, 5, .006)
    p.block(amber, [.329, 1.155, -.786], [.035, .071, .033])
    p.tube(track, [0, .891, -.097], [0, .956, -.097], .183, 10)
  })
  const turret = pivot(root, 0, .948, -.097)
  const gun = part(turret, 'gunpod' + t.base, p => {
    p.block(track, [0, .091, .033], [.323, .199, .439])
    p.block(t.base, [0, .152, .029], [.351, .123, .419])
    p.block(steel, [.223, .066, -.061], [.114, .188, .229])
    p.block(glint, [.226, .103, .059], [.093, .055, .014])
    p.block(sand, [-.227, .062, -.054], [.126, .169, .261])
    p.block(khaki, [-.227, .062, -.054], [.145, .189, .059])
    for (let j = 0; j < 3; ++j) p.block(track, [0, .217, -.074 + j * .078], [.241, .018, .03])
    for (const s of sides) {
      p.tube(black, [.083 * s, .109, .211], [.083 * s, .109, .986], .035)
      p.tube(steel, [.083 * s, .109, .24], [.083 * s, .109, .58], .053)
      p.tube(track, [.083 * s, .109, .884], [.083 * s, .109, 1.011], .046)
    }
  })
  return { root, turret, update(time, speed, _cargo, recoil) {
    drive(time, speed)
    gun.position.z = -.084 * recoil
  } }
}

function crate(p: Parts, x: number, y: number, z: number, w: number, h: number, d: number) {
  p.block(ochre, [x, y + h * .48, z], [w * .97, .94 * h, d * .97])
  p.block(amber, [x, y + h * .89, z], [w, h * .19, d])
  p.block(amber, [x, y + h * .09, z], [w, h * .16, d])
  for (const s of sides) {
    p.block(track, [x + s * w * .314, y + h * .51, z], [w * .074, h, d * 1.016])
    p.block(sand, [x + s * w * .491, y + h * .463, z], [w * .031, h * .231, d * .51])
  }
  p.block(pale, [x, y + h, z], [w * .236, .018, d * .288], [0, .785, 0])
}

function supplyTruck(root: Group, t: Paint): Model {
  const drive = runningGear(root, t, true)
  part(root, 'flatbed' + t.base, p => {
    p.block(track, [0, .324, -.02], [.801, .216, 2.004])
    p.block(steel, [0, .536, -.369], [1.256, .094, 1.36])
    p.block(khaki, [0, .593, -.386], [1.138, .048, 1.251])
    for (let i = 0; i < 10; i++) p.block(steel, [0, .618, -.935 + .119 * i], [1.126, .01, .024])
    p.hull(t.dark, [.477, 1.151, .724, .078, 0, .689], [.712, 1.252, .838, .087, 0, .68])
    p.hull(t.base, [.71, 1.247, .832, .087, 0, .68], [.849, 1.223, .803, .09, 0, .679])
    p.hull(glass, [.845, 1.179, .77, .075, 0, .684], [1.119, 1.088, .639, .096, 0, .637])
    p.hull(t.base, [1.11, 1.219, .763, .088, 0, .669], [1.203, 1.13, .681, .082, 0, .654])
    p.block(track, [0, .439, 1.069], [1.235, .149, .141])
    p.block(black, [0, .689, 1.09], [.756, .25, .062])
    for (let j = 0; j < 3; j++) p.block(steel, [0, .616 + j * .074, 1.128], [.666, .031, .024])
    p.block(steel, [0, .987, 1.013], [.037, .312, .044], [-.386, 0, 0])
    p.chevron(pale, 0, 1.212, .724, .702)
    for (const s of sides) {
      p.block(t.base, [s * .59, .697, -.373], [.107, .251, 1.347])
      p.block(t.light, [s * .59, .833, -.373], [.105, .035, 1.356])
      p.block(pale, [s * .589, .713, -.663], [.119, .285, .158])
      p.block(t.base, [s * .554, .98, .419], [.091, .313, .201])
      p.block(steel, [s * .615, .982, .829], [.232, .038, .036])
      p.block(track, [s * .714, .976, .834], [.075, .177, .071])
      p.block(pale, [s * .486, .665, 1.084], [.177, .116, .054])
      p.tube(steel, [s * .508, .628, .205], [s * .508, 1.295, .205], .05)
      p.tube(black, [s * .508, 1.29, .205], [s * .508, 1.33, .205], .05)
      p.block(amber, [s * .408, 1.236, .835], [.134, .072, .092])
      p.block(0xdd401b, [s * .483, .413, -1.027], [.165, .078, .047])
    }
    p.block(t.dark, [0, .689, -1.027], [1.19, .225, .076])
    p.block(steel, [0, .655, -1.076], [.953, .074, .028])
    for (const s of sides) {
      p.block(alloy, [.401 * s, .705, -1.093], [.075, .18, .026])
      p.block(pale, [.321 * s, .439, -1.052], [.074, .046, .02])
    }
    p.block(track, [0, .437, -1.057], [.422, .134, .041])
    for (let i = -1; i <= 1; ++i) p.block(amber, [i * .127, .437, -1.083], [.061, .119, .019], [0, 0, .41])
  })
  const load = part(root, 'cargo', p => {
    for (const s of sides) crate(p, 0, .613, -.383 + .284 * s, 1.005, .575, .521)
  })
  load.visible = false
  return { root, update(time, speed, cargo) {
    drive(time, speed)
    load.visible = cargo
  } }
}

// Fixed base details share one mesh, with only the radar array turning.
function commandCenter(root: Group, t: Paint): Model {
  part(root, 'citadel' + t.base, p => {
    p.hull(khaki, [.008, 6.56, 5.68, 1.27], [.19, 6.416, 5.557, 1.27])
    p.hull(track, [.19, 5.816, 4.89, .823], [.46, 5.616, 4.69, .822])
    p.hull(sand, [.46, 5.39, 4.573, .743], [1.64, 5.213, 4.365, .698])
    p.hull(t.dark, [1.636, 5.41, 4.54, .747], [1.854, 5.393, 4.541, .744])
    p.hull(t.base, [1.85, 5.417, 4.542, .743], [2.04, 5.211, 4.363, .699])
    // Reinforced arched garage, sliding shutters and vehicle ramp.
    p.block(black, [0, 1.02, 2.267], [2.697, 1.655, .221])
    p.block(track, [0, .981, 2.389], [2.427, 1.51, .056])
    for (let n = 0; n < 7; ++n) p.block(steel, [0, .364 + n * .191, 2.426], [2.34, .14, .037])
    p.block(black, [0, .931, 2.449], [.064, 1.352, .026])
    p.block(t.dark, [0, 1.87, 2.363], [3.242, .328, .526])
    p.block(t.base, [0, 2.024, 2.354], [3.236, .198, .567])
    p.block(amber, [0, 1.79, 2.637], [.933, .072, .031])
    p.block(steel, [0, .123, 2.862], [2.657, .123, .91], [.19, 0, 0])
    for (let i = 0; i < 8; ++i) {
      p.block(track, [0, .243 - i * .018, 2.589 + i * .093], [2.384, .026, .045], [.19, 0, 0])
    }
    p.block(black, [0, 1.031, -2.262], [2.783, .943, .177])
    for (let j = -5; j <= 5; ++j) {
      p.block(steel, [.235 * j, 1.049, -2.38], [.11, .803, .185], [.09, 0, 0])
    }

    for (const s of sides) {
      p.block(pale, [1.351 * s, .981, 2.403], [.232, 1.553, .256])
      p.block(black, [1.351 * s, .436, 2.536], [.232, .42, .02])
      p.block(amber, [1.351 * s, .453, 2.562], [.176, .128, .012], [0, 0, s * .41])
      p.block(glint, [1.351 * s, 1.419, 2.536], [.106, .248, .03])
      // Modular side generators sunk into battered outer buttresses.
      p.block(steel, [2.678 * s, 1.077, 0], [.662, 1.311, 1.948])
      for (let j = -2; j <= 2; ++j) {
        p.block(track, [2.82 * s, .983, j * .356], [.52, 1.014, .276])
        p.block(alloy, [3.079 * s, .985, j * .356], [.161, .766, .138], [0, 0, s * .184])
      }
      p.block(khaki, [2.847 * s, 1.633, 0], [.677, .246, 2.018])
      p.block(sand, [2.847 * s, 1.802, 0], [.623, .109, 1.953])
      for (const f of sides) {
        p.hull(track, [.19, 1.344, 1.427, .273, s * 2.285, f * 1.652],
          [.429, 1.311, 1.39, .272, s * 2.285, f * 1.652])
        p.hull(t.base, [.414, 1.31, 1.391, .275, s * 2.285, f * 1.652],
          [1.332, 1.219, 1.356, .224, s * 2.223, f * 1.612])
        p.hull(pale, [1.321, 1.225, 1.364, .223, s * 2.223, f * 1.612],
          [1.492, 1.211, 1.352, .221, s * 2.21, f * 1.598])
        p.hull(t.base, [1.477, 1.224, 1.361, .222, s * 2.21, f * 1.603],
          [2.127, 1.108, 1.249, .202, s * 2.103, f * 1.495])
        p.block(t.dark, [2.123 * s, 2.136, 1.507 * f], [.626, .039, .926])
        for (let j = -2; j <= 2; ++j) {
          p.block(steel, [2.123 * s, 2.175, 1.507 * f + j * .171], [.554, .047, .082])
        }
        p.block(t.dark, [s * 2.263, .882, f * 2.336], [.524, .316, .091])
        p.block(pale, [s * 2.263, .914, f * 2.39], [.341, .109, .035])
      }
      p.block(sand, [s * 1.363, 2.137, -1.445], [.833, .25, .987])
      p.tube(black, [s * 1.363, 2.263, -1.445], [s * 1.363, 2.286, -1.445], .336, 12)
      for (let n = 0; n < 3; n++) {
        p.block(steel, [s * 1.363, 2.298, -1.445], [.609, .03, .068], [0, n * 1.047, 0])
      }
      p.tube(alloy, [s * 1.363, 2.311, -1.445], [s * 1.363, 2.339, -1.445], .091)
    }
    // Wrapped dark observation windows below the projecting armored roof.
    p.hull(khaki, [2.03, 3.65, 2.342, .386, 0, -.173], [2.481, 3.31, 2.207, .37, 0, -.242])
    p.hull(glass, [2.446, 3.304, 2.208, .369, 0, -.242], [2.967, 3.682, 2.472, .408, 0, -.242])
    for (const s of sides) {
      p.block(glint, [s * 1.798, 2.871, -.243], [.037, .061, 1.576], [0, 0, -s * .36])
      for (const f of sides) {
        for (let k = 0; k < 2; ++k) {
          p.block(steel, [s * (.456 + .806 * k), 2.721, -.242 + f * 1.183],
            [.085, .584, .077], [f * .247, 0, 0])
        }
      }
    }
    p.hull(track, [2.95, 3.923, 2.715, .486, 0, -.242], [3.058, 3.91, 2.708, .479, 0, -.242])
    p.hull(t.base, [3.053, 3.94, 2.71, .484, 0, -.242], [3.294, 3.512, 2.357, .439, 0, -.242])
    p.hull(t.dark, [3.293, 3.19, 2.089, .422, 0, -.242], [3.309, 3.152, 2.045, .403, 0, -.242])
    p.hull(t.base, [3.31, 3.084, 1.988, .382, 0, -.242], [3.335, 3.024, 1.922, .367, 0, -.242])
    p.chevron(pale, .665, 3.342, .031, 1.276)
    p.chevron(pale, .665, 3.342, -.362, 1.276)
    p.chevron(pale, 0, 2.051, 1.431, 1.88)
    p.tube(steel, [-.734, 3.32, -.329], [-.734, 3.538, -.329], .441, 12, .337)
    p.tube(track, [-.734, 3.516, -.329], [-.734, 3.763, -.329], .187)
    // Radio stack behind the tower, with a safety band and obstruction light.
    p.tube(steel, [1.891, 2.045, -1.77], [1.891, 3.545, -1.77], .099, 7, .056)
    p.tube(pale, [1.891, 3.545, -1.77], [1.891, 4.265, -1.77], .056, 7, .041)
    p.tube(0xe44322, [1.891, 4.263, -1.77], [1.891, 4.603, -1.77], .046, 7, .041)
    p.tube(amber, [1.891, 4.597, -1.77], [1.891, 4.697, -1.77], .066)
    for (let i = 0; i < 3; ++i) p.block(alloy, [1.891, 3.481 + i * .271, -1.77],
      [.721 - i * .086, .048, .069])
  })

  const array = pivot(root, -.734, 3.73, -.329)
  part(array, 'uplink', p => {
    p.tube(steel, [0, -.045, 0], [0, .352, 0], .141, 8, .088)
    p.dish()
    p.tube(sand, [0, .417, -.008], [0, .474, .064], .167, 14, .125)
    p.tube(steel, [0, .469, .058], [0, 1.026, .727], .031, 7)
    for (const s of sides) p.tube(alloy, [.598 * s, .478, .06], [0, 1.026, .727], .018, 6)
    p.tube(amber, [0, .962, .652], [0, 1.071, .779], .1, 8)
  })
  return { root, update(time) { array.rotation.y = time * .52 } }
}

function depot(root: Group): Model {
  part(root, 'depot', p => {
    p.hull(khaki, [.013, 5.633, 4.703, 1.006], [.17, 5.512, 4.591, .928])
    p.hull(steel, [.169, 5.343, 4.424, .896], [.238, 5.309, 4.396, .884])
    p.block(track, [0, .242, 1.126], [3.55, .041, 1.845])
    p.chevron(amber, 0, .27, 1.333, 1.362)
    p.chevron(amber, 0, .27, .846, 1.362)
    for (const s of sides) {
      p.block(amber, [1.347 * s, .27, 1.123], [.095, .025, 1.624])
      for (let j = 0; j < 6; j++) {
        p.block(amber, [s * 1.576, .272, .518 + j * .247], [.237, .026, .103], [0, s * .49, 0])
      }
      for (const f of sides) {
        p.hull(track, [.238, .646, .627, .08, 2.158 * s, f * 1.413],
          [.625, .529, .532, .064, 2.158 * s, f * 1.413])
        p.block(amber, [2.158 * s, .682, f * 1.413], [.485, .121, .491])
        p.block(steel, [2.158 * s, .775, f * 1.413], [.352, .086, .347])
      }
      // Splayed A-frame at each end of the overhead travelling crane.
      for (const f of sides) {
        p.tube(ochre, [2.158 * s, .756, f * 1.408], [2.158 * s, 2.514, f * .285], .16, 4)
        p.tube(amber, [2.1 * s, .74, f * 1.392], [2.1 * s, 2.513, f * .277], .113, 4)
      }
      p.block(track, [s * 2.153, 1.441, 0], [.218, .115, 1.956])
      p.block(steel, [s * 2.161, 2.383, 0], [.596, .294, .913])
      p.block(amber, [s * 2.161, 2.819, 0], [.659, .579, .987])
      p.block(black, [s * 2.161, 3.116, 0], [.374, .021, .736])
      for (let i = -2; i <= 2; i++) p.block(alloy, [2.161 * s, 3.147, i * .141], [.316, .03, .064])
      p.block(pale, [2.161 * s, 2.848, .501], [.393, .183, .047])
      p.block(track, [0, 2.582, s * .324], [4.116, .149, .176])
      p.block(amber, [0, 2.954, s * .324], [4.116, .144, .186])
      for (let j = 0; j < 12; j++) p.block(ochre,
        [-1.766 + .319 * j, 2.756, .324 * s], [.113, .469, .098], [0, 0, j % 2 ? .739 : -.739])
    }
    for (let i = -1; i <= 1; ++i) {
      for (let j = 0; j <= (i === -1 ? 1 : 0); ++j) {
        crate(p, 1.107 * i, .241 + .758 * j, -1.244, 1.032, .747, 1.217)
      }
    }
    crate(p, 1.064, .244, -.149, 1.037, .689, .814)
    crate(p, -.96, .248, -.189, 1.197, .581, .756)
  })
  const hook = part(root, 'winch', p => {
    p.block(track, [0, 2.841, 0], [.834, .561, .936])
    p.block(amber, [0, 3.126, 0], [.791, .119, .89])
    p.block(pale, [0, 3.192, 0], [.361, .018, .361], [0, .785, 0])
    for (const s of sides) {
      p.block(amber, [0, 2.857, .478 * s], [.347, .347, .039], [0, 0, .785])
      p.tube(black, [.16 * s, 2.565, 0], [.16 * s, 1.942, 0], .017, 5)
    }
    p.block(ochre, [0, 1.863, 0], [.558, .231, .308])
    p.block(amber, [0, 1.887, 0], [.56, .113, .327])
    p.tube(track, [0, 1.74, 0], [0, 1.571, 0], .041)
    p.block(steel, [-.079, 1.565, 0], [.201, .071, .083])
  })
  return { root, update(time) { hook.position.x = .994 * Math.sin(.61 * time) } }
}

export function makeModel(kind: ModelKind, team: 0 | 1): Model {
  const root = new Group()
  root.name = kind
  const t = paint[team]
  switch (kind) {
    case 'tank': return heavyTank(root, t)
    case 'buggy': return reconBuggy(root, t)
    case 'truck': return supplyTruck(root, t)
    case 'hq': return commandCenter(root, t)
    case 'depot': return depot(root)
  }
}
