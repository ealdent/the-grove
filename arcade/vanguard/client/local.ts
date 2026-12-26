import { Rooms, type Peer } from '../shared/rooms.ts'
import { TICK_RATE } from '../shared/types.ts'

// Static hosting has no Node process. Both tabs connect to this single authority.
const rooms = new Rooms()
const clients = new Map<Peer, number>()
self.addEventListener('connect', (event) => {
  const port = (event as MessageEvent).ports[0]
  const peer: Peer = { send: (message) => port.postMessage(message) }
  port.onmessage = ({ data }) => {
    clients.set(peer, Date.now())
    if (data !== 'alive') rooms.receive(peer, data)
    if (data?.type === 'leave') {
      clients.delete(peer)
      port.close()
    }
  }
})
setInterval(() => {
  if (rooms.active) rooms.step()
}, 1000 / TICK_RATE)
setInterval(() => {
  for (const [peer, last] of clients) {
    if (Date.now() - last > 95000) {
      rooms.disconnect(peer)
      clients.delete(peer)
    }
  }
}, 10000)
