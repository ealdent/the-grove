import assert from 'node:assert/strict'
import test from 'node:test'
import { Game } from '../shared/game.ts'
import { TICK_RATE, type GameEvent, type Team, type Unit } from '../shared/types.ts'
import { Feedback } from './feedback.ts'

test('contact pushes on approach, stays quiet during skirmishes and rearms after separation', () => {
  const feed = new Feedback()
  const s = new Game().state
  assert.equal(feed.step(s, 1), undefined)
  const enemy = s.units.find(u => u.team === 0 && u.kind === 'buggy')!
  const ally = s.units.find(u => u.team === 1 && u.kind === 'truck')!
  Object.assign(enemy, { x: ally.x, z: ally.z + 0.4 })
  s.tick++
  assert.deepEqual(feed.step(s, 1)?.alerts, [{
    event: 'contact', id: enemy.id, kind: 'buggy', x: ally.x, z: ally.z, near: ally.id, hp: enemy.hp
  }])
  for (let i = 0; i < 50; i++) {
    s.tick++
    assert.equal(feed.step(s, 1), undefined)
  }
  enemy.x = 5
  s.tick++
  assert.equal(feed.step(s, 1), undefined)
  enemy.x = ally.x
  s.tick++
  assert.equal(feed.step(s, 1), undefined)
  enemy.x = 5
  s.tick += 2 * TICK_RATE
  assert.equal(feed.step(s, 1), undefined)
  enemy.x = ally.x
  s.tick++
  assert.equal(feed.step(s, 1)?.alerts[0].event, 'contact')
})

test('rear, truck and HQ alerts throttle independently and never suppress the critical threshold', () => {
  const feed = new Feedback()
  const s = new Game().state
  const hit = (u: Unit, arc: 'rear' | 'front' | 'base'): GameEvent => ({
    type: 'hit', id: u.id, team: u.team, x: u.x, z: u.z, arc, damage: 10
  })
  const unit = (kind: Unit['kind'], team: Team = 0) => s.units.find(u => u.team === team && u.kind === kind)!
  const tank = unit('tank')
  s.events = [hit(unit('hq'), 'base'), hit(tank, 'rear'), hit(unit('truck'), 'front'), hit(unit('truck', 1), 'rear')]
  const alerts = feed.step(s, 0)!.alerts
  assert.deepEqual(alerts.map(a => a.kind), ['hq', 'tank', 'truck'])
  assert.ok(alerts.every(a => a.event === 'attack'))
  s.tick++
  assert.equal(feed.step(s, 0), undefined)
  tank.hp = 99
  s.tick++
  assert.deepEqual(feed.step(s, 0)?.alerts.map(a => a.event), ['low'])
  s.tick = 2 * TICK_RATE
  assert.equal(feed.step(s, 0)?.alerts.length, 3)
})

test('ready, deposit, loss and kill share a single intel message and retain destroyed unit coordinates', () => {
  const feed = new Feedback()
  const s = new Game().state
  const p = { x: 16.2, z: 79.7 }
  s.events = [
    { type: 'spawn', ...p, id: 13, team: 0, kind: 'tank' },
    { type: 'spawn', ...p, id: 14, team: 1, kind: 'buggy' },
    { type: 'deposit', ...p, id: 6, team: 0 },
    { type: 'destroy', ...p, id: 14, team: 1, kind: 'buggy' },
    { type: 'destroy', ...p, id: 13, team: 0, kind: 'tank' },
  ]
  const report = feed.step(s, 0)!
  assert.equal(report.type, 'intel')
  assert.equal(report.supplies, s.players[0].supplies)
  assert.deepEqual(report.alerts.map(a => a.event), ['ready', 'deposit', 'kill', 'lost'])
  assert.deepEqual(report.alerts[3], { event: 'lost', x: 16, z: 80, id: 13, kind: 'tank' })
  assert.equal(feed.step(s, 0), undefined)
})
