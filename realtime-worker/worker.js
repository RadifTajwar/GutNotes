// GutNotes live collaboration relay: a Cloudflare Worker with one Durable
// Object per notebook room (free plan). Setup: realtime-worker/README.md.
import { COLORS, MAX_MESSAGE, relayable, verifyTicket } from '../shared/live.ts'

export default {
  async fetch(req, env) {
    const url = new URL(req.url)
    const m = url.pathname.match(/^\/room\/([a-f0-9]{32})$/)
    if (!m) return new Response('GutNotes live relay', { status: 404 })
    if (req.headers.get('Upgrade') !== 'websocket') return new Response('Expected a WebSocket', { status: 426 })
    const claims = await verifyTicket(url.searchParams.get('ticket'), env.REALTIME_SECRET, m[1])
    if (!claims) return new Response('Bad or expired ticket', { status: 403 })
    const stub = env.ROOMS.get(env.ROOMS.idFromName(m[1]))
    const headers = new Headers(req.headers)
    headers.set('x-peer', JSON.stringify({ uid: claims.uid, name: String(claims.name).slice(0, 60), edit: !!claims.edit }))
    return stub.fetch(new Request(req, { headers }))
  },
}

export class Room {
  constructor(ctx) {
    this.ctx = ctx
  }

  peers() {
    return this.ctx.getWebSockets().map((ws) => ({ ws, peer: ws.deserializeAttachment() }))
  }

  broadcast(msg, except) {
    const s = JSON.stringify(msg)
    for (const { ws } of this.peers()) if (ws !== except) try { ws.send(s) } catch {}
  }

  async fetch(req) {
    const info = JSON.parse(req.headers.get('x-peer'))
    const others = this.peers().map((p) => p.peer)
    if (others.length >= 50) return new Response('Room is full', { status: 429 })
    const peer = { id: crypto.randomUUID().slice(0, 8), uid: info.uid, name: info.name, edit: info.edit, color: COLORS[others.length % COLORS.length] }
    const pair = new WebSocketPair()
    // Hibernation API: the object sleeps between messages, so idle rooms cost nothing.
    this.ctx.acceptWebSocket(pair[1])
    pair[1].serializeAttachment(peer)
    pair[1].send(JSON.stringify({ t: 'hello', you: peer, peers: others }))
    this.broadcast({ t: 'join', peer }, pair[1])
    return new Response(null, { status: 101, webSocket: pair[0] })
  }

  webSocketMessage(ws, data) {
    if (typeof data !== 'string' || data.length > MAX_MESSAGE) return
    let msg
    try { msg = JSON.parse(data) } catch { return }
    const out = relayable(msg, ws.deserializeAttachment())
    if (out) this.broadcast(out, ws)
  }

  webSocketClose(ws) {
    this.broadcast({ t: 'leave', id: ws.deserializeAttachment().id }, ws)
  }

  webSocketError(ws) {
    this.webSocketClose(ws)
  }
}
