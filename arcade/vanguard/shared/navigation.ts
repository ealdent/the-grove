import { BASES, DEPOTS, ROCKS, SIZE } from './map.ts'
import { STATS, type Circle, type Point } from './types.ts'

export const distance = (a: Point, b: Point) => Math.hypot(a.x - b.x, a.z - b.z)
export const bearing = (a: Point, b: Point) => Math.atan2(b.x - a.x, b.z - a.z)
export const offset = (a: Point, angle: number, length: number) =>
  ({ x: a.x + Math.sin(angle) * length, z: a.z + Math.cos(angle) * length })

const walls = [...ROCKS, ...DEPOTS, ...BASES.map(base => ({ ...base, r: STATS.hq.r }))]

// Segment vs. expanded circles. Cover stops rounds, and a vehicle must clear
// each obstacle with its entire hull, even on the diagonal between two nodes.
function clear(a: Point, b: Point, radius: number, circles: Circle[]) {
  const dx = b.x - a.x, dz = b.z - a.z
  const length2 = dx * dx + dz * dz
  for (const c of circles) {
    const t = length2 === 0 ? 0 : Math.min(1, Math.max(0, ((c.x - a.x) * dx + (c.z - a.z) * dz) / length2))
    const x = a.x + dx * t - c.x, z = a.z + dz * t - c.z
    if (x * x + z * z < (c.r + radius) ** 2 - 1e-6) return false
  }
  return true
}
export const lineOfFire = (a: Point, b: Point) => clear(a, b, 0, ROCKS)
export const traversable = (a: Point, b: Point, r: number) => clear(a, b, r, walls)

// At a seam, moving out of one outcrop can put the vehicle inside another.
export function constrain(p: Point, r: number) {
  p.x = Math.min(SIZE - r, Math.max(r, p.x))
  p.z = Math.min(SIZE - r, Math.max(r, p.z))
  for (let i = 0; i < 10; i++) {
    let overlap = false
    for (const c of walls) {
      const dx = p.x - c.x, dz = p.z - c.z, min = r + c.r
      if (dx * dx + dz * dz >= min * min) continue
      const scale = (min + 0.001) / (Math.hypot(dx, dz) || 1)
      p.x = c.x + (dx || (dz ? 0 : 1)) * scale
      p.z = c.z + dz * scale
      overlap = true
    }
    if (!overlap) break
  }
  return p
}

interface Node extends Point { links: { to: number; cost: number }[] }
const graphs = new Map<number, Node[]>()

// One visibility graph per chassis radius, shared by all games. The
// circumscribed polygon keeps every chord outside the blocked circle.
function graph(r: number) {
  const cached = graphs.get(r)
  if (cached) return cached
  const nodes: Node[] = []
  const sides = 16
  for (const wall of walls) {
    const radius = (wall.r + r + 0.18) / Math.cos(Math.PI / sides)
    for (let i = 0; i < sides; i++) {
      const point = offset(wall, 2 * i * Math.PI / sides, radius)
      if (!traversable(point, point, r)) continue
      const node: Node = { ...point, links: [] }
      nodes.forEach((other, j) => {
        if (!traversable(node, other, r)) return
        const cost = distance(node, other)
        node.links.push({ to: j, cost })
        other.links.push({ to: nodes.length, cost })
      })
      nodes.push(node)
    }
  }
  graphs.set(r, nodes)
  return nodes
}

// A* uses Euclidean distance as its admissible lower bound. Test dynamic
// endpoints against the graph without mutating its shared edges.
export function route(start: Point, goal: Point, r: number): Point[] {
  if (traversable(start, goal, r)) return [goal]
  const nodes = graph(r)
  const previous = new Int16Array(nodes.length).fill(-1)
  const costs = nodes.map(n => traversable(start, n, r) ? distance(start, n) : Infinity)
  const estimate = nodes.map(n => distance(n, goal))
  const closed = new Uint8Array(nodes.length)
  for (;;) {
    let next = -1, best = Infinity
    for (let i = 0; i < nodes.length; i++) {
      if (!closed[i] && costs[i] + estimate[i] < best) {
        next = i
        best = costs[i] + estimate[i]
      }
    }
    if (next === -1) return []
    if (traversable(nodes[next], goal, r)) {
      const path: Point[] = [goal]
      for (let i = next; i !== -1; i = previous[i]) path.push(nodes[i])
      return path.reverse()
    }
    closed[next] = 1
    for (const { to, cost } of nodes[next].links) {
      if (costs[next] + cost >= costs[to]) continue
      costs[to] = costs[next] + cost
      previous[to] = next
    }
  }
}

// Units spread around obstructions instead of piling up on their rims.
export function formation(goal: Point, count: number, facing?: number | null) {
  const seats: Point[] = []
  const center = constrain({ ...goal }, STATS.tank.r)
  const place = (point: Point) => {
    const p = constrain(point, STATS.tank.r)
    if (seats.every(s => distance(p, s) > 2.35)) seats.push(p)
  }
  // The drag starts at the front rank's center. Backfill obstructed slots
  // with the same ring search as a normal move.
  if (facing != null) {
    for (let row = 0; row * 6 < count; row++) {
      const mid = offset(center, facing, -row * 2.7)
      const width = Math.min(6, count - row * 6)
      for (let col = 0; col < width; col++) {
        place(offset(mid, facing + Math.PI / 2, (col - (width - 1) / 2) * 2.7))
      }
    }
  }
  for (let ring = 0; ring <= 10 && seats.length < count; ring++) {
    const n = Math.max(1, 6 * ring)
    for (let i = 0; i < n && seats.length < count; i++) {
      const angle = (i % 2 ? 1 : -1) * Math.ceil(i / 2) * Math.PI * 2 / n
      place(offset(center, angle, 2.7 * ring))
    }
  }
  return seats
}
