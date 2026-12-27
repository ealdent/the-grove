import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import test from 'node:test'
import { Game } from '../shared/game.ts'
import { Rooms, type Peer } from '../shared/rooms.ts'
import type { ServerMessage, State } from '../shared/types.ts'
import { bloodEngine } from './engine.ts'
import { cwd, env } from './tools.ts'

test('the compiled Systole host accepts only player orders and matches the opening economy', async t => {
  const rejected: [number, string][] = []
  const engine = bloodEngine((team, message) => rejected.push([team, message]))
  t.after(() => engine.close?.())
  const control = new Game()
  const initial = await engine.ready!
  assert.equal(initial.tick, 0)
  assert.deepEqual(initial.units, control.state.units)
  assert.equal(engine.command(0, { type: 'move', ids: [-1], x: 0, z: 0 }), 'Invalid command.')
  assert.equal(engine.command(1, { type: 'cancel', index: -1 }), 'Invalid command.')
  engine.command(0, { type: 'stop', ids: [8] })
  for (const match of [engine, control]) {
    match.command(0, { type: 'build', kind: 'tank' })
    match.command(1, { type: 'build', kind: 'truck' })
  }
  let state = initial
  const events = new Set<string>()
  for (let i = 0; i < 200; i++) {
    state = await engine.step()
    control.step()
    for (const e of state.events) events.add(e.type)
  }
  assert.deepEqual(rejected, [[0, 'Select eligible vehicles first.']])
  assert.equal(state.tick, 200)
  assert.deepEqual(state.players, control.state.players)
  assert.deepEqual(state.units.map(u => u.kind), control.state.units.map(u => u.kind))
  assert.deepEqual(events, new Set(['deposit', 'spawn']))
})

test('leaving during asynchronous startup cannot broadcast a late match', async () => {
  const messages: ServerMessage[] = []
  const player: Peer = { send: m => messages.push(m) }
  const guest: Peer = { send: m => messages.push(m) }
  let finish!: (state: State) => void
  const ready = new Promise<State>(resolve => { finish = resolve })
  let closed = 0
  const rooms = new Rooms(() => ({
    ready, state: undefined, step: () => assert.fail('stepped before start'),
    command: () => null, close: () => closed++
  }))
  rooms.receive(player, { type: 'create' })
  const room = messages[0]
  assert.ok(room.type === 'room')
  rooms.receive(guest, { type: 'join', code: room.code })
  rooms.step()
  rooms.disconnect(player)
  finish(new Game().state)
  await ready
  assert.equal(closed, 1)
  assert.deepEqual(messages.map(m => m.type), ['room', 'room', 'left'])
})

test('native pointer and keyboard controls operate the actual Systole scene', t => {
  const session = 'smoke-' + process.pid
  function cli(...args: string[]) {
    const reply = execFileSync('systole', [...args, '--session', session], {
      cwd, encoding: 'utf8', env: { ...env, SYSTOLE_SOUND: 'off' }, timeout: 180_000
    })
    return JSON.parse(reply).data
  }
  function act(...args: string[]) {
    cli(...args)
    cli('step')
  }
  cli('start', '.')
  t.after(() => { cli('stop') })
  act('point', '383,417', '--click')
  act('point', '168,483', '--click')
  assert.equal(cli('get', 'game.view.difficulty'), 'hard')
  assert.equal(cli('get', 'game.view.mode'), 'solo')
  act('point', '616,300', '--click')
  assert.deepEqual(cli('get', 'game.view.selected'), [2])
  act('point', '540,179', '--press')
  act('point', '832,386', '--release')
  assert.deepEqual(cli('get', 'game.view.selected'), [2, 3, 4, 5])
  cli('input', 'assign')
  act('input', 'one')
  act('input', 'center')
  assert.deepEqual(cli('get', 'game.view.selected'), [1])
  act('input', 'one')
  act('point', '178,541', '--right')
  const units: State['units'] = cli('get', 'game.battle.units')
  assert.equal(units.filter(u => u.order === 'attack' && u.target === 7).length, 4)
  act('point', '811,630', '--click')
  assert.equal(cli('get', 'game.battle.players')[0].supplies, 300)
  act('point', '802,672', '--click')
  assert.equal(cli('get', 'game.battle.players')[0].supplies, 600)
  act('input', 'pause')
  const tick = cli('get', 'game.battle.tick')
  cli('step', '90')
  assert.equal(cli('get', 'game.battle.tick'), tick)
  act('input', 'pause')
  cli('step', '30')
  assert.equal(cli('get', 'game.battle.tick'), tick + 10)
})
