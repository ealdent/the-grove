import { spawn } from 'node:child_process'
import { createInterface } from 'node:readline'
import { validFacing, type Command, type GameEvent, type State, type Team } from '../shared/types.ts'
import type { Engine, EngineFactory } from '../shared/rooms.ts'
import { cwd, executable } from './tools.ts'

interface ServerTick {
  battle: Omit<State, 'events'> & {
    events: (Omit<GameEvent, 'type'> & { action: GameEvent['type'] })[]
  }
  errors: { team: Team; message: string }[]
}

// The network has no access to Systole's editor API. Copy only order fields
// validated by Rooms and bind the team here. Blood uses unsigned IDs.
function encode(c: Command) {
  const action = c.type
  if (action === 'build') return { action, kind: c.kind }
  if (action === 'cancel') return Number.isSafeInteger(c.index) && c.index >= 0 ? { action, index: c.index } : null
  const ids = c.ids
  if (ids.some(id => id < 0)) return null
  if (action === 'attack') return c.target >= 0 ? { action, ids, target: c.target } : null
  if (action === 'stop' || action === 'harvest') return { action, ids }
  if ('x' in c && Math.abs(c.x) <= 1000 && Math.abs(c.z) <= 1000) {
    if (!validFacing(c.facing)) return null
    return { action, ids, x: c.x, z: c.z, facing: c.facing }
  }
  return null
}

// One private Systole process per match. Only the host advances its clock.
class Blood implements Engine {
  state: State | undefined
  ready: Promise<State>
  private child = spawn(executable, { cwd, stdio: ['pipe', 'pipe', 'inherit'] })
  private pending?: { resolve: (value: unknown) => void; reject: (e: Error) => void }
  private orders: { team: Team; order: ReturnType<typeof encode> }[] = []
  private stopped = false

  constructor(private reject: Parameters<EngineFactory>[0]) {
    const fail = (error: Error) => {
      this.pending?.reject(error)
      this.close()
    }
    this.child.on('error', fail)
    this.child.stdin.on('error', fail)
    this.child.on('exit', () => fail(Error('Systole exited')))
    createInterface({ input: this.child.stdout }).on('line', line => {
      try {
        const result = JSON.parse(line)
        if (result.ok === true) this.pending?.resolve(result.data)
        else if (result.ok === false) fail(Error(JSON.stringify(result.error)))
      } catch { fail(Error('Invalid Systole response')) }
    })
    this.ready = this.init()
  }

  private async request(body: object) {
    if (this.stopped) throw Error('Closed room')
    const timer = setTimeout(() => this.close(), 5000)
    try {
      return await new Promise<unknown>((resolve, reject) => {
        this.pending = { resolve, reject }
        this.child.stdin.write(JSON.stringify(body) + '\n')
      })
    } finally {
      clearTimeout(timer)
      this.pending = undefined
    }
  }

  private async init() {
    await this.request({ do: 'open', actions: [], width: 1280, height: 720 })
    const scene = JSON.stringify({ version: 1, entities: [{ id: 'host', arena: {} }] })
    await this.request({ do: 'load', scene })
    return this.step()
  }

  command(team: Team, c: Command) {
    if (this.state?.winner != null) return 'Match complete.'
    if (this.orders.filter(o => o.team === team).length >= 32) return 'Too many orders.'
    const order = encode(c)
    if (!order) return 'Invalid command.'
    this.orders.push({ team, order })
    return null
  }

  async step() {
    if (this.orders.length) {
      const orders = this.orders.splice(0)
      await this.request({ do: 'patch', id: 'host', change: { arena: { orders } } })
    }
    await this.request({ do: 'step', ticks: 1 })
    const { battle, errors } = await this.request({ do: 'get', path: 'host.arena' }) as ServerTick
    for (const { team, message } of errors) this.reject(team, message)
    const { tick, players, units, projectiles, events, winner } = battle
    this.state = {
      tick, players, projectiles, winner: winner ?? null,
      units: units.map(({ id, team, kind, x, z, hp, heading, turret, moving, cargo, order, goal, target }) =>
        ({ id, team, kind, x, z, hp, heading, turret, moving, cargo, order, goal: goal ?? null, target: target ?? null })),
      events: events.map(({ action, ...e }) => ({ ...e, type: action } as GameEvent))
    }
    return this.state
  }

  close() {
    if (this.stopped) return
    this.stopped = true
    this.pending?.reject(Error('Room closed or timed out'))
    this.child.kill()
  }
}

export const bloodEngine: EngineFactory = reject => new Blood(reject)
