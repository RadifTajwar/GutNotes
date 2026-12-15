import { useEffect, useLayoutEffect, useRef, useState } from 'react'
import { STICKER_PACKS } from '../lib/gallery'
import type { ImageItem, Page, StickyNote, Stroke, TapeItem, TextBox } from '../lib/types'
import { drawStroke } from '../lib/ink'
import { renderPage } from '../lib/render'

// ---------- tape ----------
export const TAPE_COLORS = ['#f2c14e', '#7cc6fe', '#f49cbb', '#9be29b', '#c9b6f2']

export function TapeLayer(props: {
  tapes: TapeItem[]
  zoom: number
  revealed: Set<string>
  /** When false, tape lets pointer events through to the drawing tools. */
  interactive: boolean
  onTap: (id: string) => void
}) {
  return (
    <>
      {props.tapes.map((t) => (
        <div
          key={t.id}
          className={`tape ${props.revealed.has(t.id) ? 'revealed' : ''} ${props.interactive ? 'live' : ''}`}
          style={{ left: t.x * props.zoom, top: t.y * props.zoom, width: t.w * props.zoom, height: t.h * props.zoom, background: t.color }}
          title={props.revealed.has(t.id) ? 'Tap to cover again' : 'Tap to reveal'}
          onPointerDown={(e) => {
            if (!props.interactive) return
            e.stopPropagation()
            e.preventDefault()
            props.onTap(t.id)
          }}
        />
      ))}
    </>
  )
}

// ---------- sticky notes ----------
export const STICKY_COLORS = ['#fff3a3', '#ffd1dc', '#c8f2d0', '#cfe6ff', '#ffdcb3']

export function StickyLayer(props: {
  notes: StickyNote[]
  zoom: number
  readOnly: boolean
  /** Live change while dragging (not saved as an undo step). */
  onLive: (n: StickyNote) => void
  /** Finished change: saved and undoable. */
  onCommit: (n: StickyNote | null, id: string) => void
}) {
  const { zoom } = props
  return (
    <>
      {props.notes.map((n) => (
        <Sticky key={n.id} n={n} zoom={zoom} readOnly={props.readOnly} onLive={props.onLive} onCommit={props.onCommit} />
      ))}
    </>
  )
}

function Sticky({ n, zoom, readOnly, onLive, onCommit }: { n: StickyNote; zoom: number; readOnly: boolean; onLive: (n: StickyNote) => void; onCommit: (n: StickyNote | null, id: string) => void }) {
  const drag = useRef<{ x: number; y: number; base: StickyNote; mode: 'move' | 'size' } | null>(null)
  const [text, setText] = useState(n.text)
  useEffect(() => setText(n.text), [n.text])
  const start = (e: React.PointerEvent, mode: 'move' | 'size') => {
    if (readOnly) return
    e.stopPropagation()
    e.preventDefault()
    ;(e.target as HTMLElement).setPointerCapture(e.pointerId)
    drag.current = { x: e.clientX, y: e.clientY, base: n, mode }
  }
  const move = (e: React.PointerEvent) => {
    const d = drag.current
    if (!d) return
    const dx = (e.clientX - d.x) / zoom
    const dy = (e.clientY - d.y) / zoom
    onLive(d.mode === 'move' ? { ...d.base, x: d.base.x + dx, y: d.base.y + dy } : { ...d.base, w: Math.max(120, d.base.w + dx), h: Math.max(90, d.base.h + dy) })
  }
  const end = () => {
    if (!drag.current) return
    drag.current = null
    onCommit(n, n.id)
  }
  return (
    <div
      className="sticky"
      style={{ left: n.x * zoom, top: n.y * zoom, width: n.w * zoom, height: n.h * zoom, background: n.color, transform: `rotate(${n.rotation}deg)`, fontSize: 16 * zoom }}
      onPointerDown={(e) => e.stopPropagation()}
    >
      <div className="sticky-bar" onPointerDown={(e) => start(e, 'move')} onPointerMove={move} onPointerUp={end} onPointerCancel={end}>
        {!readOnly && (
          <>
            {STICKY_COLORS.map((c) => (
              <button key={c} aria-label={`Note colour ${c}`} style={{ background: c }} onPointerDown={(e) => e.stopPropagation()} onClick={() => onCommit({ ...n, color: c }, n.id)} />
            ))}
            <span className="spacer" />
            <button aria-label="Rotate note" onPointerDown={(e) => e.stopPropagation()} onClick={() => onCommit({ ...n, rotation: n.rotation >= 6 ? -6 : n.rotation + 3 }, n.id)}>
              ↻
            </button>
            <button aria-label="Delete note" onPointerDown={(e) => e.stopPropagation()} onClick={() => onCommit(null, n.id)}>
              ×
            </button>
          </>
        )}
      </div>
      <textarea
        aria-label="Sticky note text"
        value={text}
        readOnly={readOnly}
        placeholder="Write a note…"
        onChange={(e) => setText(e.target.value)}
        onBlur={() => text !== n.text && onCommit({ ...n, text }, n.id)}
      />
      {!readOnly && <div className="sticky-size" onPointerDown={(e) => start(e, 'size')} onPointerMove={move} onPointerUp={end} onPointerCancel={end} />}
    </div>
  )
}

// ---------- ruler ----------
export interface RulerState {
  /** Centre in client (screen) coordinates. */
  cx: number
  cy: number
  /** Degrees. */
  angle: number
}
export const RULER_W = 640
export const RULER_H = 64

/** The ruler's drawing edge: a point on it and its direction. */
function rulerEdge(r: RulerState) {
  const a = (r.angle * Math.PI) / 180
  const dir = [Math.cos(a), Math.sin(a)]
  const nrm = [-dir[1], dir[0]]
  return { p: [r.cx - (nrm[0] * RULER_H) / 2, r.cy - (nrm[1] * RULER_H) / 2], dir, nrm }
}

/** Distance from a screen point to the ruler edge, on the ruler's outer side. */
export function nearRuler(r: RulerState, x: number, y: number) {
  const { p, nrm } = rulerEdge(r)
  const d = (x - p[0]) * nrm[0] + (y - p[1]) * nrm[1]
  return d < 6 && d > -40
}

/** Moves a screen point onto the ruler edge. */
export function snapToRuler(r: RulerState, x: number, y: number): [number, number] {
  const { p, dir } = rulerEdge(r)
  const t = (x - p[0]) * dir[0] + (y - p[1]) * dir[1]
  return [p[0] + dir[0] * t, p[1] + dir[1] * t]
}

export function Ruler({ r, onChange, onClose }: { r: RulerState; onChange: (r: RulerState) => void; onClose: () => void }) {
  const drag = useRef<{ mode: 'move' | 'rotate'; x: number; y: number; base: RulerState } | null>(null)
  const down = (e: React.PointerEvent, mode: 'move' | 'rotate') => {
    e.stopPropagation()
    e.preventDefault()
    ;(e.currentTarget as HTMLElement).setPointerCapture(e.pointerId)
    drag.current = { mode, x: e.clientX, y: e.clientY, base: r }
  }
  const move = (e: React.PointerEvent) => {
    const d = drag.current
    if (!d) return
    if (d.mode === 'move') onChange({ ...d.base, cx: d.base.cx + e.clientX - d.x, cy: d.base.cy + e.clientY - d.y })
    else {
      let angle = (Math.atan2(e.clientY - d.base.cy, e.clientX - d.base.cx) * 180) / Math.PI
      // Snap to every 15° when close, like a protractor.
      const near = Math.round(angle / 15) * 15
      if (Math.abs(angle - near) < 3) angle = near
      onChange({ ...d.base, angle })
    }
  }
  const up = () => (drag.current = null)
  return (
    <div
      className="ruler"
      style={{ left: r.cx - RULER_W / 2, top: r.cy - RULER_H / 2, width: RULER_W, height: RULER_H, transform: `rotate(${r.angle}deg)` }}
      onPointerDown={(e) => down(e, 'move')}
      onPointerMove={move}
      onPointerUp={up}
      onPointerCancel={up}
      onWheel={(e) => onChange({ ...r, angle: r.angle + (e.deltaY > 0 ? 1 : -1) })}
    >
      <span className="ruler-angle">{Math.round(((r.angle % 360) + 360) % 360)}°</span>
      <button className="ruler-rotate" aria-label="Rotate ruler" onPointerDown={(e) => down(e, 'rotate')} onPointerMove={move} onPointerUp={up}>
        ⟳
      </button>
      <button className="ruler-close" aria-label="Hide ruler" onPointerDown={(e) => e.stopPropagation()} onClick={onClose}>
        ×
      </button>
    </div>
  )
}

// ---------- zoom window ----------
export interface ZoomBox {
  pageId: string
  x: number
  y: number
  w: number
  h: number
}

/**
 * Write big in a strip at the bottom; the ink lands small on the page inside
 * the box. Writing near the right edge moves the box along, then down a line.
 */
export function ZoomWindow(props: {
  page: Page
  base: HTMLCanvasElement | null
  box: ZoomBox
  onBox: (b: ZoomBox) => void
  makeStroke: (x: number, y: number, pressure: number, pointerType: string) => Stroke
  onStroke: (s: Stroke) => void
  onClose: () => void
}) {
  const { box, page } = props
  const wrap = useRef<HTMLDivElement>(null)
  const bg = useRef<HTMLCanvasElement>(null)
  const live = useRef<HTMLCanvasElement>(null)
  const cur = useRef<Stroke | null>(null)
  const maxX = useRef(0)
  const [size, setSize] = useState({ w: 800, h: 220 })
  useLayoutEffect(() => {
    const el = wrap.current
    if (!el) return
    const ro = new ResizeObserver(() => setSize({ w: el.clientWidth, h: el.clientHeight }))
    ro.observe(el)
    return () => ro.disconnect()
  }, [])
  const scale = size.w / box.w
  const dpr = window.devicePixelRatio || 1
  // Keep the box's shape in step with the panel's.
  useEffect(() => {
    const h = box.w * (size.h / size.w)
    if (Math.abs(h - box.h) > 0.5) props.onBox({ ...box, h })
  })
  useEffect(() => {
    const id = requestAnimationFrame(() => {
      const c = bg.current
      if (!c) return
      c.width = size.w * dpr
      c.height = size.h * dpr
      const ctx = c.getContext('2d')!
      ctx.fillStyle = '#fff'
      ctx.fillRect(0, 0, c.width, c.height)
      const b = props.base
      if (b && b.width) {
        const s = b.width / (page.w ?? 794)
        ctx.drawImage(b, box.x * s, box.y * s, box.w * s, box.h * s, 0, 0, c.width, c.height)
      }
    })
    return () => cancelAnimationFrame(id)
  })
  const toPage = (e: React.PointerEvent): [number, number] => {
    const r = live.current!.getBoundingClientRect()
    return [box.x + (e.clientX - r.left) / scale, box.y + (e.clientY - r.top) / scale]
  }
  const paint = () => {
    const c = live.current
    if (!c) return
    c.width = size.w * dpr
    c.height = size.h * dpr
    const ctx = c.getContext('2d')!
    if (!cur.current) return
    ctx.setTransform(scale * dpr, 0, 0, scale * dpr, -box.x * scale * dpr, -box.y * scale * dpr)
    drawStroke(ctx, cur.current, true)
  }
  const advance = () => {
    const pw = page.w ?? 794
    const step = box.w * 0.6
    if (box.x + step + box.w <= pw - 10) props.onBox({ ...box, x: box.x + step })
    else props.onBox({ ...box, x: 40, y: Math.min((page.h ?? 1123) - box.h, box.y + box.h * 0.8) })
  }
  return (
    <div className="zoom-window" onPointerDown={(e) => e.stopPropagation()}>
      <div className="zw-bar">
        <span className="muted">Zoom window: write here, it lands in the box on the page</span>
        <span className="spacer" />
        <button className="btn" onClick={() => props.onBox({ ...box, x: Math.max(0, box.x - box.w * 0.6) })}>←</button>
        <button className="btn" onClick={advance}>→</button>
        <button className="btn" onClick={() => props.onBox({ ...box, x: 40, y: box.y + box.h * 0.8 })}>New line</button>
        <button className="btn" onClick={props.onClose}>Close</button>
      </div>
      <div className="zw-canvas" ref={wrap}>
        <canvas ref={bg} style={{ width: size.w, height: size.h }} />
        <canvas
          ref={live}
          style={{ width: size.w, height: size.h }}
          onPointerDown={(e) => {
            if (e.pointerType === 'mouse' && e.button !== 0) return
            e.currentTarget.setPointerCapture(e.pointerId)
            const [x, y] = toPage(e)
            cur.current = props.makeStroke(x, y, e.pressure, e.pointerType)
            maxX.current = e.clientX
            paint()
          }}
          onPointerMove={(e) => {
            const s = cur.current
            if (!s) return
            const evs = e.nativeEvent.getCoalescedEvents?.() ?? [e.nativeEvent]
            for (const ev of evs.length ? evs : [e.nativeEvent]) {
              const r = live.current!.getBoundingClientRect()
              s.points.push([box.x + (ev.clientX - r.left) / scale, box.y + (ev.clientY - r.top) / scale, s.pressure ? ev.pressure : 0.5])
            }
            maxX.current = Math.max(maxX.current, e.clientX)
            paint()
          }}
          onPointerUp={() => {
            const s = cur.current
            cur.current = null
            paint()
            if (s && s.points.length) props.onStroke(s)
            const r = live.current!.getBoundingClientRect()
            if (maxX.current > r.left + r.width * 0.82) advance()
          }}
        />
      </div>
    </div>
  )
}

// ---------- elements and stickers ----------
export interface Clip {
  strokes: Stroke[]
  texts: TextBox[]
  images: ImageItem[]
}
interface SavedElement {
  id: string
  name: string
  thumb: string
  clip: Clip
}
const EL_KEY = 'gutnotes.elements'
export const loadElements = (): SavedElement[] => {
  try {
    return JSON.parse(localStorage.getItem(EL_KEY) ?? '[]')
  } catch {
    return []
  }
}
const saveElements = (els: SavedElement[]) => localStorage.setItem(EL_KEY, JSON.stringify(els))

/** Moves a clip so its top-left corner is at 0,0 and returns its size. */
export function normalizeClip(clip: Clip, box: { x: number; y: number; w: number; h: number }): Clip {
  const dx = -box.x
  const dy = -box.y
  return {
    strokes: clip.strokes.map((s) => ({ ...s, points: s.points.map(([x, y, p]) => [x + dx, y + dy, p]) })),
    texts: clip.texts.map((t) => ({ ...t, x: t.x + dx, y: t.y + dy })),
    images: clip.images.map((i) => ({ ...i, x: i.x + dx, y: i.y + dy })),
  }
}

export async function saveElement(clip: Clip, w: number, h: number) {
  const s = 120 / Math.max(w, h, 1)
  const c = await renderPage({ id: 'el', notebookId: '', template: 'blank', paperColor: 'white', w, h, ...clip }, s, { background: false })
  const els = loadElements()
  els.unshift({ id: crypto.randomUUID(), name: `Element ${els.length + 1}`, thumb: c.toDataURL('image/png'), clip })
  saveElements(els.slice(0, 60))
}

export const STICKERS = ['⭐', '✅', '❗', '❓', '💡', '📌', '🔥', '❤️', '👍', '🎯', '📅', '⏰', '📝', '🧠', '🌱', '🎉', '➡️', '⚠️', '☕', '😊']

/** Draws an emoji into a PNG so it works as an image on the page and in exports. */
export function stickerImage(emoji: string) {
  const c = document.createElement('canvas')
  c.width = c.height = 160
  const ctx = c.getContext('2d')!
  ctx.font = '128px "Apple Color Emoji", "Segoe UI Emoji", "Noto Color Emoji", sans-serif'
  ctx.textAlign = 'center'
  ctx.textBaseline = 'middle'
  ctx.fillText(emoji, 80, 88)
  return c.toDataURL('image/png')
}

export function ElementsPanel(props: { onInsertClip: (clip: Clip) => void; onInsertSticker: (src: string) => void; onClose: () => void }) {
  const [els, setEls] = useState(loadElements)
  const [pack, setPack] = useState('Basics')
  return (
    <div className="elements-panel" onPointerDown={(e) => e.stopPropagation()}>
      <div className="ep-head">
        <b>Elements</b>
        <span className="spacer" />
        <button className="icon-btn" aria-label="Close elements" onClick={props.onClose}>
          ×
        </button>
      </div>
      <p className="muted">Your elements. Select something with the lasso and tap “Element” to add it here.</p>
      <div className="ep-grid">
        {els.length === 0 && <span className="muted">None yet.</span>}
        {els.map((el) => (
          <div key={el.id} className="ep-item">
            <button title={el.name} onClick={() => props.onInsertClip(el.clip)}>
              <img src={el.thumb} alt={el.name} />
            </button>
            <button
              className="ep-del"
              aria-label={`Delete ${el.name}`}
              onClick={() => {
                const next = els.filter((x) => x.id !== el.id)
                saveElements(next)
                setEls(next)
              }}
            >
              ×
            </button>
          </div>
        ))}
      </div>
      <p className="muted" style={{ marginTop: 10 }}>Stickers</p>
      <div className="seg small ep-packs">
        {Object.keys(STICKER_PACKS).map((k) => (
          <button key={k} className={pack === k ? 'on' : ''} onClick={() => setPack(k)}>
            {k}
          </button>
        ))}
      </div>
      <div className="ep-grid stickers">
        {(STICKER_PACKS[pack] ?? STICKERS).map((s) => (
          <button key={s} aria-label={`Sticker ${s}`} onClick={() => props.onInsertSticker(stickerImage(s))}>
            {s}
          </button>
        ))}
      </div>
    </div>
  )
}
