import assert from 'node:assert/strict'
import test from 'node:test'
import { Game } from '../shared/game.ts'
import { Orders } from './orders.ts'

test('conditions fire on the exact public tick and only command eligible survivors', () => {
  const rules = new Orders()
  const s = new Game().state
  const [hq, tank, healthy, , , truck, enemy] = s.units
  const when = { after: 2, hpBelow: 30, inside: { x: tank.x, z: tank.z, r: 10 } }
  const then = { type: 'move' as const, ids: [hq.id, tank.id, healthy.id, enemy.id, truck.id, 999], x: 14, z: 86 }
  assert.equal(rules.arm({ name: 'fallback', when, then }), undefined)
  tank.hp = 30
  s.tick = 39
  assert.deepEqual(rules.step(s, 0), [])
  s.tick++
  assert.deepEqual(rules.step(s, 0), [{ name: 'fallback', command: { ...then, ids: [tank.id] } }])
  assert.deepEqual(rules.list(), [])
})

test('a standing defense locks on, retargets, releases and rearms without spamming', () => {
  const rules = new Orders()
  const s = new Game().state
  const [hq, tank, second, , , , , a, b] = s.units
  const when = { enemyNear: { x: hq.x, z: hq.z, r: 15 }, minUnits: 2 }
  const then = { type: 'attack' as const, ids: 'tank' as const, target: 'contact' as const }
  assert.equal(rules.arm({ name: 'guard', when, then, repeat: true }), undefined)
  const next = () => { s.tick++; return rules.step(s, 0) }
  assert.deepEqual(next(), [])
  Object.assign(a, { x: hq.x + 10, z: hq.z })
  const shot = (target: number) => [{ name: 'guard', command: { type: 'attack', ids: [tank.id, second.id], target } }]
  assert.deepEqual(next(), shot(a.id))
  Object.assign(b, { x: hq.x + 5, z: hq.z })
  assert.deepEqual(next(), [])
  s.units = s.units.filter(u => u !== a)
  assert.deepEqual(next(), shot(b.id))
  b.z = 10
  assert.deepEqual(next(), [])
  b.z = hq.z
  assert.deepEqual(next(), shot(b.id))
  s.winner = 1
  assert.deepEqual(next(), [])
  assert.deepEqual(rules.list(), [])
})

test('conditional production waits for cash and a free slot, limits fleet, and prioritizes registration order', () => {
  const rules = new Orders()
  const match = new Game()
  const s = match.state
  rules.arm({ name: 'supply', when: { below: 2 }, then: { type: 'build', kind: 'truck' }, repeat: true })
  rules.arm({ name: 'armor', when: { supplies: 300 }, then: { type: 'build', kind: 'tank' }, repeat: true })
  s.players[1].supplies = 199
  assert.deepEqual(rules.step(s, 1), [])
  s.players[1].supplies = 600
  const first = rules.step(s, 1)
  assert.deepEqual(first.map(o => o.name), ['supply'])
  assert.deepEqual(rules.step(s, 1), [])
  match.command(1, first[0].command)
  for (let i = 0; i < 99; i++) assert.deepEqual(rules.step(match.step(), 1), [])
  assert.deepEqual(rules.step(match.step(), 1).map(o => o.name), ['armor'])
})

test('invalid conditions and unrelated actions fail closed and cannot replace a valid rule', () => {
  const rules = new Orders()
  const then = { type: 'stop' as const, ids: 'army' as const }
  rules.arm({ name: 'test', when: { idle: true }, then })
  for (const when of [{}, null, { idle: 'maybe' }, { after: -1 }, { hpBelow: 140 }, { enemyNear: { x: -1, z: 20, r: 10 } }, { typo: 1 }]) {
    assert.ok(rules.arm({ name: 'test', when, then } as never))
  }
  assert.ok(rules.arm({ name: 'test', when: { after: 2 }, then: { type: 'leave' } } as never))
  assert.deepEqual(rules.list().map(r => r.when), [{ idle: true }])
  assert.equal(rules.cancel('test'), true)
  assert.equal(rules.cancel('test'), false)
})
