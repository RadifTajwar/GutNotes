import { useEffect, useRef, useState } from 'react'
import { api, ApiError } from '../lib/api'
import { initAuth, useAuth } from '../lib/auth'
import { shareFiles } from '../lib/filesync'
import { copySharedNotebook } from '../lib/importers'
import { renderPage } from '../lib/render'
import { go } from '../lib/router'
import { pageH, pageW, type Page } from '../lib/types'
import { IconBack, IconComment, Logo } from '../components/Icons'
import { CommentPins, CommentPrompt, CommentsPanel, LiveCursors, LivePeers, useComments } from './Sharing'
import { useLive, type Live } from '../lib/live'
import { drawStroke, hitsStroke } from '../lib/ink'
import { newId } from '../lib/id'
import type { Stroke } from '../lib/types'

interface SharedNotebook {
  notebook: { id: string; title: string; cover?: string }
  fileKeys: Record<string, string>
  pages: Page[]
  ownerName: string
  allowCopy: boolean
  allowComments: boolean
  allowEdit: boolean
  live: boolean
  isOwner: boolean
  signedIn: boolean
}

/** One page drawn to a canvas when it scrolls into view. */
type DrawMode = 'off' | 'pen' | 'erase'
const INKS = ['#1d1d1f', '#1f5fd6', '#d63a2f', '#1f8a4c']

/** Lets people with an edit link write on a page with a simple pen, or erase strokes. */
function DrawLayer(props: { page: Page; zoom: number; mode: DrawMode; color: string; live: Live; onStroke: (s: Stroke) => void; onErase: (ids: string[]) => void }) {
  const ref = useRef<HTMLCanvasElement>(null)
  const pts = useRef<[number, number, number][] | null>(null)
  const { page, zoom, mode } = props
  const pos = (e: React.PointerEvent) => {
    const r = e.currentTarget.getBoundingClientRect()
    return [(e.clientX - r.left) / zoom, (e.clientY - r.top) / zoom] as const
  }
  const stroke = (points: [number, number, number][]): Stroke => ({ id: newId(), tool: 'pen', color: props.color, size: 2.5, pressure: false, points, t: Date.now() })
  const redraw = () => {
    const c = ref.current
    if (!c) return
    const dpr = window.devicePixelRatio || 1
    c.width = c.clientWidth * dpr
    c.height = c.clientHeight * dpr
    const ctx = c.getContext('2d')!
    ctx.setTransform(zoom * dpr, 0, 0, zoom * dpr, 0, 0)
    if (pts.current) drawStroke(ctx, stroke(pts.current), true)
  }
  const erase = (x: number, y: number) => {
    const ids = page.strokes.filter((s) => hitsStroke(s, x, y, 8 / zoom + 4)).map((s) => s.id)
    if (ids.length) props.onErase(ids)
  }
  return (
    <canvas
      ref={ref}
      className={`shared-draw ${mode === 'erase' ? 'erase' : ''}`}
      style={{ width: '100%', height: '100%', pointerEvents: mode === 'off' ? 'none' : 'auto' }}
      onPointerDown={(e) => {
        if (mode === 'off' || e.button !== 0) return
        e.currentTarget.setPointerCapture(e.pointerId)
        const [x, y] = pos(e)
        if (mode === 'erase') return erase(x, y)
        pts.current = [[x, y, 0.5]]
      }}
      onPointerMove={(e) => {
        const [x, y] = pos(e)
        props.live.sendCursor(page.id, x, y)
        if (mode === 'erase' && e.buttons) return erase(x, y)
        if (!pts.current) return
        pts.current.push([x, y, 0.5])
        redraw()
      }}
      onPointerUp={() => {
        const p = pts.current
        pts.current = null
        redraw()
        if (p && p.length) props.onStroke(stroke(p.length === 1 ? [p[0], [p[0][0] + 0.1, p[0][1] + 0.1, 0.5]] : p))
      }}
      onPointerLeave={() => props.live.sendCursor(null)}
    />
  )
}

function SharedPage({ page, width, children, onCursor }: { page: Page; width: number; children?: React.ReactNode; onCursor?: (x: number, y: number) => void }) {
  const ref = useRef<HTMLCanvasElement>(null)
  const zoom = width / pageW(page)
  useEffect(() => {
    const el = ref.current
    if (!el) return
    let done = false
    const io = new IntersectionObserver(
      async ([e]) => {
        if (!e.isIntersecting || done) return
        done = true
        const c = await renderPage(page, zoom * (window.devicePixelRatio || 1))
        el.width = c.width
        el.height = c.height
        el.getContext('2d')!.drawImage(c, 0, 0)
      },
      { rootMargin: '400px' },
    )
    io.observe(el)
    return () => io.disconnect()
  }, [page, zoom])
  return (
    <div
      className="shared-page"
      data-page={page.id}
      style={{ width, height: pageH(page) * zoom }}
      onPointerMove={(e) => {
        if (!onCursor || e.pointerType === 'touch') return
        const r = e.currentTarget.getBoundingClientRect()
        onCursor((e.clientX - r.left) / zoom, (e.clientY - r.top) / zoom)
      }}
    >
      <canvas ref={ref} style={{ width: '100%', height: '100%' }} />
      {children}
    </div>
  )
}

/** Read-only view of a notebook opened from a share link. Works without an account. */
export function SharedView({ token }: { token: string }) {
  const auth = useAuth()
  const [data, setData] = useState<SharedNotebook | null>(null)
  const [error, setError] = useState('')
  const [width, setWidth] = useState(() => Math.min(900, window.innerWidth - 32))
  const [commentsOpen, setCommentsOpen] = useState(false)
  const [placing, setPlacing] = useState(false)
  const [active, setActive] = useState<string | null>(null)
  const [copying, setCopying] = useState(false)
  const [draftAt, setDraftAt] = useState<{ pageId: string; x: number; y: number } | null>(null)
  const [mode, setMode] = useState<DrawMode>('off')
  const [ink, setInk] = useState(INKS[0])
  const refetchTimer = useRef(0)
  const changePage = (pageId: string, fn: (p: Page) => Page) =>
    setData((d) => (d ? { ...d, pages: d.pages.map((p) => (p.id === pageId ? fn(p) : p)) } : d))
  const refetch = () => {
    window.clearTimeout(refetchTimer.current)
    refetchTimer.current = window.setTimeout(() => {
      api<SharedNotebook>(`/share/${encodeURIComponent(token)}`)
        .then((fresh) => setData(fresh))
        .catch(() => {})
    }, 400)
  }
  const live = useLive(data?.notebook.id, token, {
    onInk: (pageId, st) => {
      const stroke = st as Stroke
      if (stroke?.id) changePage(pageId, (p) => (p.strokes.some((x) => x.id === stroke.id) ? p : { ...p, strokes: [...p.strokes, stroke] }))
    },
    onErase: (pageId, ids) => changePage(pageId, (p) => ({ ...p, strokes: p.strokes.filter((x) => !ids.includes(x.id)) })),
    onChanged: refetch,
  })
  // Without a live relay, look for the owner's changes every few seconds.
  useEffect(() => {
    if (!data || live.connected) return
    const t = window.setInterval(() => document.visibilityState === 'visible' && refetch(), 8000)
    return () => window.clearInterval(t)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [!!data, live.connected])
  const addStroke = (pageId: string, stroke: Stroke) => {
    changePage(pageId, (p) => ({ ...p, strokes: [...p.strokes, stroke] }))
    live.sendInk(pageId, stroke)
    api(`/share/${encodeURIComponent(token)}/edit`, { method: 'POST', body: { pageId, add: [stroke] } })
      .then(() => live.sendChanged())
      .catch((e: ApiError) => setError(e.message))
  }
  const eraseStrokes = (pageId: string, ids: string[]) => {
    changePage(pageId, (p) => ({ ...p, strokes: p.strokes.filter((x) => !ids.includes(x.id)) }))
    live.sendErase(pageId, ids)
    api(`/share/${encodeURIComponent(token)}/edit`, { method: 'POST', body: { pageId, remove: ids } })
      .then(() => live.sendChanged())
      .catch((e: ApiError) => setError(e.message))
  }
  const comments = useComments(data?.notebook.id, token)

  useEffect(() => void initAuth(), [])
  useEffect(() => {
    api<SharedNotebook>(`/share/${encodeURIComponent(token)}`)
      .then(setData)
      .catch((e: ApiError) => setError(e.message))
  }, [token, auth.status])
  useEffect(() => (data ? shareFiles(token, data.fileKeys) : undefined), [token, data])
  useEffect(() => {
    const on = () => setWidth(Math.min(900, window.innerWidth - (commentsOpen ? 360 : 32)))
    on()
    window.addEventListener('resize', on)
    return () => window.removeEventListener('resize', on)
  }, [commentsOpen])

  const copy = async () => {
    if (!data) return
    setCopying(true)
    try {
      const nb = await copySharedNotebook(data.notebook.title, data.pages)
      go.notebook(nb.id)
    } catch (e) {
      setError(`Could not copy: ${(e as Error).message}`)
      setCopying(false)
    }
  }
  const jump = (pageId: string) => document.querySelector(`[data-page="${pageId}"]`)?.scrollIntoView({ behavior: 'smooth', block: 'start' })
  const openCount = comments.comments.filter((c) => !c.parentId && !c.resolved).length

  if (error && !data)
    return (
      <div className="shared-empty">
        <Logo width={40} height={40} />
        <h1>Can't open this notebook</h1>
        <p>{error}</p>
        <button className="btn primary" onClick={() => go.library()}>
          Go to GutNotes
        </button>
      </div>
    )
  if (!data) return <div className="splash" />

  const signedIn = auth.status === 'signedIn'
  const canDraw = data.allowEdit && signedIn
  return (
    <div className="shared">
      <header className="ed-header">
        <button className="icon-btn" aria-label="Back to library" onClick={() => go.library()}>
          <IconBack />
        </button>
        <div className="shared-title">
          <strong>{data.notebook.title}</strong>
          <span className="muted">
            Shared by {data.isOwner ? 'you' : data.ownerName} · {data.allowEdit ? (signedIn ? 'you can write on it' : 'sign in to write on it') : 'view only'}
          </span>
        </div>
        <div className="spacer" />
        <LivePeers live={live} />
        {canDraw && (
          <div className="seg small" role="group" aria-label="Write on the notebook">
            <button className={mode === 'off' ? 'on' : ''} onClick={() => setMode('off')}>View</button>
            <button className={mode === 'pen' ? 'on' : ''} onClick={() => setMode('pen')}>Pen</button>
            <button className={mode === 'erase' ? 'on' : ''} onClick={() => setMode('erase')}>Eraser</button>
          </div>
        )}
        {canDraw && mode === 'pen' &&
          INKS.map((c) => (
            <button key={c} className={`swatch ${ink === c ? 'on' : ''}`} aria-label={`Ink ${c}`} style={{ background: c }} onClick={() => setInk(c)} />
          ))}
        <button className={`icon-btn ${commentsOpen ? 'on' : ''}`} aria-label="Comments" onClick={() => (setCommentsOpen((v) => !v), setPlacing(false))}>
          <IconComment />
          {openCount > 0 && <span className="badge">{openCount}</span>}
        </button>
        {data.allowCopy && signedIn && !data.isOwner && (
          <button className="btn primary" disabled={copying} onClick={() => void copy()}>
            {copying ? 'Copying…' : 'Copy to my library'}
          </button>
        )}
        {!signedIn && (
          <button className="btn" onClick={() => go.library()}>
            Sign in
          </button>
        )}
      </header>
      {error && <p className="error-text" style={{ textAlign: 'center' }}>{error}</p>}
      <div className="shared-body">
        <div className="shared-pages">
          {data.pages.map((p) => (
            <SharedPage key={p.id} page={p} width={width} onCursor={(x, y) => live.sendCursor(p.id, x, y)}>
              {canDraw && (
                <DrawLayer
                  page={p}
                  zoom={width / pageW(p)}
                  mode={placing ? 'off' : mode}
                  color={ink}
                  live={live}
                  onStroke={(st) => addStroke(p.id, st)}
                  onErase={(ids) => eraseStrokes(p.id, ids)}
                />
              )}
              <LiveCursors pageId={p.id} live={live} zoom={width / pageW(p)} />
              <CommentPins
                pageId={p.id}
                comments={commentsOpen || placing ? comments.comments : []}
                zoom={width / pageW(p)}
                placing={placing}
                active={active}
                onOpen={(id) => (setActive(id), setCommentsOpen(true))}
                onPlace={(x, y) => {
                  setPlacing(false)
                  setDraftAt({ pageId: p.id, x, y })
                }}
              />
            </SharedPage>
          ))}
          {!data.pages.length && <p className="muted">This notebook has no pages yet.</p>}
        </div>
        {commentsOpen && (
          <CommentsPanel
            api={comments}
            pageIds={data.pages.map((p) => p.id)}
            placing={placing}
            onPlace={() => setPlacing((v) => !v)}
            active={active}
            onActive={setActive}
            onJump={jump}
            onClose={() => (setCommentsOpen(false), setPlacing(false))}
          />
        )}
      </div>
      {draftAt && (
        <CommentPrompt
          onClose={() => setDraftAt(null)}
          onSubmit={(text) => void comments.add({ ...draftAt, text }).catch((e: Error) => setError(e.message))}
        />
      )}
    </div>
  )
}
