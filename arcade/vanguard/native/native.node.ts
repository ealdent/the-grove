import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import test, { type TestContext } from 'node:test'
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

function scene(t: TestContext) {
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
  return { act, cli }
}

test('native pointer and keyboard controls operate the actual Systole scene', t => {
  const { act, cli } = scene(t)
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

test('native edges accelerate diagonally and box selection stays pinned during a pan', t => {
  const { act, cli } = scene(t)
  const center = () => cli('get', 'game.view.center')
  const home = { x: 20, z: 82 }
  act('input', 'start')
  cli('step', '12')
  assert.deepEqual(center(), home) // default pointer (0, 0) is not a hot corner
  act('point', '1278,1')
  const first = center()
  assert.ok(first.x > home.x && first.z < home.z)
  cli('step', '15')
  const corner = center()
  assert.ok(corner.x - first.x > 15 * (first.x - home.x) && corner.z < first.z)
  act('point', '1210,14') // over the menu
  cli('step', '6')
  assert.deepEqual(center(), corner)
  act('point', '1288,45') // outside the game
  assert.deepEqual(center(), corner)
  act('input', 'center')
  act('point', '540,179', '--press')
  act('point', '1279,386')
  cli('step', '13')
  assert.ok(center().x > 30)
  act('point', '1279,386', '--release')
  assert.deepEqual(cli('get', 'game.view.selected'), [2, 3, 4, 5])
  act('input', 'center')
  cli('step', '5')
  assert.deepEqual(center(), home)
})

test('native direct drag preserves the group, captures moving units and previews facing before release', t => {
  const { act, cli } = scene(t)
  const army = () => cli('get', 'game.battle.units').slice(1, 5)
  act('input', 'start')
  act('input', 'all')
  act('point', '616,300', '--press')
  act('point', '900,210')
  assert.equal(cli('get', 'game.view.drag'), 'carry')
  act('point', '900,210', '--release')
  assert.deepEqual(army().map((u: { order: string }) => u.order), ['move', 'move', 'move', 'move'])
  act('point', '616,300', '--press')
  cli('step', '90')
  act('point', '616,300', '--release')
  assert.deepEqual(cli('get', 'game.view.selected'), [2])

  act('input', 'all')
  act('point', '640,220', '--right')
  act('point', '640,380', '--right')
  assert.equal(cli('get', 'game.view.drag'), 'face')
  assert.equal(army()[0].arrival, null)
  act('point', '640,380')
  const line = army()
  for (const u of line) {
    assert.equal(u.arrival, 0)
    assert.equal(u.goal.z, line[0].goal.z)
  }
  const checkpoint = line[0].goal
  act('point', '920,190', '--right')
  act('input', 'menu')
  act('point', '1150,186')
  assert.equal(cli('get', 'game.view.paused'), false)
  assert.deepEqual(army()[0].goal, checkpoint)
})

test('the Blood host accepts a zero heading and rejects non-angle inputs', async t => {
  const engine = bloodEngine((_, message) => assert.fail(message))
  t.after(() => engine.close?.())
  await engine.ready
  const order = { type: 'move' as const, ids: [2, 3], x: 22, z: 70 }
  for (const facing of [NaN, Infinity, 4]) {
    assert.equal(engine.command(0, { ...order, facing }), 'Invalid command.')
  }
  assert.equal(engine.command(0, { ...order, facing: 0 }), null)
  const state = await engine.step()
  assert.equal(state.units[1].goal?.z, 70)
  assert.equal(state.units[2].goal?.z, 70)
})
