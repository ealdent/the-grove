import { Game } from './game.ts'
import { UNIT_CAP, validFacing, type Command, type ServerMessage, type State, type Team } from './types.ts'

export interface Peer { send(message: ServerMessage): void }

// The browser runs synchronously. A LAN host can use a separate Blood process.
export interface Engine {
  readonly state: State | undefined
  ready?: Promise<State>
  step(): State | Promise<State>
  command(team: Team, order: Command): string | null
  close?(): void
}
export type EngineFactory = (reject: (team: Team, message: string) => void) => Engine

interface Room {
  code: string
  players: Peer[]
  game?: Engine
  busy?: boolean
  rematch: Set<Team>
}

function validCommand(input: unknown): input is Command {
  if (!input || typeof input !== 'object' || !('type' in input)) return false
  if (input.type === 'build') {
    return 'kind' in input && (input.kind === 'tank' || input.kind === 'buggy' || input.kind === 'truck')
  }
  if (input.type === 'cancel') return 'index' in input && Number.isInteger(input.index)
  if (!('ids' in input) || !Array.isArray(input.ids) || input.ids.length > UNIT_CAP + 1 ||
      !input.ids.every(Number.isSafeInteger)) return false
  switch (input.type) {
    case 'attack':
      return 'target' in input && Number.isSafeInteger(input.target)
    case 'move':
    case 'advance':
      return 'x' in input && 'z' in input && Number.isFinite(input.x) && Number.isFinite(input.z) &&
        (!('facing' in input) || validFacing(input.facing))
    case 'stop':
    case 'harvest':
      return true
    default:
      return false
  }
}

function broadcast(room: Room, message: ServerMessage) {
  for (const peer of room.players) peer.send(message)
}

// Shared by the LAN WebSocket host and the same-browser SharedWorker.
// Peers only submit orders. Team, tick, hit results and economy belong here.
export class Rooms {
  private rooms = new Map<string, Room>()
  private membership = new Map<Peer, Room>()

  constructor(private createEngine: EngineFactory = () => new Game()) {}

  private publish(room: Room, type: 'start' | 'state', update: State | Promise<State>) {
    if (!(update instanceof Promise)) {
      broadcast(room, { type, state: update })
      return
    }
    room.busy = true
    update.then(state => {
      if (this.rooms.get(room.code) !== room) return
      room.busy = false
      broadcast(room, { type, state })
    }).catch(error => {
      if (this.rooms.get(room.code) !== room) return
      console.error('Match failed', error)
      broadcast(room, { type: 'error', message: 'Simulation stopped. Please create a new room.' })
      this.disconnect(room.players[0])
    })
  }

  private start(room: Room) {
    room.game?.close?.()
    room.game = this.createEngine((team, message) => room.players[team].send({ type: 'error', message }))
    room.rematch.clear()
    this.publish(room, 'start', room.game.ready ?? room.game.state!)
  }

  get active() { return this.rooms.size > 0 }

  private code() {
    const alphabet = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789'
    let code = ''
    do {
      code = Array.from({ length: 4 }, () => alphabet[Math.floor(Math.random() * alphabet.length)]).join('')
    } while (this.rooms.has(code))
    return code
  }

  receive(peer: Peer, input: unknown) {
    const error = (message: string) => peer.send({ type: 'error', message })
    if (!input || typeof input !== 'object' || !('type' in input)) return error('Invalid message.')
    let room = this.membership.get(peer)
    if (input.type === 'leave') return this.disconnect(peer)
    if (input.type === 'create' || input.type === 'join') {
      if (room) return error('Already in a room.')
      if (input.type === 'create') {
        room = { code: this.code(), players: [], rematch: new Set() }
        this.rooms.set(room.code, room)
      } else {
        if (!('code' in input) || typeof input.code !== 'string') return error('Enter a room code.')
        room = this.rooms.get(input.code.trim().toUpperCase())
        if (!room) return error('Room not found. Check the code and host.')
        if (room.players.length === 2) return error('Room is full.')
      }
      this.membership.set(peer, room)
      room.players.push(peer)
      peer.send({ type: 'room', team: room.players.length === 1 ? 0 : 1, code: room.code })
      if (room.players.length === 2) this.start(room)
      return
    }

    if (!room?.game?.state) return error('No match in progress.')
    const team = room.players[0] === peer ? 0 : 1
    if (input.type === 'rematch') {
      if (room.game.state.winner === null) return error('Match still in progress.')
      if (room.rematch.has(team)) return
      room.rematch.add(team)
      broadcast(room, { type: 'rematch', team })
      if (room.rematch.size === 2) this.start(room)
      return
    }
    if (input.type !== 'command' || !('command' in input) || !validCommand(input.command)) {
      return error('Invalid command.')
    }
    const reason = room.game.command(team, input.command)
    if (reason) error(reason)
  }

  disconnect(peer: Peer) {
    const room = this.membership.get(peer)
    if (!room) return
    this.rooms.delete(room.code)
    room.game?.close?.()
    for (const player of room.players) this.membership.delete(player)
    for (const player of room.players) if (player !== peer) player.send({ type: 'left' })
  }

  step() {
    for (const room of this.rooms.values()) {
      if (!room.busy && room.game?.state?.winner === null) {
        this.publish(room, 'state', room.game.step())
      }
    }
  }
}
