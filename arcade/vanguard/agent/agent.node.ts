import assert from 'node:assert/strict'
import { spawn } from 'node:child_process'
import { once } from 'node:events'
import { createInterface } from 'node:readline'
import test, { type TestContext } from 'node:test'
import { setTimeout as delay } from 'node:timers/promises'
import { WebSocketServer } from 'ws'
import { Game } from '../shared/game.ts'
import { Rooms, type Peer } from '../shared/rooms.ts'
import { STATS, TICK_RATE, type Team, type Unit } from '../shared/types.ts'
import { Commander } from './commander.ts'

for (const team of [0, 1] as const) {
  test(`team ${team} builds an economy and destroys the enemy HQ using only snapshots`, () => {
    const game = new Game(team === 0 ? 'hard' : undefined)
    const bot = new Commander()
    const { state } = game
    while (state.tick < 240 * TICK_RATE && state.winner === null) {
      for (const command of bot.decide(structuredClone(state), team)) {
        assert.equal(game.command(team, command), null)
      }
      game.step()
    }
    assert.equal(state.winner, team)
    assert.ok(state.players[team].delivered >= 1000)
    assert.deepEqual(bot.decide(state, team), [])
  })
}

// Use a real subprocess, WebSocket and room authority on an OS-assigned port.
async function serve(t: TestContext) {
  const server = new WebSocketServer({ host: '127.0.0.1', port: 0, path: '/ws', maxPayload: 4096 })
  const rooms = new Rooms()
  server.on('connection', (socket) => {
    const peer: Peer = { send: (message) => socket.send(JSON.stringify(message)) }
    socket.on('message', (data) => rooms.receive(peer, JSON.parse(data.toString())))
    socket.on('close', () => rooms.disconnect(peer))
  })
  const clock = setInterval(() => rooms.step(), 1000 / TICK_RATE)
  t.after(() => {
    clearInterval(clock)
    for (const client of server.clients) client.terminate()
    server.close()
  })
  await once(server, 'listening')
  const address = server.address()
  assert.ok(address && typeof address === 'object')
  return '127.0.0.1:' + address.port
}

function client(t: TestContext, ...args: string[]) {
  const child = spawn(process.execPath, ['--import', 'tsx', 'agent/index.ts', ...args], {
    cwd: new URL('../', import.meta.url),
    stdio: ['pipe', 'pipe', 'inherit'],
    signal: t.signal,
  })
  const lines = createInterface({ input: child.stdout })[Symbol.asyncIterator]()
  const exit = once(child, 'close')
  t.after(() => {
    if (child.exitCode === null) child.kill()
  })
  return {
    exit,
    async read(expected: string) {
      const { done, value } = await lines.next()
      assert.ok(!done, `process exited before ${expected}`)
      const msg = JSON.parse(value)
      assert.equal(msg.type, expected, value)
      return msg
    },
    send(action: unknown) {
      child.stdin.write(JSON.stringify(action) + '\n')
    },
  }
}

test('JSONL player and autonomous opponent share a live LAN match', { timeout: 12000 }, async (t) => {
  const address = await serve(t)
  const blue = client(t, 'ws://' + address + '/ws', '--create', '--stdio')
  const { code, team } = await blue.read('room')
  assert.equal(team, 0)
  blue.send({ type: 'map' })
  assert.equal((await blue.read('map')).stats.tank.cost, STATS.tank.cost)
  const red = client(t, 'http://' + address + '/?room=' + code.toLowerCase())
  assert.equal((await red.read('room')).team, 1)
  await red.read('start')
  const { units } = await blue.read('start')
  const tank = (team: Team) => units.find((u: Unit) => u.team === team && u.kind === 'tank').id
  blue.send({ type: 'build', kind: 'tank' })
  blue.send({ type: 'move', ids: [tank(0)], x: 40, z: 55 })
  await blue.read('sent')
  await blue.read('sent')
  // Rejection of an order for the other player's vehicle is asynchronous.
  blue.send({ type: 'move', ids: [tank(1)], x: 40, z: 55 })
  await blue.read('sent')
  assert.match((await blue.read('error')).message, /Select vehicles/)
  for (;;) {
    await delay(60)
    blue.send({ type: 'observe' })
    const view = await blue.read('observe')
    if (!view.players[0].queue.length || !view.players[1].queue.length) continue
    assert.equal(view.players[0].queue[0].kind, 'tank')
    assert.equal(view.players[1].queue[0].kind, 'truck')
    assert.equal(view.units.find((u: Unit) => u.id === tank(0)).order, 'move')
    assert.ok(view.units.some((u: Unit) => u.team === 1 && u.order === 'advance'))
    break
  }
  blue.send({ type: 'state' })
  assert.ok((await blue.read('state')).state.tick > 0)
  blue.send({ type: 'auto', enabled: true })
  assert.equal((await blue.read('auto')).enabled, true)
  blue.send({ type: 'leave' })
  await red.read('left')
  assert.deepEqual(await blue.exit, [0, null])
  assert.deepEqual(await red.exit, [0, null])
})

test('a rejected join reports the reason and exits without waiting for stdin', { timeout: 8000 }, async (t) => {
  const address = await serve(t)
  const player = client(t, 'http://' + address, 'ABCD', '--stdio')
  assert.match((await player.read('error')).message, /Room not found/)
  assert.deepEqual(await player.exit, [1, null])
})

test('manual JSONL player receives a pushed trigger and alert without polling', { timeout: 10000 }, async t => {
  const address = await serve(t)
  const blue = client(t, 'http://' + address, '--create', '--stdio')
  const { code } = await blue.read('room')
  blue.send({ type: 'watch', enabled: true })
  await blue.read('watch')
  blue.send({ type: 'arm', name: 'opening', when: { after: 0.5 }, then: { type: 'build', kind: 'buggy' } })
  await blue.read('armed')
  blue.send({ type: 'auto', enabled: true })
  assert.match((await blue.read('error')).message, /Disarm/)
  const red = client(t, 'http://' + address, code, '--stdio')
  await red.read('room')
  await red.read('start')
  await blue.read('start')
  assert.deepEqual(await blue.read('fired'), {
    type: 'fired', name: 'opening', tick: 10, command: { type: 'build', kind: 'buggy' }
  })
  const intel = await blue.read('intel')
  assert.equal(intel.alerts[0].event, 'ready')
  assert.equal(intel.alerts[0].kind, 'buggy')
  blue.send({ type: 'rules' })
  assert.deepEqual((await blue.read('rules')).rules, [])
  blue.send({ type: 'leave' })
  await red.read('left')
  await Promise.all([blue.exit, red.exit])
})
