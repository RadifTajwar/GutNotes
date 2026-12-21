import { useCallback, useEffect, useRef, useState } from 'react'
import { activateShareUnlock, api, ApiError, saveShareUnlock } from '../lib/api'
import { initAuth, useAuth } from '../lib/auth'
import { shareFiles } from '../lib/filesync'
import { copySharedNotebook } from '../lib/importers'
import { renderPage } from '../lib/render'
import { go } from '../lib/router'
import { pageH, pageW, type Page } from '../lib/types'
import { IconBack, IconComment, IconEraser, IconHand, IconPen, Logo } from '../components/Icons'
import { MiCopy } from '../components/MenuIcons'
import { PHONE, useMedia } from '../lib/media'
import { CommentPins, CommentPrompt, CommentsPanel, LiveCursors, LivePeers, useComments } from './Sharing'
import { useLive, type Live } from '../lib/live'
import { drawStroke, hitsStroke } from '../lib/ink'
import { newId } from '../lib/id'
import type { Stroke } from '../lib/types'
import { isStylusTouch, PalmGuard, suppressPressAndHold } from '../lib/palm'
import { StrokeInput, type InkPoint } from '../lib/penstroke'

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
function DrawLayer(props: {
  page: Page
  zoom: number
  mode: DrawMode
  color: string
  live: Live
  palm: PalmGuard
  /** A pen has been used here: fingers scroll the page instead of drawing. */
  penOnly: boolean
  onPen: () => void
  onStroke: (s: Stroke) => void
  onErase: (ids: string[]) => void
}) {
  const ref = useRef<HTMLCanvasElement>(null)
  const input = useRef(new StrokeInput())
  const { page, zoom, mode, palm } = props
  const pos = (e: React.PointerEvent) => {
    const r = e.currentTarget.getBoundingClientRect()
    return [(e.clientX - r.left) / zoom, (e.clientY - r.top) / zoom] as const
  }
  const pressured = useRef(false)
  const stroke = (points: [number, number, number][]): Stroke => ({ id: newId(), tool: 'pen', color: props.color, size: 2.5, pressure: pressured.current, points, t: Date.now() })
  const pressure = (e: React.PointerEvent) => (e.pointerType === 'pen' && e.pressure > 0 ? e.pressure : 0.5)
  const save = (p: InkPoint[]) => props.onStroke(stroke(p.length === 1 ? [p[0], [p[0][0] + 0.1, p[0][1] + 0.1, p[0][2]]] : p))
  const capture = (e: React.PointerEvent) => {
    try {
      e.currentTarget.setPointerCapture(e.pointerId)
    } catch {
      // The pointer is already gone (Safari cancelled it); the stroke still counts.
    }
  }
  const redraw = () => {
    const c = ref.current
    if (!c) return
    const dpr = window.devicePixelRatio || 1
    c.width = c.clientWidth * dpr
    c.height = c.clientHeight * dpr
    const ctx = c.getContext('2d')!
    ctx.setTransform(zoom * dpr, 0, 0, zoom * dpr, 0, 0)
    if (input.current.pts) drawStroke(ctx, stroke(input.current.pts), true)
  }
  const erase = (x: number, y: number) => {
    const ids = page.strokes.filter((s) => hitsStroke(s, x, y, 8 / zoom + 4)).map((s) => s.id)
    if (ids.length) props.onErase(ids)
  }
  return (
    <canvas
      ref={ref}
      className={`shared-draw ${mode === 'erase' ? 'erase' : ''} ${props.penOnly ? 'pen-only' : ''}`}
      style={{ width: '100%', height: '100%', pointerEvents: mode === 'off' ? 'none' : 'auto' }}
      onPointerDown={(e) => {
        if (mode === 'off' || e.button !== 0) return
        // Palm rejection: with a pen in use, the hand on the glass never draws.
        if (palm.down(e) || (e.pointerType === 'touch' && props.penOnly)) return
        if (e.pointerType === 'pen') props.onPen()
        const [x, y] = pos(e)
        const { started, finished } = input.current.down(e, [x, y, pressure(e)], mode !== 'erase')
        if (finished) save(finished)
        if (!started) return
        capture(e)
        if (mode === 'erase') return erase(x, y)
        pressured.current = e.pointerType === 'pen' && e.pressure > 0
        redraw()
      }}
      onPointerMove={(e) => {
        if (palm.move(e)) return
        const [x, y] = pos(e)
        if (e.pointerType !== 'touch') props.live.sendCursor(page.id, x, y)
        if (mode === 'off') return
        if (mode === 'erase') {
          if (input.current.owner === e.pointerId && e.buttons) erase(x, y)
          return
        }
        const r = input.current.move(e, [x, y, pressure(e)])
        if (r === 'started') {
          // Safari lost this stroke's pointerdown: start it here.
          props.onPen()
          capture(e)
          pressured.current = e.pressure > 0
        }
        if (r) redraw()
      }}
      onPointerUp={(e) => {
        if (palm.up(e)) return
        const p = input.current.end(e, false)
        redraw()
        if (p) save(p)
      }}
      onPointerCancel={(e) => {
        if (palm.up(e)) return
        // A cancelled pen stroke is kept (iPad Safari cancels fast Pencil strokes); a cancelled touch is dropped.
        const p = input.current.end(e, true)
        redraw()
        if (p) save(p)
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
    let stale = false
    const io = new IntersectionObserver(
      async ([e]) => {
        if (!e.isIntersecting || done) return
        done = true
        const c = await renderPage(page, zoom * (window.devicePixelRatio || 1))
        // A newer copy of the page (more ink) may have finished drawing first; don't paint over it.
        if (stale) return
        el.width = c.width
        el.height = c.height
        el.getContext('2d')!.drawImage(c, 0, 0)
      },
      { rootMargin: '400px' },
    )
    io.observe(el)
    return () => {
      stale = true
      io.disconnect()
    }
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

/** Page width for the shared view: the screen less margins, and less the comments panel when it sits beside the pages. */
function pageFit(vw: number, commentsOpen: boolean) {
  if (vw < 640) return Math.max(200, vw - 24)
  const side = commentsOpen && vw >= 1024 ? 408 : 48
  return Math.max(280, Math.min(900, vw - side))
}

/** Read-only view of a notebook opened from a share link. Works without an account. */
export function SharedView({ token }: { token: string }) {
  const auth = useAuth()
  const [data, setData] = useState<SharedNotebook | null>(null)
  const [error, setError] = useState('')
  const [needPass, setNeedPass] = useState(false)
  const [reload, setReload] = useState(0)
  const phone = useMedia(PHONE)
  const [width, setWidth] = useState(() => pageFit(window.innerWidth, false))
  const [commentsOpen, setCommentsOpen] = useState(false)
  const [placing, setPlacing] = useState(false)
  const [active, setActive] = useState<string | null>(null)
  const [copying, setCopying] = useState(false)
  const [draftAt, setDraftAt] = useState<{ pageId: string; x: number; y: number } | null>(null)
  const [mode, setMode] = useState<DrawMode>('off')
  const [ink, setInk] = useState(INKS[0])
  const refetchTimer = useRef(0)
  const [palm] = useState(() => new PalmGuard())
  const [penOnly, setPenOnly] = useState(false)
  const changePage = (pageId: string, fn: (p: Page) => Page) =>
    setData((d) => (d ? { ...d, pages: d.pages.map((p) => (p.id === pageId ? fn(p) : p)) } : d))
  /**
   * Ink added or erased here or live by others in the last moments, which the
   * server copy may not show yet (the save is still on its way). Reloading
   * keeps it, so strokes don't vanish while two people write at once.
   */
  const recent = useRef({ adds: new Map<string, { pageId: string; stroke: Stroke; at: number }>(), erases: new Map<string, number>() })
  const noteAdd = (pageId: string, stroke: Stroke) => recent.current.adds.set(stroke.id, { pageId, stroke, at: Date.now() })
  const noteErase = (ids: string[]) => {
    for (const id of ids) {
      recent.current.adds.delete(id)
      recent.current.erases.set(id, Date.now())
    }
  }
  const withRecent = (fresh: SharedNotebook): SharedNotebook => {
    const now = Date.now()
    const { adds, erases } = recent.current
    for (const [id, a] of adds) if (now - a.at > 30_000) adds.delete(id)
    for (const [id, at] of erases) if (now - at > 30_000) erases.delete(id)
    return {
      ...fresh,
      pages: fresh.pages.map((p) => {
        const have = new Set(p.strokes.map((x) => x.id))
        const gone = new Set(p.removedStrokeIds ?? [])
        const extra = [...adds.values()].filter((a) => a.pageId === p.id && !have.has(a.stroke.id) && !gone.has(a.stroke.id)).map((a) => a.stroke)
        const strokes = p.strokes.filter((x) => !erases.has(x.id))
        return extra.length || strokes.length !== p.strokes.length ? { ...p, strokes: [...strokes, ...extra] } : p
      }),
    }
  }
  const refetch = () => {
    window.clearTimeout(refetchTimer.current)
    refetchTimer.current = window.setTimeout(() => {
      api<SharedNotebook>(`/share/${encodeURIComponent(token)}`)
        .then((fresh) => setData(withRecent(fresh)))
        .catch(() => {})
    }, 400)
  }
  // No text selection, callout or context menu from pressing and holding on a page. Fingers still scroll.
  const unhold = useRef<(() => void) | null>(null)
  const pagesEl = useCallback((el: HTMLDivElement | null) => {
    unhold.current?.()
    unhold.current = el ? suppressPressAndHold(el, (e) => !isStylusTouch(e)) : null
  }, [])
  const live = useLive(data?.notebook.id, token, {
    onInk: (pageId, st) => {
      const stroke = st as Stroke
      if (!stroke?.id) return
      noteAdd(pageId, stroke)
      changePage(pageId, (p) => (p.strokes.some((x) => x.id === stroke.id) ? p : { ...p, strokes: [...p.strokes, stroke] }))
    },
    onErase: (pageId, ids) => {
      noteErase(ids)
      changePage(pageId, (p) => ({ ...p, strokes: p.strokes.filter((x) => !ids.includes(x.id)) }))
    },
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
    noteAdd(pageId, stroke)
    changePage(pageId, (p) => ({ ...p, strokes: [...p.strokes, stroke] }))
    live.sendInk(pageId, stroke)
    api(`/share/${encodeURIComponent(token)}/edit`, { method: 'POST', body: { pageId, add: [stroke] } })
      .then(() => live.sendChanged())
      .catch((e: ApiError) => setError(e.message))
  }
  const eraseStrokes = (pageId: string, ids: string[]) => {
    noteErase(ids)
    changePage(pageId, (p) => ({ ...p, strokes: p.strokes.filter((x) => !ids.includes(x.id)) }))
    live.sendErase(pageId, ids)
    api(`/share/${encodeURIComponent(token)}/edit`, { method: 'POST', body: { pageId, remove: ids } })
      .then(() => live.sendChanged())
      .catch((e: ApiError) => setError(e.message))
  }
  const comments = useComments(data?.notebook.id, token)

  useEffect(() => void initAuth(), [])
  useEffect(() => {
    activateShareUnlock(token)
    api<SharedNotebook>(`/share/${encodeURIComponent(token)}`)
      .then((d) => (setNeedPass(false), setData(d)))
      .catch((e: ApiError) => (e.needPasscode ? setNeedPass(true) : setError(e.message)))
  }, [token, auth.status, reload])
  useEffect(() => () => activateShareUnlock(null), [])
  useEffect(() => (data ? shareFiles(token, data.fileKeys) : undefined), [token, data])
  useEffect(() => {
    const on = () => setWidth(pageFit(window.innerWidth, commentsOpen))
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

  if (needPass && !data)
    return (
      <PasscodeGate
        token={token}
        onUnlocked={(key) => {
          saveShareUnlock(token, key)
          setReload((n) => n + 1)
        }}
      />
    )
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
    <div className={`shared ${canDraw ? 'can-draw' : ''} ${commentsOpen ? 'comments-open' : ''}`}>
      <header className="ed-header shared-header">
        <button className="icon-btn" aria-label="Back to library" onClick={() => go.library()}>
          <IconBack />
        </button>
        <div className="shared-title">
          <strong title={data.notebook.title}>{data.notebook.title}</strong>
          <span className="shared-sub">
            <span className={`shared-access ${data.allowEdit ? 'edit' : ''}`}>
              {data.allowEdit ? (signedIn ? 'Can edit' : 'Sign in to edit') : 'View only'}
            </span>
            <span className="shared-owner">Shared by {data.isOwner ? 'you' : data.ownerName}</span>
          </span>
        </div>
        <LivePeers live={live} />
        <button className={`icon-btn ${commentsOpen ? 'on' : ''}`} aria-label="Comments" title="Comments" onClick={() => (setCommentsOpen((v) => !v), setPlacing(false))}>
          <IconComment />
          {openCount > 0 && <span className="badge">{openCount}</span>}
        </button>
        {data.allowCopy && signedIn && !data.isOwner && (
          <button className="btn primary shared-copy" disabled={copying} onClick={() => void copy()} aria-label="Copy to my library" title="Copy to my library">
            <MiCopy />
            <span>{copying ? 'Copying…' : phone ? 'Copy' : 'Copy to my library'}</span>
          </button>
        )}
        {!signedIn && (
          <button className="btn primary shared-signin" onClick={() => go.library()}>
            Sign in
          </button>
        )}
      </header>
      {canDraw && (
        <div className="shared-dock" role="toolbar" aria-label="Write on the notebook">
          <div className="shared-modes">
            <button className={mode === 'off' ? 'on' : ''} aria-pressed={mode === 'off'} onClick={() => setMode('off')} title="View and scroll">
              <IconHand width={18} height={18} />
              <span>View</span>
            </button>
            <button className={mode === 'pen' ? 'on' : ''} aria-pressed={mode === 'pen'} onClick={() => setMode('pen')} title="Pen">
              <IconPen width={18} height={18} />
              <span>Pen</span>
            </button>
            <button className={mode === 'erase' ? 'on' : ''} aria-pressed={mode === 'erase'} onClick={() => setMode('erase')} title="Eraser">
              <IconEraser width={18} height={18} />
              <span>Eraser</span>
            </button>
          </div>
          {mode === 'pen' && (
            <div className="shared-inks">
              {INKS.map((c) => (
                <button key={c} className={`shared-ink ${ink === c ? 'on' : ''}`} aria-label={`Ink ${c}`} aria-pressed={ink === c} style={{ ['--sw' as string]: c }} onClick={() => setInk(c)} />
              ))}
            </div>
          )}
        </div>
      )}
      {error && <p className="error-text" style={{ textAlign: 'center' }}>{error}</p>}
      <div className="shared-body">
        <div className="shared-pages" ref={pagesEl}>
          {data.pages.map((p) => (
            <SharedPage key={p.id} page={p} width={width} onCursor={(x, y) => live.sendCursor(p.id, x, y)}>
              {canDraw && (
                <DrawLayer
                  page={p}
                  zoom={width / pageW(p)}
                  mode={placing ? 'off' : mode}
                  color={ink}
                  live={live}
                  palm={palm}
                  penOnly={penOnly}
                  onPen={() => setPenOnly(true)}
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

/** Asks for the passcode the owner put on this link. */
function PasscodeGate({ token, onUnlocked }: { token: string; onUnlocked: (key: string) => void }) {
  const [code, setCode] = useState('')
  const [busy, setBusy] = useState(false)
  const [err, setErr] = useState('')
  const submit = async (e: React.FormEvent) => {
    e.preventDefault()
    if (!code.trim()) return
    setBusy(true)
    setErr('')
    try {
      const r = await api<{ unlock: string }>(`/share/${encodeURIComponent(token)}/unlock`, { method: 'POST', body: { passcode: code } })
      onUnlocked(r.unlock)
    } catch (x) {
      setErr((x as ApiError).message)
      setBusy(false)
    }
  }
  return (
    <form className="shared-empty passcode-gate" onSubmit={(e) => void submit(e)}>
      <Logo width={40} height={40} />
      <h1>This notebook has a passcode</h1>
      <p>Enter the passcode the owner gave you to open it.</p>
      <input className="text-input" type="password" autoFocus autoComplete="off" aria-label="Passcode" placeholder="Passcode" value={code} onChange={(e) => setCode(e.target.value)} />
      {err && <p className="error-text">{err}</p>}
      <button className="btn primary" disabled={busy || !code.trim()}>
        {busy ? 'Checking…' : 'Open'}
      </button>
    </form>
  )
}
