import { execFile } from 'node:child_process'
import { setTimeout as sleep } from 'node:timers/promises'
import { parseArgs, promisify } from 'node:util'
import { WebSocket } from 'ws'
import { endpoint } from '../shared/endpoint.ts'
import {
  QUEUE_CAP, STATS, UNIT_CAP, type Point, type ServerMessage, type State, type Team
} from '../shared/types.ts'
import { cwd, env } from './tools.ts'

const usage = `Usage: npm run native -- [URL [CODE | --create]] [--headless] [--session NAME]

  npm run native                                   Solo or LAN on localhost:5173
  npm run native -- http://192.168.1.5:5173        Solo or LAN on a remote host
  npm run native -- http://192.168.1.5:5173 ABCD   Join a LAN room
  npm run native -- ws://127.0.0.1:8787/ws --create

  --headless       Run without a window or sound, accepting local Systole input
  --session NAME   Choose a local Systole session for automation
  --help           Show this help`

function options() {
  const { values, positionals } = parseArgs({
    allowPositionals: true,
    options: {
      session: { type: 'string' }, headless: { type: 'boolean' },
      create: { type: 'boolean' }, help: { type: 'boolean', short: 'h' }
    }
  })
  if (values.help) {
    console.log(usage)
    process.exit(0)
  }
  const session = values.session ?? `vanguard-${process.pid}`
  if (!/^[a-z0-9_-]{1,32}$/.test(session)) throw Error('Use up to 32 lowercase letters, digits, hyphens or underscores for --session.')
  const headless = !!values.headless
  if (values.create ? positionals.length !== 1 : positionals.length > 2) throw Error(usage)
  const { url, code } = endpoint(positionals[0] ?? 'http://127.0.0.1:5173', positionals[1], values.create)
  return { session, headless, url, code, direct: !!(code || values.create) }
}

const run = promisify(execFile)
interface Transmission { seq: number; order: { action: string } }
interface Reply { window: boolean; stopped_playing?: string; radio: { outbox: Transmission[] } }

function sessionClient(session: string, headless: boolean) {
  const childEnv = headless ? { ...env, SYSTOLE_SOUND: 'off' } : env
  return async <T = Reply>(verb: string, ...args: string[]): Promise<T> => {
    const result = await run('systole', [verb, ...args, '--session', session], {
      cwd, env: childEnv, timeout: verb === 'start' ? 180_000 : 15_000, maxBuffer: 2_000_000
    }).catch(error => {
      if (error.stdout) return error
      if (error.code === 'ENOENT') throw Error('Install Systole 0.2.0 and Blood 0.0.23 to run Vanguard.')
      throw Error(`systole ${verb} failed (${error.code ?? error.signal}).`)
    })
    const reply = JSON.parse(result.stdout)
    if (!reply.ok) throw Error([reply.error.message, reply.error.hint].filter(Boolean).join(' '))
    return reply.data
  }
}

const team = (n: number) => n === 0 || n === 1
const uint = (n: number) => Number.isSafeInteger(n) && n >= 0
const point = (p: Point) => Number.isFinite(p.x) && Number.isFinite(p.z) && Math.abs(p.x) <= 1000 && Math.abs(p.z) <= 1000
const angle = (n: number) => Number.isFinite(n) && Math.abs(n) <= 1_000_000
const vehicle = (s: string) => ['tank', 'truck', 'buggy'].includes(s)
const kind = (s: string) => s === 'hq' || vehicle(s)

// Project the public match schema into Blood values. A host never supplies
// a Systole verb, entity ID, component, local input, or mailbox sequence.
function snapshot(s: State) {
  if (!uint(s.tick) || (s.winner !== null && !team(s.winner)) ||
      !Array.isArray(s.players) || s.players.length !== 2 ||
      !Array.isArray(s.units) || s.units.length > 2 * (UNIT_CAP + 1) ||
      !Array.isArray(s.projectiles) || s.projectiles.length > 512 ||
      !Array.isArray(s.events) || s.events.length > 512) throw Error('Invalid state')
  const players = s.players.map(({ supplies, delivered, kills, queue }) => {
    if (!uint(supplies) || !uint(delivered) || !uint(kills) || !Array.isArray(queue) || queue.length > QUEUE_CAP) throw Error('Invalid player')
    return { supplies, delivered, kills, queue: queue.map(({ kind, remaining }) => {
      if (!vehicle(kind) || !Number.isFinite(remaining) || remaining < 0 || remaining > STATS.tank.build) throw Error('Invalid queue')
      return { kind, remaining }
    }) }
  })
  const units = s.units.map(u => {
    const { id, x, z, hp, heading, turret, moving, cargo, order, target, goal } = u
    if (!uint(id) || !team(u.team) || !point(u) || !kind(u.kind) || !Number.isFinite(hp) || hp < 0 || hp > STATS.hq.hp ||
        !angle(heading) || !angle(turret) || typeof moving !== 'boolean' || typeof cargo !== 'boolean' ||
        !['idle', 'hold', 'move', 'advance', 'harvest', 'attack'].includes(order) ||
        (target !== null && !uint(target)) || (goal !== null && !point(goal))) throw Error('Invalid unit')
    return { id, team: u.team, kind: u.kind, x, z, hp, heading, turret, moving, cargo, order, target,
      goal: goal && { x: goal.x, z: goal.z } }
  })
  const projectiles = s.projectiles.map(p => {
    if (!uint(p.id) || !team(p.team) || !point(p) || !uint(p.target) || (p.kind !== 'tank' && p.kind !== 'buggy')) throw Error('Invalid projectile')
    return { id: p.id, team: p.team, x: p.x, z: p.z, kind: p.kind, target: p.target }
  })
  const events = s.events.map(e => {
    if (!uint(e.id) || !team(e.team) || !point(e)) throw Error('Invalid event')
    const event = { id: e.id, team: e.team, x: e.x, z: e.z, action: e.type }
    if (e.type === 'deposit') return event
    if (e.type === 'hit' && ['base', 'front', 'side', 'rear'].includes(e.arc) && Number.isFinite(e.damage)) {
      return { ...event, arc: e.arc, damage: e.damage }
    }
    if ((e.type === 'spawn' || e.type === 'destroy') && kind(e.kind)) return { ...event, kind: e.kind }
    if (e.type === 'fire' && vehicle(e.kind) && angle(e.heading)) return { ...event, kind: e.kind, heading: e.heading }
    throw Error('Invalid event')
  })
  return { tick: s.tick, winner: s.winner, players, units, projectiles, events }
}

class Link {
  private socket: WebSocket
  private radio = { status: '', code: '', team: 0 as Team, message: '', notice: 0, round: 0, ack: 0 }
  private latest?: ReturnType<typeof snapshot>
  private timeout: NodeJS.Timeout
  private closed = false

  constructor(url: URL, code?: string) {
    this.socket = new WebSocket(url, { handshakeTimeout: 10_000, maxPayload: 128_000 })
    this.timeout = setTimeout(() => this.left('The host did not assign a room.'), 15_000)
    this.socket.on('open', () => this.socket.send(JSON.stringify(code ? { type: 'join', code } : { type: 'create' })))
    this.socket.on('message', bytes => {
      if (this.closed) return
      try {
        this.receive(JSON.parse(bytes.toString()))
      } catch {
        this.left('Invalid Vanguard message from the host.')
      }
    })
    this.socket.on('error', () => this.left('Unable to reach the Vanguard host.'))
    this.socket.on('close', () => this.left('Connection to the host closed.'))
  }

  private notify(message: string) {
    this.radio.notice++
    this.radio.message = message.replace(/[\p{Cc}\p{Cf}]/gu, '').slice(0, 140)
    console.log(this.radio.message)
  }

  private left(message: string) {
    if (this.closed) return
    this.radio.status = 'left'
    this.notify(message)
    this.close()
  }

  private receive(msg: ServerMessage) {
    const r = this.radio
    switch (msg.type) {
      case 'room':
        if (r.code || !team(msg.team) || typeof msg.code !== 'string' || !/^[A-Z0-9]{4}$/.test(msg.code)) throw Error('Invalid room')
        clearTimeout(this.timeout)
        r.status = 'waiting'
        r.team = msg.team
        r.code = msg.code
        console.log(`Room ${r.code} · ${r.team === 0 ? 'Blue' : 'Red'}`)
        if (msg.team === 0) {
          const invite = new URL(this.socket.url)
          if (!invite.username && !invite.password && !invite.search && invite.pathname === '/ws') {
            invite.searchParams.set('room', r.code)
            console.log('Invite an agent: npm run agent -- ' + JSON.stringify(invite.href))
          }
        }
        return
      case 'start':
      case 'state':
        if (!r.code || (msg.type === 'state' && !r.round)) throw Error('Unexpected state')
        this.latest = snapshot(msg.state)
        if (msg.type === 'start') {
          r.status = 'online'
          r.round++
          r.message = ''
          console.log(`Round ${r.round} started`)
        }
        return
      case 'rematch':
        if (!team(msg.team)) throw Error('Invalid team')
        this.notify(msg.team === r.team ? 'Rematch requested.' : 'Opponent requests a rematch.')
        return
      case 'error':
        if (typeof msg.message !== 'string') throw Error('Invalid message')
        if (!r.code) this.left(msg.message)
        else this.notify(msg.message)
        return
      case 'left':
        this.left('Your opponent has left the room.')
        return
      default: throw Error('Unknown message')
    }
  }

  async exchange(cli: ReturnType<typeof sessionClient>) {
    const frames = this.latest ? [this.latest] : []
    const data = await cli('patch', 'link', JSON.stringify({ radio: { ...this.radio, frames } }))
    for (const { seq, order } of data.radio.outbox) {
      if (seq <= this.radio.ack) continue
      const { action, ...fields } = order
      if (this.socket.readyState === WebSocket.OPEN) {
        const message = action === 'leave' || action === 'rematch'
          ? { type: action } : { type: 'command', command: { type: action, ...fields } }
        this.socket.send(JSON.stringify(message))
      }
      this.radio.ack = seq
      if (action === 'leave') return false
    }
    return true
  }

  close() {
    if (this.closed) return
    this.closed = true
    clearTimeout(this.timeout)
    this.socket.close()
  }
}

async function main() {
  const { session, headless, url, code, direct } = options()
  const cli = sessionClient(session, headless)
  let quit = false
  let link: Link | undefined
  for (const signal of ['SIGINT', 'SIGTERM', 'SIGHUP']) process.on(signal, () => { quit = true })
  console.log(`Starting Vanguard · Systole session ${session}`)
  await run('blood', ['pkg', 'fetch', '--frozen'], { cwd, env, timeout: 120_000 }).catch(error => {
    if (error.code === 'ENOENT') throw Error('Install Systole 0.2.0 with Blood 0.0.23 to run Vanguard.')
    throw error
  })
  await cli('start', '.')
  try {
    if (quit) return
    const reset = () => cli('patch', 'link', JSON.stringify({ radio: {
      status: 'idle', endpoint: url.host, request: '', seq: 0, ack: 0, outbox: [], frames: [],
      message: '', notice: 0, round: 0, code: ''
    } }))
    if (direct) {
      await cli('patch', 'game', JSON.stringify({ view: { mode: 'connecting' } }))
      link = new Link(url, code)
    } else await reset()
    if (!headless) await cli('play')
    let checkWindow = 0
    let checkLobby = 0
    let next = performance.now()
    while (!quit) {
      const start = performance.now()
      // The session serializes local CLI requests. A snapshot is safe either
      // side of a step because Blood ignores ticks it has already rendered.
      const [connected] = await Promise.all([
        link ? link.exchange(cli) : true,
        headless ? cli('step', '3') : undefined
      ])
      if (!connected) {
        if (direct) break
        link?.close()
        link = undefined
        await reset()
      }
      if (!link && start >= checkLobby) {
        const request = await cli<string>('get', 'link.radio.request')
        if (request === 'create' || /^[A-Z0-9]{4}$/.test(request)) {
          link = new Link(url, request === 'create' ? undefined : request)
        }
        checkLobby = start + 250
      }
      if (!headless && start >= checkWindow) {
        const status = await cli('status')
        if (status.stopped_playing) throw Error(status.stopped_playing)
        if (!status.window) break
        checkWindow = start + 1000
      }
      next = Math.max(start, next + (headless || link ? 50 : 250))
      if (next > performance.now()) await sleep(next - performance.now())
    }
  } finally {
    link?.close()
    await cli('stop')
  }
}

main().catch(error => {
  console.error(error.message)
  process.exitCode = 1
})
