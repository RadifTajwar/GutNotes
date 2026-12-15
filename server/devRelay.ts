// Local stand-in for the Cloudflare live relay (realtime-worker/), used by `npm run dev`.
import { WebSocketServer, type WebSocket } from 'ws'
import { COLORS, MAX_MESSAGE, relayable, verifyTicket, type Peer } from '../shared/live.js'

export function startDevRelay(port: number, secret: string) {
  const rooms = new Map<string, Map<WebSocket, Peer>>()
  const wss = new WebSocketServer({ port, maxPayload: MAX_MESSAGE })
  wss.on('connection', async (ws, req) => {
    const url = new URL(req.url ?? '/', 'http://x')
    const room = url.pathname.match(/^\/room\/([a-f0-9]{32})$/)?.[1]
    const claims = room ? await verifyTicket(url.searchParams.get('ticket'), secret, room) : null
    if (!room || !claims) return ws.close(1008, 'Bad or expired ticket')
    const peers = rooms.get(room) ?? new Map<WebSocket, Peer>()
    rooms.set(room, peers)
    const peer: Peer = { id: Math.random().toString(36).slice(2, 10), uid: claims.uid, name: claims.name, edit: claims.edit, color: COLORS[peers.size % COLORS.length] }
    const send = (to: WebSocket, msg: unknown) => to.readyState === to.OPEN && to.send(JSON.stringify(msg))
    send(ws, { t: 'hello', you: peer, peers: [...peers.values()] })
    for (const other of peers.keys()) send(other, { t: 'join', peer })
    peers.set(ws, peer)
    ws.on('message', (data) => {
      let msg: unknown
      try {
        msg = JSON.parse(String(data))
      } catch {
        return
      }
      const out = relayable(msg, peer)
      if (out) for (const other of peers.keys()) if (other !== ws) send(other, out)
    })
    ws.on('close', () => {
      peers.delete(ws)
      for (const other of peers.keys()) send(other, { t: 'leave', id: peer.id })
      if (!peers.size) rooms.delete(room)
    })
  })
  return wss
}
