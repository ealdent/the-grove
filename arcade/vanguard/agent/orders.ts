import { SIZE } from '../shared/map.ts'
import { distance } from '../shared/navigation.ts'
import { STATS, TICK_RATE, UNIT_CAP, type Circle, type Command, type State, type Team, type Unit, type Vehicle } from '../shared/types.ts'

type Selector = number[] | 'army' | Vehicle
type Action =
  | { type: 'build'; kind: Vehicle }
  | { type: 'move' | 'advance'; ids: Selector; x: number; z: number }
  | { type: 'attack'; ids: Selector; target: number | 'contact' | 'hq' }
  | { type: 'stop' | 'harvest'; ids: Selector }
interface Rule {
  name: string
  when: {
    after?: number
    supplies?: number
    below?: number
    idle?: boolean
    hpBelow?: number
    minUnits?: number
    inside?: Circle
    enemyNear?: Circle
  }
  then: Action
  repeat?: boolean
}
interface Armed {
  rule: Rule
  triggered: Set<number>
  target?: number
}
interface Dispatch { name: string; command: Command }

function keys(value: unknown, allowed: string[]) {
  return !!value && typeof value === 'object' && !Array.isArray(value) &&
    Object.keys(value).every(k => allowed.includes(k))
}
const int = (n: number, min = 0, max = Number.MAX_SAFE_INTEGER) => Number.isSafeInteger(n) && n >= min && n <= max
const coord = (n: number) => Number.isFinite(n) && n >= 0 && n <= SIZE
const zone = (v: Circle) => keys(v, ['x','z','r']) && coord(v.x) && coord(v.z) && coord(v.r) && v.r > 0
const vehicle = (s: unknown) => s === 'buggy' || s === 'tank' || s === 'truck'

// Conditions are data only. Never run expressions or forward a rule to the server.
function validate(rule: Rule): string | undefined {
  if (!keys(rule, ['name','when','then','repeat']) || typeof rule.name !== 'string' || !/^[\w-]{1,32}$/.test(rule.name) ||
      (rule.repeat !== undefined && typeof rule.repeat !== 'boolean')) return 'Use a short rule name and optional boolean repeat.'
  const { when: w, then: a } = rule
  if (!a || !keys(w, ['after','supplies','below','idle','hpBelow','minUnits','inside','enemyNear']) ||
      !Object.keys(w).length || (w.after !== undefined && (!Number.isFinite(w.after) || w.after < 0)) ||
      (w.supplies !== undefined && !int(w.supplies)) || (w.enemyNear !== undefined && !zone(w.enemyNear))) {
    return 'Invalid condition. Use match seconds, whole supplies or a map circle.'
  }
  if (a.type === 'build') {
    if (!keys(a, ['type','kind']) || !vehicle(a.kind) || !keys(w, ['after','supplies','below','enemyNear']) ||
        (w.below !== undefined && !int(w.below, 1, UNIT_CAP))) return 'Invalid build rule.'
    return
  }
  if (w.below !== undefined || (w.idle !== undefined && w.idle !== true) ||
      (w.hpBelow !== undefined && !int(w.hpBelow, 1, 100)) || (w.minUnits !== undefined && !int(w.minUnits, 1, UNIT_CAP)) ||
      (w.inside !== undefined && !zone(w.inside))) return 'Invalid vehicle condition.'
  if (a.ids !== 'army' && !vehicle(a.ids) &&
      !(Array.isArray(a.ids) && int(a.ids.length, 1, UNIT_CAP) && a.ids.every(id => int(id, 1)))) {
    return 'Choose army, a vehicle kind or a list of unit IDs.'
  }
  switch (a.type) {
    case 'attack':
      if (!keys(a, ['type','ids','target']) || a.ids === 'truck' ||
          !(typeof a.target === 'number' && int(a.target, 1) || a.target === 'hq' || (a.target === 'contact' && w.enemyNear))) {
        return 'Choose a hostile ID, hq or contact with enemyNear.'
      }
      return
    case 'advance':
    case 'move':
      if (!keys(a, ['type','ids','x','z']) || !coord(a.x) || !coord(a.z)) return 'Invalid destination.'
      return
    case 'stop':
    case 'harvest':
      if (!keys(a, ['type','ids']) || (a.type === 'harvest' && !(a.ids === 'truck' || Array.isArray(a.ids)))) return 'Invalid selection.'
      return
    default:
      return 'Unsupported conditional order.'
  }
}

function selected(u: Unit, ids: Selector) {
  if (u.kind === 'hq') return false
  if (Array.isArray(ids)) return ids.includes(u.id)
  return ids === 'army' ? u.kind !== 'truck' : u.kind === ids
}

export class Orders {
  private armed = new Map<string, Armed>()

  arm(rule: Rule) {
    const problem = validate(rule)
    if (problem) return problem
    if (this.armed.size >= 16 && !this.armed.has(rule.name)) return 'Maximum 16 armed rules.'
    this.armed.set(rule.name, { rule, triggered: new Set() })
  }

  list() { return Array.from(this.armed.values(), a => a.rule) }
  clear() { this.armed.clear(); this.pendingUntil = 0 }
  cancel(name: string) { return this.armed.delete(name) }

  // Production has a single lane. Wait for the host to show the order, or a
  // timeout if the host refused it, before considering another build.
  private pendingUntil = 0

  step(s: State, team: Team): Dispatch[] {
    const orders: Dispatch[] = []
    if (s.winner !== null) { this.clear(); return orders }
    if (!this.armed.size) return orders
    const player = s.players[team]
    const own = s.units.filter(u => u.team === team && u.kind !== 'hq')
    const enemies = s.units.filter(u => u.team !== team)
    const reserved = new Set<number>()
    if (player.queue.length) this.pendingUntil = 0

    for (const [name, armed] of this.armed) {
      const { when: w, then: a, repeat } = armed.rule
      const area = w.enemyNear
      const contacts = area ? enemies.filter(e => distance(area, e) <= area.r) : []
      if (s.tick < (w.after ?? 0) * TICK_RATE || player.supplies < (w.supplies ?? 0) || (area && !contacts.length)) {
        armed.triggered.clear()
        armed.target = undefined
        continue
      }
      if (a.type === 'build') {
        if (player.queue.length || s.tick < this.pendingUntil || own.length >= UNIT_CAP ||
            player.supplies < STATS[a.kind].cost || own.filter(u => u.kind === a.kind).length >= (w.below ?? UNIT_CAP)) continue
        this.pendingUntil = s.tick + TICK_RATE
        orders.push({ name, command: a })
      } else {
        let target: number | undefined
        if (a.type === 'attack') {
          if (a.target === 'contact' && area) {
            // Keep the first target until it dies or leaves the perimeter.
            target = (contacts.find(e => e.id === armed.target) ??
              contacts.reduce((x, y) => distance(area, x) < distance(area, y) ? x : y)).id
          } else target = enemies.find(e => a.target === 'hq' ? e.kind === 'hq' : e.id === a.target)?.id
          if (target === undefined) continue
          if (armed.target !== target) armed.triggered.clear()
          armed.target = target
        }
        const eligible = own.filter(u =>
          !reserved.has(u.id) && selected(u, a.ids) &&
          (a.type !== 'attack' || u.kind !== 'truck') && (a.type !== 'harvest' || u.kind === 'truck') &&
          (!w.idle || u.order === 'idle') && (!w.inside || distance(u, w.inside) <= w.inside.r) &&
          (!w.hpBelow || u.hp * 100 < STATS[u.kind].hp * w.hpBelow))
        if (eligible.length < (w.minUnits ?? 1)) {
          armed.triggered.clear()
          continue
        }
        // A repeating rule fires on entry, not 20 times per second. Earlier
        // matching rules get priority so patrols can't override a retreat.
        const ids = eligible.filter(u => !armed.triggered.has(u.id)).map(u => u.id)
        armed.triggered = new Set(eligible.map(u => u.id))
        for (const id of armed.triggered) reserved.add(id)
        if (!ids.length) continue
        const command: Command = a.type === 'attack' ? { type: 'attack', ids, target: target! } : { ...a, ids }
        orders.push({ name, command })
      }
      if (!repeat) this.armed.delete(name)
    }
    return orders
  }
}
