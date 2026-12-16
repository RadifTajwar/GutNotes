import { useEffect, useRef, useState } from 'react'
import type { LiveMessage, Peer } from '../../shared/live'
import { api } from './api'

export type { Peer }
export interface RemoteCursor {
  pageId: string
  x: number
  y: number
}
export interface LiveHandlers {
  onInk?: (pageId: string, stroke: unknown) => void
  onErase?: (pageId: string, ids: string[]) => void
  onChanged?: () => void
}

/**
 * Joins a notebook's live room (if the server has a relay configured and the
 * notebook is shared): presence, cursors and ink as it's drawn. Reconnects
 * with backoff. Returns null-ish state when live isn't available. Change
 * `rejoin` to ask for a new ticket, e.g. after the notebook was just shared.
 */
export function useLive(notebookId: string | undefined, token: string | undefined, handlers: LiveHandlers, rejoin = 0) {
  const [peers, setPeers] = useState<Peer[]>([])
  const [cursors, setCursors] = useState<Record<string, RemoteCursor>>({})
  const [me, setMe] = useState<Peer | null>(null)
  const ws = useRef<WebSocket | null>(null)
  const h = useRef(handlers)
  h.current = handlers
  const lastCursor = useRef(0)

  useEffect(() => {
    if (!notebookId) return
    let stopped = false
    let retry = 0
    let timer = 0
    const connect = async () => {
      if (stopped) return
      let t: { enabled: boolean; url?: string; ticket?: string }
      try {
        t = await api('/live/ticket', { method: 'POST', body: { notebookId, token } })
      } catch {
        t = { enabled: false }
        retry = Math.min(retry + 1, 6)
        timer = window.setTimeout(connect, 2000 * 2 ** retry)
        return
      }
      if (!t.enabled || !t.url || stopped) return
      const sock = new WebSocket(`${t.url}?ticket=${encodeURIComponent(t.ticket!)}`)
      ws.current = sock
      sock.onmessage = (e) => {
        let m: LiveMessage
        try {
          m = JSON.parse(e.data as string)
        } catch {
          return
        }
        if (m.t === 'hello') {
          retry = 0
          setMe(m.you)
          setPeers(m.peers)
        } else if (m.t === 'join') setPeers((p) => [...p.filter((x) => x.id !== m.peer.id), m.peer])
        else if (m.t === 'leave') {
          setPeers((p) => p.filter((x) => x.id !== m.id))
          setCursors(({ [m.id]: _gone, ...rest }) => rest)
        } else if (m.t === 'cursor')
          setCursors((c) => {
            if (!m.pageId) {
              const { [m.from]: _gone, ...rest } = c
              return rest
            }
            return { ...c, [m.from]: { pageId: m.pageId, x: m.x, y: m.y } }
          })
        else if (m.t === 'ink') h.current.onInk?.(m.pageId, m.stroke)
        else if (m.t === 'erase') h.current.onErase?.(m.pageId, m.ids)
        else if (m.t === 'changed') h.current.onChanged?.()
      }
      sock.onclose = () => {
        if (ws.current === sock) ws.current = null
        setPeers([])
        setCursors({})
        setMe(null)
        if (stopped) return
        retry = Math.min(retry + 1, 6)
        timer = window.setTimeout(connect, 1000 * 2 ** retry)
      }
    }
    void connect()
    return () => {
      stopped = true
      window.clearTimeout(timer)
      ws.current?.close()
      ws.current = null
    }
  }, [notebookId, token, rejoin])

  const send = (msg: object) => {
    const s = ws.current
    if (s && s.readyState === WebSocket.OPEN) s.send(JSON.stringify(msg))
  }
  return {
    connected: !!me,
    me,
    peers,
    cursors,
    sendCursor(pageId: string | null, x = 0, y = 0) {
      const now = performance.now()
      if (pageId && now - lastCursor.current < 50) return
      lastCursor.current = now
      send({ t: 'cursor', pageId, x: Math.round(x), y: Math.round(y) })
    },
    sendInk: (pageId: string, stroke: unknown) => send({ t: 'ink', pageId, stroke }),
    sendErase: (pageId: string, ids: string[]) => send({ t: 'erase', pageId, ids }),
    sendChanged: () => send({ t: 'changed' }),
  }
}
export type Live = ReturnType<typeof useLive>
