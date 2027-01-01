import { impactArc, MULTIPLIER } from './armor.ts'
import { Bot } from './bot.ts'
import { BASES, DEPOTS } from './map.ts'
import { bearing, constrain, distance, formation, lineOfFire, offset, route, traversable } from './navigation.ts'
import {
  QUEUE_CAP, STATS, TICK_RATE, UNIT_CAP, validFacing,
  type Command, type Difficulty, type Kind, type Player, type Point, type State, type Team,
  type Unit, type Vehicle
} from './types.ts'

const dt = 1 / TICK_RATE
const initial = (): Player => ({ supplies: 600, queue: [], kills: 0, delivered: 0 })
const facing = (team: Team) => team === 0 ? Math.PI * 0.75 : -Math.PI * 0.25
const angleDiff = (a: number, b: number) => Math.atan2(Math.sin(b - a), Math.cos(b - a))
const turn = (from: number, to: number, rate: number) =>
  from + Math.min(rate * dt, Math.max(-rate * dt, angleDiff(from, to)))

// Paths and clocks stay on the authority. Never send the graph to clients.
interface Engine {
  path: Point[]
  reload: number
  loading: number
  facing?: number | null
}

export class Game {
  readonly state: State = {
    tick: 0, units: [], players: [initial(), initial()], projectiles: [], events: [], winner: null
  }
  private engines = new Map<number, Engine>()
  private id = 0
  private bot?: Bot

  constructor(ai?: Difficulty) {
    if (ai) this.bot = new Bot(ai)
    for (const team of [0, 1] as const) {
      const sign = team === 0 ? 1 : -1
      const base = BASES[team]
      this.add(team, 'hq', base)
      for (const [kind, x, z] of [
        ['tank', 5, -7], ['tank', 8, -4], ['buggy', 6, -10.5], ['buggy', 11.5, -5],
        ['truck', -2, -6]
      ] as const) {
        this.add(team, kind, { x: base.x + sign * x, z: base.z + sign * z })
      }
    }
  }

  private add(team: Team, kind: Kind, p: Point) {
    const heading = facing(team)
    const unit: Unit = {
      id: ++this.id, team, kind, x: p.x, z: p.z, hp: STATS[kind].hp, heading, turret: heading,
      moving: false, cargo: false, order: kind === 'truck' ? 'harvest' : 'idle',
      goal: null, target: null
    }
    this.state.units.push(unit)
    this.engines.set(unit.id, { path: [], reload: 0, loading: 0 })
    return unit
  }

  command(team: Team, command: Command): string | null {
    const { units, players, winner } = this.state
    if (winner !== null) return 'Match over.'
    const player = players[team]
    if (command.type === 'build') {
      const spec = STATS[command.kind]
      if (player.supplies < spec.cost) return 'Insufficient supplies.'
      if (player.queue.length >= QUEUE_CAP) return 'Production queue full.'
      const count = units.filter(u => u.team === team && u.kind !== 'hq').length
      if (count + player.queue.length >= UNIT_CAP) return 'Unit limit reached.'
      player.supplies -= spec.cost
      player.queue.push({ kind: command.kind, remaining: spec.build })
      return null
    }
    if (command.type === 'cancel') {
      if (!player.queue[command.index]) return 'Production order already finished.'
      player.supplies += STATS[player.queue.splice(command.index, 1)[0].kind].cost
      return null
    }

    if ((command.type === 'move' || command.type === 'advance') && !validFacing(command.facing)) return 'Invalid facing.'
    const selected = units.filter(u => u.team === team && u.kind !== 'hq' && command.ids.includes(u.id))
    if (!selected.length) return 'Select vehicles first.'
    if (command.type === 'attack' && !units.some(u => u.team !== team && u.id === command.target)) {
      return 'Target unavailable.'
    }
    const seats = command.type === 'move' || command.type === 'advance'
      ? formation({ x: command.x, z: command.z }, selected.length, command.facing) : []
    // Match from the front of the column to minimize crossing paths.
    if (seats.length) selected.sort((a, b) => distance(a, seats[0]) - distance(b, seats[0]))
    for (const u of selected) {
      if (command.type === 'attack' && u.kind === 'truck') continue
      if (command.type === 'harvest' && u.kind !== 'truck') continue
      const engine = this.engines.get(u.id)!
      engine.path = []
      engine.loading = 0
      engine.facing = command.type === 'move' || command.type === 'advance' ? command.facing : null
      u.goal = null
      u.target = null
      u.order = command.type === 'stop' ? 'hold' : command.type
      if (command.type === 'attack') u.target = command.target
      else if (seats.length) {
        const closest = seats.reduce((a, b) => distance(u, a) < distance(u, b) ? a : b)
        u.goal = seats.splice(seats.indexOf(closest), 1)[0]
      }
    }
    return null
  }

  private production(team: Team) {
    const queue = this.state.players[team].queue
    const item = queue[0]
    if (!item) return
    item.remaining = Math.max(0, item.remaining - dt)
    if (item.remaining > 1e-6) return
    const deploy = this.spawnPoint(team, item.kind)
    if (!deploy) return
    queue.shift()
    const { id, x, z } = this.add(team, item.kind, deploy)
    this.state.events.push({ type: 'spawn', team, id, x, z, kind: item.kind })
  }

  private spawnPoint(team: Team, kind: Vehicle) {
    const r = STATS[kind].r
    for (let ring = 5.8; ring <= 14; ring += 2.5) {
      for (let n = 0; n < 12; n++) {
        const angle = facing(team) + (n % 2 ? 1 : -1) * Math.ceil(n / 2) * Math.PI / 6
        const p = offset(BASES[team], angle, ring)
        if (traversable(p, p, r) && this.state.units.every(u => distance(u, p) > STATS[u.kind].r + r + 0.15)) return p
      }
    }
    return null
  }

  step(): State {
    const state = this.state
    if (state.winner !== null) return state
    state.events = []
    state.tick++
    this.bot?.step(this)
    this.production(0)
    this.production(1)
    for (const u of state.units) {
      if (u.kind === 'hq') continue
      const engine = this.engines.get(u.id)!
      u.moving = false
      if (u.order === 'harvest') this.harvest(u, engine)
      else this.maneuver(u, engine)
    }
    this.separate()
    this.resolveShots()
    return state
  }

  private harvest(u: Unit, engine: Engine) {
    if (engine.loading > 0) {
      engine.loading--
      return
    }
    const nearest = DEPOTS.reduce((a, b) => distance(u, a) <= distance(u, b) ? a : b)
    const dock = u.cargo ? { ...BASES[u.team], r: STATS.hq.r } : nearest
    const radius = dock.r + STATS.truck.r
    if (distance(u, dock) <= radius + 1.1) {
      if (u.cargo) {
        const player = this.state.players[u.team]
        player.supplies += 100
        player.delivered += 100
        this.state.events.push({ type: 'deposit', team: u.team, id: u.id, x: u.x, z: u.z })
      }
      u.cargo = !u.cargo
      engine.loading = TICK_RATE / 2
      engine.path = []
      u.goal = null
    } else {
      // Pick the approach once per leg so passing another truck doesn't change lanes.
      if (!u.goal) u.goal = offset(dock, bearing(dock, u), radius + 0.3)
      this.drive(u, engine, u.goal)
    }
  }

  private maneuver(u: Unit, engine: Engine) {
    const spec = STATS[u.kind]
    const visible = (enemy: Unit) =>
      distance(u, enemy) <= spec.range + STATS[enemy.kind].r && lineOfFire(u, enemy)
    let target = this.state.units.find(other => other.id === u.target)
    if (u.order === 'attack' && !target) {
      u.order = 'idle'
      u.goal = null
    }
    if (u.order !== 'attack' && u.kind !== 'truck' && (!target || !visible(target))) {
      target = undefined
      let best = Infinity
      for (const enemy of this.state.units) {
        if (u.team === enemy.team || !visible(enemy)) continue
        const score = distance(u, enemy) + (enemy.kind === 'hq' || enemy.kind === 'truck' ? 20 : 0)
        if (score < best) {
          best = score
          target = enemy
        }
      }
    }
    u.target = target?.id ?? null
    const inRange = target && visible(target)
    if (u.order === 'attack' && target) {
      u.goal = offset(target, bearing(target, u), STATS[target.kind].r + spec.r + 0.3)
      if (!inRange) this.drive(u, engine, u.goal)
    } else if (u.goal && (u.order === 'move' || !inRange)) {
      if (distance(u, u.goal) <= 0.24) {
        u.order = 'idle'
        u.goal = null
        engine.path = []
      } else this.drive(u, engine, u.goal)
    }

    if (u.order === 'idle' && engine.facing != null) {
      u.heading = turn(u.heading, engine.facing, u.kind === 'tank' ? 2.6 : 4.8)
      if (Math.abs(angleDiff(u.heading, engine.facing)) < 1e-6) engine.facing = null
    }
    if (u.kind !== 'tank' && u.kind !== 'buggy') return
    if (engine.reload > 0) engine.reload--
    const aim = target ? bearing(u, target) : u.heading
    u.turret = turn(u.turret, aim, u.kind === 'tank' ? 3.1 : 7.5)
    if (!target || !inRange || engine.reload || Math.abs(angleDiff(u.turret, aim)) > 0.075) return
    engine.reload = Math.round(spec.reload * TICK_RATE)
    const muzzle = offset(u, aim, spec.r)
    this.state.projectiles.push({
      ...muzzle, id: ++this.id, kind: u.kind, team: u.team, target: target.id
    })
    this.state.events.push({
      ...muzzle, type: 'fire', id: u.id, team: u.team, heading: aim, kind: u.kind
    })
  }

  private drive(u: Unit, engine: Engine, goal: Point) {
    const { r, speed } = STATS[u.kind]
    const dest = constrain({ ...goal }, r)
    let path = engine.path
    const last = path.at(-1)
    if (!last || distance(last, dest) > 1 || !traversable(u, path[0], r)) {
      path = engine.path = route(u, dest, r)
    }
    while (path.length > 1 && traversable(u, path[1], r)) path.shift()
    const waypoint = path[0]
    if (!waypoint) return
    const angle = bearing(u, waypoint)
    u.heading = turn(u.heading, angle, u.kind === 'tank' ? 2.6 : 4.8)
    if (Math.abs(angleDiff(u.heading, angle)) > 0.24) return
    const remaining = distance(u, waypoint)
    const travel = Math.min(remaining, speed * dt)
    const p = offset(u, angle, travel)
    u.x = p.x
    u.z = p.z
    u.moving = travel > 0.01
    if (remaining <= travel) path.shift()
  }

  private separate() {
    const units = this.state.units
    for (let pass = 0; pass < 2; pass++) {
      for (let i = 0; i < units.length; i++) {
        const a = units[i]
        if (a.kind === 'hq') continue
        for (let j = i + 1; j < units.length; j++) {
          const b = units[j]
          if (b.kind === 'hq') continue
          const dx = b.x - a.x, dz = b.z - a.z
          const min = STATS[a.kind].r + STATS[b.kind].r + 0.08
          if (dx * dx + dz * dz >= min * min) continue
          const length = Math.hypot(dx, dz)
          const x = length ? dx / length : 1, z = length ? dz / length : 0
          const push = (min - length) / 2
          // Yield to the right when meeting nose to nose, including on supply routes.
          const slip = a.moving && b.moving && Math.cos(a.heading - b.heading) < -0.7 ? 0.12 : 0
          a.x -= x * push - z * slip
          a.z -= z * push + x * slip
          b.x += x * push - z * slip
          b.z += z * push + x * slip
        }
      }
      for (const u of units) if (u.kind !== 'hq') constrain(u, STATS[u.kind].r)
    }
  }

  private resolveShots() {
    const state = this.state
    state.projectiles = state.projectiles.filter(shot => {
      if (state.winner !== null) return false
      const target = state.units.find(u => u.id === shot.target)
      if (!target || target.hp <= 0 || !lineOfFire(shot, target)) return false
      const travel = (shot.kind === 'tank' ? 44 : 68) * dt
      const d = distance(shot, target) - STATS[target.kind].r
      if (d > travel) {
        Object.assign(shot, offset(shot, bearing(shot, target), travel))
        return true
      }

      // Armor belongs to the hull at impact, not the sight line when fired.
      const arc = target.kind === 'hq' ? 'base' : impactArc(target, shot)
      const damage = STATS[shot.kind].damage * (arc === 'base' ? 1 : MULTIPLIER[arc])
      const point = offset(target, bearing(target, shot), STATS[target.kind].r)
      const { id, team, kind, x, z } = target
      target.hp = Math.max(0, target.hp - damage)
      state.events.push({ ...point, type: 'hit', id, team, arc, damage })
      if (target.hp === 0) {
        state.events.push({ type: 'destroy', id, team, kind, x, z })
        this.engines.delete(id)
        if (kind === 'hq') state.winner = shot.team
        else state.players[shot.team].kills++
      }
      return false
    })
    state.units = state.units.filter(u => u.hp > 0)
  }
}
