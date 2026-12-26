import { Game } from './game.ts'
import { UNIT_CAP, type Command, type ServerMessage, type Team } from './types.ts'

export interface Peer { send(message: ServerMessage): void }

interface Room {
  code: string
  players: Peer[]
  game?: Game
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
      return 'x' in input && 'z' in input && Number.isFinite(input.x) && Number.isFinite(input.z)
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

function start(room: Room) {
  room.game = new Game()
  room.rematch.clear()
  broadcast(room, { type: 'start', state: room.game.state })
}

// Shared by the LAN WebSocket host and the same-browser SharedWorker.
// Peers only submit orders. Team, tick, hit results and economy belong here.
export class Rooms {
  private rooms = new Map<string, Room>()
  private membership = new Map<Peer, Room>()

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
      if (room.players.length === 2) start(room)
      return
    }

    if (!room?.game) return error('No match in progress.')
    const team = room.players[0] === peer ? 0 : 1
    if (input.type === 'rematch') {
      if (room.game.state.winner === null) return error('Match still in progress.')
      if (room.rematch.has(team)) return
      room.rematch.add(team)
      broadcast(room, { type: 'rematch', team })
      if (room.rematch.size === 2) start(room)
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
    for (const player of room.players) this.membership.delete(player)
    for (const player of room.players) if (player !== peer) player.send({ type: 'left' })
  }

  step() {
    for (const room of this.rooms.values()) {
      if (room.game?.state.winner === null) {
        broadcast(room, { type: 'state', state: room.game.step() })
      }
    }
  }
}
