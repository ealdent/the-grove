import type { ClientMessage, ServerMessage } from '../shared/types.ts'

export const lan = import.meta.env.DEV || !!import.meta.env.VITE_ROOM_SERVER

export function connect(first: ClientMessage, receive: (m: ServerMessage) => void, lost: () => void) {
  let closed = false
  let socket: WebSocket | undefined
  let worker: SharedWorker | undefined
  let pulse = 0
  const timer = window.setTimeout(failed, 9000)
  function send(m: ClientMessage) {
    if (closed) return
    if (worker) worker.port.postMessage(m)
    else if (socket?.readyState === WebSocket.OPEN) socket.send(JSON.stringify(m))
  }
  function onmessage(m: ServerMessage) {
    clearTimeout(timer)
    if (!closed) receive(m)
  }
  function close() {
    if (closed) return
    send({ type: 'leave' })
    closed = true
    clearTimeout(timer)
    clearInterval(pulse)
    worker?.port.close()
    socket?.close()
  }
  function failed() {
    if (closed) return
    close()
    lost()
  }
  if (lan) {
    socket = new WebSocket(
      import.meta.env.VITE_ROOM_SERVER || `${location.protocol === 'https:' ? 'wss' : 'ws'}://${location.host}/ws`
    )
    socket.onopen = () => send(first)
    socket.onmessage = ({ data }) => onmessage(JSON.parse(data))
    socket.onclose = failed
    socket.onerror = failed
  } else {
    worker = new SharedWorker(new URL('./local.ts', import.meta.url), { type: 'module', name: 'vanguard' })
    worker.port.onmessage = ({ data }) => onmessage(data)
    worker.onerror = failed
    pulse = window.setInterval(() => worker?.port.postMessage('alive'), 5000)
    send(first)
  }
  return { send, close }
}
