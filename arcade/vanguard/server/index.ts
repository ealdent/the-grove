import { WebSocket, WebSocketServer } from 'ws'
import { Rooms, type Peer } from '../shared/rooms.ts'
import { TICK_RATE } from '../shared/types.ts'

// Vite exposes /ws on its own LAN address, alongside the game.
const port = Number(process.env.PORT ?? 8787)
const host = process.env.HOST ?? '127.0.0.1'
const server = new WebSocketServer({ host, port, path: '/ws', maxPayload: 4096 })
const rooms = new Rooms(process.argv.includes('--blood')
  ? (await import('../native/engine.ts')).bloodEngine : undefined)
const awaitingPong = new Set<WebSocket>()

server.on('listening', () => console.log(`Vanguard room server ready at ws://${host}:${port}/ws`))
server.on('connection', socket => {
  const peer: Peer = {
    send(message) {
      if (socket.readyState !== WebSocket.OPEN) return
      if (socket.bufferedAmount > 2_000_000) return socket.terminate()
      socket.send(JSON.stringify(message))
    }
  }
  socket.on('pong', () => awaitingPong.delete(socket))
  socket.on('error', () => socket.terminate())
  socket.on('close', () => {
    awaitingPong.delete(socket)
    rooms.disconnect(peer)
  })
  socket.on('message', data => {
    let message: unknown
    try { message = JSON.parse(data.toString()) }
    catch { return peer.send({ type: 'error', message: 'Malformed message.' }) }
    rooms.receive(peer, message)
  })
})

setInterval(() => rooms.step(), 1000 / TICK_RATE)
setInterval(() => {
  for (const socket of server.clients) {
    if (awaitingPong.has(socket)) socket.terminate()
    else {
      awaitingPong.add(socket)
      socket.ping()
    }
  }
}, 15000)
