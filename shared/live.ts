/**
 * Live collaboration protocol, shared by the Cloudflare relay
 * (realtime-worker/), the local dev relay (server/devRelay.ts) and the app.
 * A relay only passes small messages between people in the same notebook
 * "room"; it never stores notebooks. Ink is saved through the API as usual.
 */

export const COLORS = ['#e4572e', '#17bebb', '#7768ae', '#f2a541', '#3b8ea5', '#c0392b', '#2e8b57', '#d81b60']
export const MAX_MESSAGE = 256 * 1024

export interface Peer {
  id: string
  uid: string
  name: string
  edit: boolean
  color: string
}

export interface TicketClaims {
  room: string
  name: string
  uid: string
  edit: boolean
  exp: number
}

export type LiveMessage =
  | { t: 'hello'; you: Peer; peers: Peer[] }
  | { t: 'join'; peer: Peer }
  | { t: 'leave'; id: string }
  | { t: 'cursor'; from: string; pageId: string | null; x: number; y: number }
  | { t: 'ink'; from: string; pageId: string; stroke: unknown }
  | { t: 'erase'; from: string; pageId: string; ids: string[] }
  | { t: 'changed'; from: string }

const b64urlToBytes = (s: string) => Uint8Array.from(atob(s.replace(/-/g, '+').replace(/_/g, '/')), (c) => c.charCodeAt(0))

/** Checks a join ticket signed by the API with REALTIME_SECRET. Returns its claims or null. */
export async function verifyTicket(ticket: string | null, secret: string, room: string): Promise<TicketClaims | null> {
  const [body, sig] = String(ticket ?? '').split('.')
  if (!body || !sig) return null
  try {
    const key = await crypto.subtle.importKey('raw', new TextEncoder().encode(secret), { name: 'HMAC', hash: 'SHA-256' }, false, ['verify'])
    if (!(await crypto.subtle.verify('HMAC', key, b64urlToBytes(sig), new TextEncoder().encode(body)))) return null
    const claims = JSON.parse(new TextDecoder().decode(b64urlToBytes(body))) as TicketClaims
    return claims.room === room && claims.exp > Date.now() ? claims : null
  } catch {
    return null
  }
}

/** What a relay forwards. Viewers may share their cursor; only editors may send ink. */
export function relayable(raw: unknown, peer: Peer): LiveMessage | null {
  if (!raw || typeof raw !== 'object') return null
  const msg = raw as Record<string, unknown>
  const pageId = typeof msg.pageId === 'string' ? msg.pageId.slice(0, 64) : null
  if (msg.t === 'cursor') return { t: 'cursor', from: peer.id, pageId, x: Number(msg.x) || 0, y: Number(msg.y) || 0 }
  if (!peer.edit) return null
  if (msg.t === 'ink' && pageId && msg.stroke && typeof msg.stroke === 'object') return { t: 'ink', from: peer.id, pageId, stroke: msg.stroke }
  if (msg.t === 'erase' && pageId && Array.isArray(msg.ids)) return { t: 'erase', from: peer.id, pageId, ids: msg.ids.slice(0, 200).map(String) }
  if (msg.t === 'changed') return { t: 'changed', from: peer.id }
  return null
}
