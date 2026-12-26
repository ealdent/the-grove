import assert from 'node:assert/strict'
import test from 'node:test'
import { Rooms, type Peer } from '../shared/rooms.ts'
import type { ServerMessage, State, Team } from '../shared/types.ts'

class Client implements Peer {
  code = ''
  team?: Team
  state!: State
  messages: string[] = []

  send(message: ServerMessage) {
    this.messages.push(message.type)
    if (message.type === 'room') {
      this.code = message.code
      this.team = message.team
    }
    if (message.type === 'state' || message.type === 'start') this.state = structuredClone(message.state)
  }
}

function match() {
  const host = new Rooms(), blue = new Client(), red = new Client()
  host.receive(blue, { type: 'create' })
  assert.match(blue.code, /^[A-Z0-9]{4}$/)
  host.step()
  assert.deepEqual(blue.messages, ['room'])
  host.receive(red, { type: 'join', code: blue.code.toLowerCase() })
  assert.equal(red.code, blue.code)
  assert.equal(blue.team, 0)
  assert.equal(red.team, 1)
  assert.deepEqual(blue.messages, ['room', 'start'])
  assert.deepEqual(red.messages, ['room', 'start'])
  return { host, blue, red }
}

test('room capacity, disconnection, cleanup and second use of the same peer', () => {
  const { host, blue, red } = match()
  const bystander = new Client()
  host.receive(bystander, { type: 'join', code: blue.code })
  assert.deepEqual(bystander.messages, ['error'])
  host.disconnect(blue)
  assert.equal(red.messages.at(-1), 'left')
  assert.equal(host.active, false)
  host.receive(bystander, { type: 'join', code: blue.code })
  assert.deepEqual(bystander.messages, ['error', 'error'])
  host.receive(red, { type: 'create' })
  assert.equal(red.messages.at(-1), 'room')
  host.receive(red, { type: 'leave' })
  assert.equal(host.active, false)
})

test('orders are validated, belong to the sender and broadcast identically', () => {
  const { host, blue, red } = match()
  const tank = red.state.units.find(u => u.team === 1 && u.kind === 'tank')!
  for (const command of [
    null, { type: 'build', kind: 'hq' }, { type: 'attack', ids: [1] },
    { type: 'move', ids: [2], x: NaN, z: 50 },
    { type: 'move', ids: [tank.id], x: 50, z: 50 }
  ]) {
    host.receive(blue, { type: 'command', command })
    assert.equal(blue.messages.at(-1), 'error')
  }
  host.receive(blue, { type: 'command', team: 1, command: { type: 'build', kind: 'tank' } })
  host.step()
  assert.equal(blue.state.tick, 1)
  assert.equal(blue.state.players[0].supplies, 300)
  assert.equal(blue.state.players[1].supplies, 600)
  assert.equal(red.state.units.find(u => u.id === tank.id)?.order, 'idle')
  assert.deepEqual(blue.state, red.state)
})

test('room goes from production to victory and both peers must consent to a fresh rematch', () => {
  const { host, blue, red } = match()
  for (let i = 0; i < 2; i++) host.receive(blue, { type: 'command', command: { type: 'build', kind: 'tank' } })
  for (let tick = 0; tick < 3200 && blue.state.winner === null; tick++) {
    const ids = blue.state.units.filter(u => u.team === 0 && u.order === 'idle' && u.kind !== 'hq').map(u => u.id)
    if (ids.length) host.receive(blue, { type: 'command', command: { type: 'advance', ids, x: 82, z: 18 } })
    host.step()
  }
  assert.equal(blue.state.winner, 0)
  assert.deepEqual(blue.state, red.state)
  assert.ok(blue.state.events.some(e => e.type === 'destroy' && e.kind === 'hq'))
  host.receive(blue, { type: 'rematch' })
  host.receive(blue, { type: 'rematch' })
  host.step()
  assert.equal(blue.messages.filter(t => t === 'start').length, 1)
  assert.equal(red.messages.at(-1), 'rematch')
  host.receive(red, { type: 'rematch' })
  assert.equal(blue.messages.at(-1), 'start')
  assert.equal(blue.state.tick, 0)
  assert.equal(blue.state.winner, null)
  assert.equal(blue.state.players[0].supplies, 600)
  assert.deepEqual(blue.state, red.state)
})
