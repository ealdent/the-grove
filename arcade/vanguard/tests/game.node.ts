import assert from 'node:assert/strict'
import test from 'node:test'
import { impactArc } from '../shared/armor.ts'
import { Game } from '../shared/game.ts'
import { ROCKS } from '../shared/map.ts'
import { bearing, distance, offset, traversable } from '../shared/navigation.ts'
import { STATS, TICK_RATE, type Kind, type Team } from '../shared/types.ts'

function get(game: Game, kind: Kind, team: Team) {
  return game.state.units.find(u => u.team === team && u.kind === kind)!
}

function advance(game: Game, seconds: number) {
  for (let i = 0; i < seconds * TICK_RATE; i++) game.step()
}

test('45° counts as front and 135° counts as side, even with reversed facings', () => {
  for (const heading of [0, Math.PI, -0.97]) {
    const hull = { x: 21, z: 43, heading }
    for (const sign of [1, -1]) {
      const strike = (degrees: number) => impactArc(hull, offset(hull, heading + sign * degrees * Math.PI / 180, 2))
      assert.equal(strike(45), 'front')
      assert.equal(strike(45.1), 'side')
      assert.equal(strike(135), 'side')
      assert.equal(strike(135.1), 'rear')
      assert.equal(strike(180), 'rear')
    }
  }
})

test('a live buggy round uses the hull facing at impact, independently of turret angle', () => {
  for (const [angle, arc, multiplier] of [[0, 'front', 0.5], [90, 'side', 1], [180, 'rear', 2]] as const) {
    const game = new Game()
    const buggy = get(game, 'buggy', 0), tank = get(game, 'tank', 1)
    Object.assign(buggy, { x: 50, z: 61, heading: Math.PI, turret: Math.PI })
    Object.assign(tank, { x: 50, z: 50, heading: 0, turret: 0 })
    assert.equal(game.command(0, { type: 'attack', ids: [buggy.id], target: tank.id }), null)
    assert.ok(game.step().projectiles.some(p => p.target === tank.id))
    tank.heading = angle * Math.PI / 180
    for (let n = 0; n < 5 && tank.hp === STATS.tank.hp; n++) game.step()
    const event = game.state.events.find(e => e.type === 'hit' && e.id === tank.id)
    assert.ok(event?.type === 'hit')
    assert.equal(event.arc, arc)
    assert.equal(event.damage, STATS.buggy.damage * multiplier)
    assert.equal(tank.hp, STATS.tank.hp - event.damage)
  }
})

test('outcrops stop auto-fire and explicit attack routes around cover', () => {
  const game = new Game()
  const a = get(game, 'tank', 0), b = get(game, 'tank', 1)
  const rock = ROCKS[4]
  Object.assign(a, offset(rock, Math.PI, 7))
  Object.assign(b, offset(rock, 0, 7))
  a.turret = bearing(a, b)
  b.turret = bearing(b, a)
  advance(game, 3)
  assert.equal(a.target, null)
  assert.equal(b.target, null)
  assert.equal(a.hp, STATS.tank.hp)
  assert.equal(game.command(0, { type: 'attack', ids: [a.id], target: b.id }), null)
  for (let i = 0; i < 120 && b.hp === STATS.tank.hp; i++) {
    game.step()
    assert.ok(traversable(a, a, STATS.tank.r))
  }
  assert.ok(b.hp < STATS.tank.hp)
})

test('formations reach a shared destination without stacking or crossing rocks', () => {
  const game = new Game()
  const group = game.state.units.filter(u => u.team === 0 && (u.kind === 'tank' || u.kind === 'buggy'))
  const end = { x: 28, z: 22 }
  game.command(0, { type: 'move', ids: group.map(u => u.id), ...end })
  for (let i = 0; i < 24 * TICK_RATE; i++) {
    game.step()
    for (const u of group) assert.ok(traversable(u, u, STATS[u.kind].r))
  }
  for (const a of group) {
    assert.equal(a.order, 'idle')
    assert.ok(distance(a, end) < 3.5)
    for (const b of group) if (a !== b) assert.ok(distance(a, b) >= STATS[a.kind].r + STATS[b.kind].r)
  }
})

test('production enforces budget, refunds cancellation and completes in FIFO order', () => {
  const game = new Game()
  const player = game.state.players[0]
  assert.equal(game.command(0, { type: 'build', kind: 'buggy' }), null)
  assert.equal(game.command(0, { type: 'build', kind: 'tank' }), null)
  assert.equal(player.supplies, 150)
  assert.ok(game.command(0, { type: 'build', kind: 'truck' }))
  assert.equal(game.command(0, { type: 'cancel', index: 1 }), null)
  assert.equal(player.supplies, 450)
  assert.ok(game.command(0, { type: 'cancel', index: 1 }))
  assert.equal(game.command(0, { type: 'build', kind: 'truck' }), null)
  assert.equal(player.supplies, 250)
  advance(game, STATS.buggy.build)
  assert.ok(game.state.events.some(e => e.type === 'spawn' && e.kind === 'buggy'))
  assert.equal(player.queue.length, 1)
  advance(game, STATS.truck.build)
  assert.ok(game.state.events.some(e => e.type === 'spawn' && e.kind === 'truck'))
  assert.equal(player.queue.length, 0)
})

test('trucks automatically ferry cargo, hold on command, then resume for exactly +100 per trip', () => {
  const game = new Game()
  const truck = get(game, 'truck', 0)
  advance(game, 4)
  assert.ok(truck.cargo)
  const origin = { x: truck.x, z: truck.z }
  game.command(0, { type: 'stop', ids: [truck.id] })
  advance(game, 10)
  assert.equal(distance(truck, origin), 0)
  assert.equal(game.state.players[0].supplies, 600)
  game.command(0, { type: 'harvest', ids: [truck.id] })
  let deposits = 0
  for (let i = 0; i < 60 * TICK_RATE; i++) {
    for (const event of game.step().events) if (event.type === 'deposit' && event.team === 0) deposits++
    assert.equal(game.state.players[0].supplies, 600 + deposits * 100)
  }
  assert.ok(deposits >= 5)
})

test('each solo opponent can finish a real match and the final tick is frozen', () => {
  for (const difficulty of ['easy', 'normal', 'hard'] as const) {
    const game = new Game(difficulty)
    advance(game, 240)
    assert.equal(game.state.winner, 1)
    assert.ok(game.state.events.some(e => e.type === 'destroy' && e.kind === 'hq' && e.team === 0))
    const tick = game.state.tick
    assert.ok(game.command(0, { type: 'build', kind: 'buggy' }))
    assert.equal(game.step().tick, tick)
  }
})

test('a player can flank an advancing tank using only movement orders', () => {
  const game = new Game()
  const tank = get(game, 'tank', 1), buggy = get(game, 'buggy', 0)
  game.command(1, { type: 'move', ids: [tank.id], x: 49, z: 51 })
  game.command(0, { type: 'move', ids: [buggy.id], x: 50, z: 25 })
  advance(game, 7.5)
  game.command(0, { type: 'move', ids: [buggy.id], x: 56, z: 45 })
  for (let i = 0; i < 5 * TICK_RATE; i++) {
    const hit = game.step().events.find(e => e.type === 'hit' && e.id === tank.id && e.arc === 'rear')
    if (hit?.type === 'hit') {
      assert.equal(hit.damage, STATS.buggy.damage * 2)
      return
    }
  }
  assert.fail('The maneuver did not produce a rear impact')
})

test('normal skirmish is winnable through economy and coordinated tank waves', () => {
  const game = new Game('normal')
  for (let i = 0; i < 240 * TICK_RATE && game.state.winner === null; i++) {
    if (i % (TICK_RATE / 2) === 0) {
      const army = game.state.units.filter(u => u.team === 0 && u.kind !== 'hq')
      const trucks = army.filter(u => u.kind === 'truck')
      const ready = army.filter(u => u.order === 'idle')
      if (!game.state.players[0].queue.length) {
        game.command(0, { type: 'build', kind: trucks.length < 4 ? 'truck' : 'tank' })
      }
      if (ready.length >= 8) game.command(0, { type: 'advance', ids: ready.map(u => u.id), x: 82, z: 18 })
    }
    game.step()
  }
  assert.equal(game.state.winner, 0)
})
