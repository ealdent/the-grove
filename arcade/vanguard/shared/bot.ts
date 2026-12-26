import type { Game } from './game.ts'
import { BASES, DEPOTS } from './map.ts'
import { distance } from './navigation.ts'
import { TICK_RATE, type Difficulty, type Vehicle } from './types.ts'

// Same supply, production, visibility and command rules as a human. The
// difficulty changes attack timing, economic planning and flanking behavior.
const doctrine = {
  easy:   { first: 55, interval: 44, trucks: 1, reserve: 2, wave: 4 },
  normal: { first: 38, interval: 33, trucks: 2, reserve: 2, wave: 6 },
  hard:   { first: 23, interval: 24, trucks: 3, reserve: 1, wave: 9 }
}

export class Bot {
  private produced = 0
  private wave = 0
  private next: number

  constructor(private difficulty: Difficulty) {
    this.next = doctrine[difficulty].first
  }

  step(game: Game) {
    const { tick, players, units } = game.state
    if (tick % TICK_RATE !== 0) return
    const now = tick / TICK_RATE
    const plan = doctrine[this.difficulty]
    const red = units.filter(u => u.team === 1 && u.kind !== 'hq')
    const trucks = red.filter(u => u.kind === 'truck')
    const army = red.filter(u => u.kind !== 'truck')
    const base = BASES[1]

    if (!players[1].queue.length) {
      const kind: Vehicle = trucks.length < plan.trucks ? 'truck'
        : this.produced % 3 === 0 ? 'buggy' : 'tank'
      if (!game.command(1, { type: 'build', kind })) this.produced++
    }

    const threat = units.find(u => u.team === 0 && u.kind !== 'truck' &&
      (distance(u, base) < 26 || trucks.some(t => distance(t, u) < 14)))
    if (threat) {
      const guards = army.filter(u => distance(u, base) < 35 && u.target === null)
      if (guards.length) game.command(1, { type: 'attack', ids: guards.map(u => u.id), target: threat.id })
      return
    }

    if (now < this.next) return
    const available = army.filter(u => u.order === 'idle' || u.order === 'hold')
    if (available.length < plan.reserve + 2 && trucks.length > 0) return
    const wave = available.slice(0, trucks.length ? Math.min(plan.wave, available.length - plan.reserve) : undefined)
    if (!wave.length) return
    this.next = now + plan.interval
    this.wave++
    const raid = this.difficulty === 'hard' && this.wave % 2 === 0
    const objective = raid ? DEPOTS[0] : BASES[0]
    game.command(1, {
      type: 'advance', ids: wave.map(u => u.id), x: objective.x + 4, z: objective.z - 4
    })
  }
}
