import { createInterface } from 'node:readline'
import { parseArgs } from 'node:util'
import { WebSocket } from 'ws'
import { endpoint } from '../shared/endpoint.ts'
import { MULTIPLIER } from '../shared/armor.ts'
import { BASES, DEPOTS, ROCKS, SIZE } from '../shared/map.ts'
import {
  QUEUE_CAP,
  STATS,
  TICK_RATE,
  UNIT_CAP,
  type ClientMessage,
  type Command,
  type ServerMessage,
  type State,
  type Team,
} from '../shared/types.ts'
import { Commander } from './commander.ts'
import { Feedback } from './feedback.ts'
import { Orders } from './orders.ts'

const usage = `Usage: npm run -s agent -- <URL> [CODE|--create] [--stdio] [--once]

  http://192.168.1.5:5173 ABCD     Join ABCD as an autonomous player
  "http://192.168.1.5:5173/?room=ABCD"   Join from a single invite URL
  ws://127.0.0.1:8787/ws --create   Host a room as an autonomous player

  --stdio    Read JSON lines on stdin for external control. Start in manual mode.
  --once     Disconnect at the first result. Otherwise allow rematches.
  --help     Show this help.

See agent/README.md for the JSON protocol and examples.`

function options() {
  const { values, positionals } = parseArgs({
    allowPositionals: true,
    options: {
      create: { type: 'boolean' },
      stdio: { type: 'boolean' },
      once: { type: 'boolean' },
      help: { type: 'boolean', short: 'h' },
    },
  })
  if (values.help) {
    console.log(usage)
    process.exit(0)
  }
  if (!positionals.length || positionals.length > (values.create ? 1 : 2)) throw Error('Supply a URL and either a code or --create.')
  const { url, code } = endpoint(positionals[0], positionals[1], values.create)
  if (!code && !values.create) throw Error('Supply a room code, a ?room=CODE invite, or --create.')
  return { ...values, url, code }
}

const print = (value: unknown) => console.log(JSON.stringify(value))
const error = (message: string) => print({ type: 'error', message })
const round = (n: number) => Math.round(n * 100) / 100

function observe(state: State) {
  const { tick, players, units, winner } = state
  return {
    tick,
    winner,
    players: players.map((p) => ({
      ...p,
      queue: p.queue.map((q) => ({ kind: q.kind, remaining: round(q.remaining) })),
    })),
    units: units.map((u) => ({
      id: u.id,
      team: u.team,
      kind: u.kind,
      x: round(u.x),
      z: round(u.z),
      hp: u.hp,
      heading: round(u.heading),
      order: u.order,
      target: u.target,
      ...(u.kind === 'truck' && { cargo: u.cargo }),
      ...(u.goal && { goal: { x: round(u.goal.x), z: round(u.goal.z) } }),
    })),
  }
}

function run({ url, code, stdio, once }: ReturnType<typeof options>) {
  const socket = new WebSocket(url, { handshakeTimeout: 10_000, maxPayload: 1_000_000 })
  let team: Team | undefined
  let state: State | undefined
  let bot = new Commander()
  let auto = !stdio
  const orders = new Orders()
  let watching = false
  let feedback = new Feedback()
  let leaving = false
  const send = (message: ClientMessage) => socket.send(JSON.stringify(message))
  function leave() {
    if (leaving) return
    leaving = true
    socket.close()
  }
  const timeout = setTimeout(() => {
    error('Timed out waiting for the host to assign a room.')
    process.exitCode = 1
    leave()
  }, 15_000)
  const input = stdio ? createInterface({ input: process.stdin }) : undefined
  input?.on('close', leave)
  input?.on('line', (line) => {
    if (leaving || !line.trim()) return
    if (Buffer.byteLength(line) > 4000) return error('Send one command under 4000 bytes per line.')
    let action
    try {
      action = JSON.parse(line)
    } catch {
      return error('Expected one JSON object per line.')
    }
    switch (action?.type) {
      case 'leave':
        return leave()
      case 'map':
        return print({
          type: 'map',
          size: SIZE,
          bases: BASES,
          depots: DEPOTS,
          rocks: ROCKS,
          stats: STATS,
          armor: MULTIPLIER,
          unitCap: UNIT_CAP,
          queueCap: QUEUE_CAP,
          tickRate: TICK_RATE,
        })
      case 'watch':
        if (typeof action.enabled !== 'boolean') return error('Supply a boolean enabled field.')
        watching = action.enabled
        feedback = new Feedback()
        return print({ type: 'watch', enabled: watching })
      case 'arm': {
        if (auto) return error('Disable auto before arming rules.')
        if (state && state.winner !== null) return error('Wait for the next match.')
        const { type, ...rule } = action
        const reason = orders.arm(rule)
        if (reason) return error(reason)
        return print({ type: 'armed', name: rule.name })
      }
      case 'rules':
        return print({ type: 'rules', rules: orders.list() })
      case 'disarm':
        if (action.name === '*') orders.clear()
        else if (!orders.cancel(action.name)) return error('No rule with that name.')
        return print({ type: 'disarmed', name: action.name })
      case 'auto':
        if (typeof action.enabled !== 'boolean') return error('Supply a boolean enabled field.')
        if (action.enabled && orders.list().length) return error('Disarm manual rules before enabling auto.')
        auto = action.enabled
        return print({ type: 'auto', enabled: auto })
    }
    if (team === undefined || !state) return error('Wait for start.')
    switch (action?.type) {
      case 'observe':
        return print({ type: 'observe', team, ...observe(state) })
      case 'state':
        return print({ type: 'state', team, state })
      case 'rematch':
        return send({ type: 'rematch' })
      case 'build':
      case 'cancel':
      case 'advance':
      case 'move':
      case 'attack':
      case 'harvest':
      case 'stop': {
        // Room authority validates fields, ownership, costs and timing. A sent
        // receipt marks dispatch only. Rejections arrive as separate errors.
        const command: Command = action
        send({ type: 'command', command })
        return print({ type: 'sent', tick: state.tick, command })
      }
      default:
        return error('Unknown action. See agent/README.md.')
    }
  })

  socket.on('open', () => send(code ? { type: 'join', code } : { type: 'create' }))
  socket.on('message', (bytes) => {
    if (leaving) return
    let msg: ServerMessage
    try {
      msg = JSON.parse(bytes.toString())
    } catch {
      error('Expected JSON from the room server.')
      process.exitCode = 1
      return leave()
    }
    switch (msg.type) {
      case 'room':
        clearTimeout(timeout)
        team = msg.team
        return print(msg)
      case 'error':
        print(msg)
        if (team === undefined) {
          process.exitCode = 1
          leave()
        }
        return
      case 'left':
        print(msg)
        return leave()
      case 'rematch':
        print(msg)
        if (auto && msg.team !== team) send({ type: 'rematch' })
        return
      case 'start':
      case 'state':
        if (team === undefined) return
        state = msg.state
        if (msg.type === 'start') {
          bot = new Commander()
          feedback = new Feedback()
          print({ type: 'start', team, ...(stdio && observe(state)) })
        }
        if (watching) {
          const update = feedback.step(state, team)
          if (update) print(update)
        }
        if (state.winner !== null) {
          orders.clear()
          print({ type: 'result', team, winner: state.winner, tick: state.tick, players: state.players })
          if (once) leave()
          return
        }
        if (auto) {
          for (const command of bot.decide(state, team)) send({ type: 'command', command })
        } else {
          for (const { name, command } of orders.step(state, team)) {
            send({ type: 'command', command })
            print({ type: 'fired', name, tick: state.tick, command })
          }
        }
        if (!stdio && state.tick && state.tick % (15 * TICK_RATE) === 0) {
          const army = state.units.filter((u) => u.team === team)
          print({
            type: 'progress',
            tick: state.tick,
            vehicles: army.length - 1,
            hq: army.find((u) => u.kind === 'hq')?.hp,
            ...state.players[team],
          })
        }
    }
  })
  socket.on('error', (err) => {
    process.exitCode = 1
    error(err.message)
  })
  socket.on('close', () => {
    clearTimeout(timeout)
    if (!leaving && !process.exitCode) {
      process.exitCode = 1
      error('Connection to the room server closed.')
    }
    input?.close()
    process.stdin.pause()
  })
}

try {
  run(options())
} catch (err) {
  console.error(err instanceof Error ? err.message : err, '\n\n' + usage)
  process.exitCode = 2
}
