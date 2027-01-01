import assert from 'node:assert/strict'
import test from 'node:test'
import { Game } from '../shared/game.ts'
import { ROCKS } from '../shared/map.ts'
import { distance, formation, traversable } from '../shared/navigation.ts'
import { Rooms, type Peer } from '../shared/rooms.ts'
import { STATS, UNIT_CAP, type ServerMessage } from '../shared/types.ts'

test('direction drag makes centered ranks, with clear fallback slots at rocks and map edges', () => {
  const center = { x: 50, z: 50 }
  assert.deepEqual(formation(center, 8), formation(center, 8, null))
  const positions = formation(center, 8, Math.PI / 2)
  assert.deepEqual(positions.map(p => p.x), [50, 50, 50, 50, 50, 50, 47.3, 47.3])
  assert.equal(positions[0].z + positions[5].z, 100)
  assert.equal(positions[6].z + positions[7].z, 100)
  for (const point of [ROCKS[0], { x: 0, z: 0 }]) {
    const seats = formation(point, UNIT_CAP, 0)
    assert.equal(seats.length, UNIT_CAP)
    for (const p of seats) {
      assert.ok(traversable(p, p, STATS.tank.r))
      for (const q of seats) if (p !== q) assert.ok(distance(p, q) > 2.35)
    }
  }
})

test('move and advance turn hulls after arrival at chassis speed, unless superseded', () => {
  for (const type of ['move', 'advance'] as const) {
    const game = new Game()
    const tank = game.state.units.find(u => u.team === 0 && u.kind === 'tank')!
    const ids = [tank.id]
    assert.equal(game.command(0, { type, ids, x: 24, z: 72, facing: 0 }), null)
    for (let i = 0; i < 150; i++) {
      const before = tank.heading
      game.step()
      assert.ok(Math.abs(tank.heading - before) <= 0.130001)
    }
    assert.equal(tank.order, 'idle')
    assert.ok(distance(tank, { x: 24, z: 72 }) < 0.25)
    assert.ok(Math.cos(tank.heading) > 0.99999)
    game.command(0, { type, ids, x: tank.x, z: tank.z, facing: Math.PI })
    game.step()
    game.command(0, { type: 'stop', ids })
    const heading = tank.heading
    for (let i = 0; i < 30; i++) game.step()
    assert.equal(tank.heading, heading)
  }
})

test('LAN validates optional facing and accepts both numeric zero and legacy orders', () => {
  const sent: ServerMessage[] = []
  const host = new Rooms()
  const peer: Peer = { send: m => sent.push(m) }
  host.receive(peer, { type: 'create' })
  const room = sent[0]
  assert.ok(room.type === 'room')
  host.receive({ send() {} }, { type: 'join', code: room.code })
  const move = { type: 'move', ids: [2, 3], x: 24, z: 72 }
  for (const facing of [NaN, Infinity, Math.PI + 0.01, '0', {}, []]) {
    const before = sent.length
    host.receive(peer, { type: 'command', command: { ...move, facing } })
    assert.equal(sent.length, before + 1)
    assert.equal(sent.at(-1)?.type, 'error')
  }
  const before = sent.length
  for (const command of [move, { ...move, facing: null }, { ...move, facing: 0 }]) {
    host.receive(peer, { type: 'command', command })
  }
  assert.equal(sent.length, before)
  host.step()
  const last = sent.at(-1)
  assert.ok(last?.type === 'state')
  assert.deepEqual(last.state.units.slice(1, 3).map(u => u.goal?.z), [72, 72])
})
