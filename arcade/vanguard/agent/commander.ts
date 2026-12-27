import { DEPOTS } from '../shared/map.ts'
import { distance, lineOfFire } from '../shared/navigation.ts'
import { impactArc, MULTIPLIER } from '../shared/armor.ts'
import { STATS, TICK_RATE, UNIT_CAP, type Command, type State, type Team, type Unit } from '../shared/types.ts'

const armed = (u: Unit) => u.kind === 'tank' || u.kind === 'buggy'
const ids = (units: Unit[]) => units.map((u) => u.id)
const available = (u: Unit) => u.order === 'idle' || u.order === 'hold'

// All decisions use the same snapshot a human receives. No clock, command, or
// entity IDs from a previous match survive a new "start".
export class Commander {
  private next = 0

  decide(s: State, team: Team): Command[] {
    if (s.winner !== null || s.tick < this.next) return []
    this.next = s.tick + TICK_RATE / 2
    const own = s.units.filter((u) => u.team === team)
    const enemies = s.units.filter((u) => u.team !== team)
    const home = own.find((u) => u.kind === 'hq')
    const base = enemies.find((u) => u.kind === 'hq')
    if (!home || !base) return []

    const orders: Command[] = []
    const army = own.filter(armed)
    const trucks = own.filter((u) => u.kind === 'truck')
    const threats = enemies.filter(
      (u) => armed(u) && (distance(home, u) < 31 || trucks.some((t) => distance(u, t) < 14))
    )
    const player = s.players[team]
    // Four trucks can sustain continuous heavy tank production. Replace lost
    // trucks first unless the base needs an emergency defender.
    if (player.queue.length === 0 && own.length - 1 < UNIT_CAP) {
      const build =
        threats.length && !army.length && player.supplies < STATS.tank.cost
          ? 'buggy'
          : trucks.length < 4 && (!threats.length || !trucks.length)
            ? 'truck'
            : 'tank'
      if (player.supplies >= STATS[build].cost) orders.push({ type: 'build', kind: build })
    }
    const interrupted = trucks.filter((t) => t.order !== 'harvest')
    if (interrupted.length) orders.push({ type: 'harvest', ids: ids(interrupted) })

    // Concentrate fire on vulnerable armor. Prefer a shot already in range to
    // chasing a scout through an enemy line.
    const assignment = new Map<number, number[]>()
    const assign = (u: Unit, target: Unit) => {
      if (u.order === 'attack' && u.target === target.id) return
      if (!assignment.has(target.id)) assignment.set(target.id, [])
      assignment.get(target.id)!.push(u.id)
    }
    const ready: Unit[] = []
    for (const u of army) {
      let best = Infinity,
        target: Unit | undefined
      for (const foe of enemies) {
        const range = distance(foe, u)
        if (range > STATS[u.kind].range + STATS[foe.kind].r || !lineOfFire(foe, u)) continue
        const effective = foe.kind === 'hq' ? foe.hp : foe.hp / MULTIPLIER[impactArc(foe, u)]
        const score =
          effective + range * 2 + (foe.kind === 'hq' && foe.hp > 300 ? 600 : foe.kind === 'truck' ? 160 : 0)
        if (score < best) {
          best = score
          target = foe
        }
      }
      if (target) {
        assign(u, target)
      } else if (threats.length && distance(u, home) < 45) {
        assign(
          u,
          threats.reduce((a, b) => (distance(a, u) < distance(b, u) ? a : b))
        )
      } else if (available(u)) {
        ready.push(u)
      }
    }
    for (const [target, group] of assignment) orders.push({ type: 'attack', ids: group, target })

    const scouts = ready.filter((u) => u.kind === 'buggy')
    const tanks = ready.filter((u) => u.kind === 'tank')
    // Disrupt supply runs with the opening scouts while the first tanks build.
    if (scouts.length && s.tick < 15 * TICK_RATE) {
      const depot = DEPOTS.reduce((a, b) => (distance(base, a) < distance(base, b) ? a : b))
      orders.push({ type: 'advance', ids: ids(scouts), x: depot.x + (base.x > 50 ? -6 : 6), z: depot.z })
    }
    const group = s.tick < 15 * TICK_RATE ? tanks : ready
    const deployed = army.filter((u) => distance(u, home) > 45)
    if (
      group.length &&
      (deployed.length >= 2 ||
        tanks.length >= 5 ||
        army.length > enemies.filter(armed).length + 2 ||
        !trucks.length ||
        s.tick > 70 * TICK_RATE)
    ) {
      orders.push({ type: 'advance', ids: ids(group), x: base.x + (team ? 4 : -4), z: base.z + (team ? -4 : 4) })
    }
    return orders
  }
}
