import { distance } from '../shared/navigation.ts'
import { STATS, TICK_RATE, type Arc, type Kind, type Point, type State, type Team } from '../shared/types.ts'

type Alert = Point & { id: number; kind: Kind } & (
  | { event: 'contact'; near: number; hp: number }
  | { event: 'attack'; arc: Arc | 'base'; hp: number }
  | { event: 'low'; hp: number }
  | { event: 'lost' | 'kill' | 'ready' | 'deposit' }
)

const location = ({ id, kind, x, z }: Point & { id: number; kind: Kind }) =>
  ({ id, kind, x: Math.round(x), z: Math.round(z) })

// One instance per match. Consume the public tick immediately, retaining only
// small per-unit latches (the simulation can reuse its State and Unit objects).
export class Feedback {
  private contacts = new Map<number, number>()
  private attacks = new Map<number, number>()
  private critical = new Set<number>()
  private last = -1

  step(s: State, team: Team) {
    const { tick, units, events } = s
    if (tick <= this.last) return
    this.last = tick
    const alerts: Alert[] = []
    const own = units.filter(u => u.team === team)
    for (const [id, seen] of this.contacts) {
      if (tick - seen > 2 * TICK_RATE) this.contacts.delete(id)
    }
    for (const u of units) {
      if (u.team === team) {
        if (u.hp <= STATS[u.kind].hp * 0.3 && !this.critical.has(u.id)) {
          this.critical.add(u.id)
          alerts.push({ event: 'low', ...location(u), hp: u.hp })
        }
        continue
      }
      // A proximity warning, including possible threats behind cover.
      let range = 22
      let near: number | undefined
      for (const ally of own) {
        const d = distance(ally, u)
        if (d <= range) { range = d; near = ally.id }
      }
      if (near === undefined) continue
      if (!this.contacts.has(u.id)) alerts.push({ event: 'contact', ...location(u), near, hp: u.hp })
      this.contacts.set(u.id, tick)
    }

    for (const e of events) {
      if (e.type === 'destroy') {
        alerts.push({ event: e.team === team ? 'lost' : 'kill', ...location(e) })
        this.attacks.delete(e.id)
        this.critical.delete(e.id)
      } else if (e.team === team) {
        if (e.type === 'spawn') alerts.push({ event: 'ready', ...location(e) })
        if (e.type === 'deposit') alerts.push({ event: 'deposit', ...location({ ...e, kind: 'truck' }) })
        if (e.type === 'hit' && tick >= (this.attacks.get(e.id) ?? 0)) {
          const u = own.find(unit => unit.id === e.id)
          if (u && (e.arc === 'rear' || u.kind === 'truck' || u.kind === 'hq')) {
            alerts.push({ event: 'attack', ...location(u), arc: e.arc, hp: u.hp })
            this.attacks.set(e.id, tick + 2 * TICK_RATE)
          }
        }
      }
    }

    if (alerts.length) return { type: 'intel' as const, tick, supplies: s.players[team].supplies, alerts }
  }
}
