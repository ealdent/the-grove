// The native launcher and both agent modes accept the same LAN invitation.
export function endpoint(address: string, room?: string, create = false) {
  const url = new URL(address)
  if (!['http:', 'https:', 'ws:', 'wss:'].includes(url.protocol)) throw Error('Expected an HTTP or WebSocket URL.')
  const invite = url.searchParams.get('room')
  if (invite !== null && (room !== undefined || create)) throw Error('Specify the room only once.')
  const code = (room ?? invite)?.trim().toUpperCase()
  if (code !== undefined && !/^[A-Z0-9]{4}$/.test(code)) throw Error('Expected a four-character room code.')
  url.searchParams.delete('room')
  if (url.protocol === 'http:' || url.protocol === 'https:') {
    url.protocol = url.protocol === 'https:' ? 'wss:' : 'ws:'
    url.pathname = '/ws'
    url.search = ''
  }
  if (url.pathname === '/') url.pathname = '/ws'
  url.hash = ''
  return { url, code }
}
