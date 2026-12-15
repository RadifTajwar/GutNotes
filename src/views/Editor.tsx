import { useCallback, useEffect, useLayoutEffect, useRef, useState } from 'react'
import * as store from '../lib/db'
import { go } from '../lib/router'
import { newId } from '../lib/id'
import { drawStroke, hitsStroke } from '../lib/ink'
import { PAPER_COLORS, TEMPLATES } from '../lib/paper'
import { PAGE_W, type Notebook, type Page, type PaperColor, type PaperTemplate, type Point, type Stroke, type Tool } from '../lib/types'
import { PageView, type PageHandle } from './PageView'
import { Menu, Modal } from '../components/Modal'
import { PaperPreview } from '../components/PaperPreview'
import {
  IconBack, IconEraser, IconHand, IconHighlighter, IconMinus, IconPages, IconPen, IconPlus, IconRedo, IconStylus, IconUndo,
} from '../components/Icons'

const PEN_COLORS = ['#1d1d1f', '#1f4fbf', '#c62f2f', '#1f7a4a', '#7a3fb8', '#ffffff']
const HIGHLIGHT_COLORS = ['#ffd84d', '#8ef08a', '#ff9ad5', '#8fd3ff', '#ffb35c']
const SIZES = {
  pen: [2, 3.5, 6],
  highlighter: [12, 20, 30],
  eraser: [6, 14, 28],
}
const MIN_ZOOM = 0.35
const MAX_ZOOM = 4
const PAGE_GAP = 28

type Action =
  | { kind: 'add'; pageId: string; stroke: Stroke }
  | { kind: 'erase'; items: { pageId: string; stroke: Stroke; index: number }[] }

type Gesture =
  | { kind: 'draw'; pointerId: number; pageId: string; stroke: Stroke }
  | { kind: 'erase'; pointerId: number; removed: { pageId: string; stroke: Stroke; index: number }[]; orig: Map<string, Stroke[]> }
  | { kind: 'pan'; pointerId: number; x: number; y: number }
  | { kind: 'pinch'; startDist: number; startZoom: number; mid?: { x: number; y: number } }
  | null

const clampZoom = (z: number) => Math.min(MAX_ZOOM, Math.max(MIN_ZOOM, z))
const loadPref = <T,>(k: string, d: T): T => {
  try {
    const v = localStorage.getItem(`gutnotes.${k}`)
    return v === null ? d : (JSON.parse(v) as T)
  } catch {
    return d
  }
}
const savePref = (k: string, v: unknown) => localStorage.setItem(`gutnotes.${k}`, JSON.stringify(v))

export function Editor({ id }: { id: string }) {
  const [nb, setNb] = useState<Notebook | null>(null)
  const [pages, setPages] = useState<Page[]>([])
  const [missing, setMissing] = useState(false)
  const [tool, setTool] = useState<Tool>('pen')
  const [penColor, setPenColor] = useState(() => loadPref('penColor', PEN_COLORS[0]))
  const [hlColor, setHlColor] = useState(() => loadPref('hlColor', HIGHLIGHT_COLORS[0]))
  const [sizeIdx, setSizeIdx] = useState(() => loadPref('sizeIdx', { pen: 1, highlighter: 1, eraser: 1 }))
  const [zoom, setZoom] = useState(() => loadPref('zoom', 0))
  const [stylusOnly, setStylusOnly] = useState(() => loadPref('stylusOnly', false))
  const [currentPage, setCurrentPage] = useState(0)
  const [, setHistoryTick] = useState(0)
  const [pagesMenu, setPagesMenu] = useState(false)
  const [templateDialog, setTemplateDialog] = useState(false)
  const [confirmDelete, setConfirmDelete] = useState(false)

  const scrollerRef = useRef<HTMLDivElement>(null)
  const stackRef = useRef<HTMLDivElement>(null)
  const handles = useRef(new Map<string, PageHandle>())
  const pagesRef = useRef(pages)
  pagesRef.current = pages
  const nbRef = useRef(nb)
  nbRef.current = nb
  const undoStack = useRef<Action[]>([])
  const redoStack = useRef<Action[]>([])
  const gesture = useRef<Gesture>(null)
  const touches = useRef(new Map<number, { x: number; y: number }>())
  const anchor = useRef<{ sx: number; sy: number; screenX: number; screenY: number } | null>(null)
  const dirty = useRef(new Set<string>())
  const saveTimer = useRef<number | undefined>(undefined)
  const spaceDown = useRef(false)
  const currentZoom = useRef(zoom)
  currentZoom.current = zoom

  // ---------- load ----------
  useEffect(() => {
    let alive = true
    ;(async () => {
      const n = await store.getNotebook(id)
      if (!alive) return
      if (!n) {
        setMissing(true)
        return
      }
      const p = await store.getPages(n)
      if (!alive) return
      setNb(n)
      setPages(p)
    })()
    return () => {
      alive = false
    }
  }, [id])

  // Fit page width to the screen the first time.
  useLayoutEffect(() => {
    if (zoom || !scrollerRef.current) return
    const w = scrollerRef.current.clientWidth
    setZoom(clampZoom(Math.min(1.25, (w - 48) / PAGE_W)))
  }, [zoom, nb])

  useEffect(() => savePref('penColor', penColor), [penColor])
  useEffect(() => savePref('hlColor', hlColor), [hlColor])
  useEffect(() => savePref('sizeIdx', sizeIdx), [sizeIdx])
  useEffect(() => savePref('stylusOnly', stylusOnly), [stylusOnly])
  useEffect(() => {
    if (zoom) savePref('zoom', zoom)
  }, [zoom])

  // ---------- saving ----------
  const flush = useCallback(async () => {
    window.clearTimeout(saveTimer.current)
    const ids = [...dirty.current]
    dirty.current.clear()
    const toSave = pagesRef.current.filter((p) => ids.includes(p.id))
    if (toSave.length) await store.putPages(toSave)
    if (nbRef.current && ids.length) {
      const next = await store.updateNotebook(nbRef.current)
      nbRef.current = next
    }
  }, [])
  const markDirty = useCallback(
    (pageId: string) => {
      dirty.current.add(pageId)
      window.clearTimeout(saveTimer.current)
      saveTimer.current = window.setTimeout(flush, 500)
    },
    [flush],
  )
  useEffect(() => {
    const onHide = () => void flush()
    window.addEventListener('pagehide', onHide)
    document.addEventListener('visibilitychange', onHide)
    return () => {
      window.removeEventListener('pagehide', onHide)
      document.removeEventListener('visibilitychange', onHide)
      void flush()
    }
  }, [flush])

  // ---------- page mutations ----------
  const updatePage = useCallback(
    (pageId: string, fn: (p: Page) => Page) => {
      setPages((ps) => ps.map((p) => (p.id === pageId ? fn(p) : p)))
      markDirty(pageId)
    },
    [markDirty],
  )

  const applyAction = useCallback(
    (a: Action, reverse: boolean) => {
      if (a.kind === 'add') {
        if (reverse) updatePage(a.pageId, (p) => ({ ...p, strokes: p.strokes.filter((s) => s.id !== a.stroke.id) }))
        else updatePage(a.pageId, (p) => ({ ...p, strokes: [...p.strokes, a.stroke] }))
      } else {
        const byPage = new Map<string, typeof a.items>()
        for (const it of a.items) byPage.set(it.pageId, [...(byPage.get(it.pageId) ?? []), it])
        for (const [pageId, items] of byPage) {
          if (reverse) {
            updatePage(pageId, (p) => {
              const strokes = [...p.strokes]
              for (const it of [...items].sort((x, y) => x.index - y.index)) strokes.splice(it.index, 0, it.stroke)
              return { ...p, strokes }
            })
          } else {
            const ids = new Set(items.map((i) => i.stroke.id))
            updatePage(pageId, (p) => ({ ...p, strokes: p.strokes.filter((s) => !ids.has(s.id)) }))
          }
        }
      }
    },
    [updatePage],
  )

  const pushAction = (a: Action) => {
    undoStack.current.push(a)
    if (undoStack.current.length > 200) undoStack.current.shift()
    redoStack.current = []
    setHistoryTick((t) => t + 1)
  }
  const undo = useCallback(() => {
    const a = undoStack.current.pop()
    if (!a) return
    applyAction(a, true)
    redoStack.current.push(a)
    setHistoryTick((t) => t + 1)
  }, [applyAction])
  const redo = useCallback(() => {
    const a = redoStack.current.pop()
    if (!a) return
    applyAction(a, false)
    undoStack.current.push(a)
    setHistoryTick((t) => t + 1)
  }, [applyAction])

  // ---------- zoom with an anchor point that stays put on screen ----------
  const zoomTo = useCallback((next: number, screenX?: number, screenY?: number) => {
    const scroller = scrollerRef.current
    const stack = stackRef.current
    if (!scroller || !stack) return
    setZoom((z) => {
      const nz = clampZoom(next)
      if (nz === z) return z
      const sr = scroller.getBoundingClientRect()
      const x = screenX ?? sr.left + sr.width / 2
      const y = screenY ?? sr.top + sr.height / 2
      const st = stack.getBoundingClientRect()
      anchor.current = { sx: (x - st.left) / z, sy: (y - st.top) / z, screenX: x, screenY: y }
      return nz
    })
  }, [])
  useLayoutEffect(() => {
    const a = anchor.current
    const scroller = scrollerRef.current
    const stack = stackRef.current
    if (!a || !scroller || !stack) return
    anchor.current = null
    const st = stack.getBoundingClientRect()
    scroller.scrollLeft += st.left + a.sx * zoom - a.screenX
    scroller.scrollTop += st.top + a.sy * zoom - a.screenY
  }, [zoom])

  // Trackpad pinch and ctrl/cmd + wheel zoom.
  useEffect(() => {
    const el = scrollerRef.current
    if (!el) return
    const onWheel = (e: WheelEvent) => {
      if (!e.ctrlKey && !e.metaKey) return
      e.preventDefault()
      zoomTo(currentZoom.current * Math.exp(-e.deltaY * 0.01), e.clientX, e.clientY)
    }
    el.addEventListener('wheel', onWheel, { passive: false })
    return () => el.removeEventListener('wheel', onWheel)
  }, [zoomTo, nb])

  // ---------- current page indicator ----------
  const updateCurrentPage = useCallback(() => {
    const scroller = scrollerRef.current
    if (!scroller) return
    const mid = scroller.getBoundingClientRect().top + scroller.clientHeight / 2
    let best = 0
    pagesRef.current.forEach((p, i) => {
      const h = handles.current.get(p.id)
      if (!h) return
      const r = h.el.getBoundingClientRect()
      if (r.top <= mid) best = i
    })
    setCurrentPage(best)
  }, [])
  useEffect(updateCurrentPage, [pages.length, zoom, updateCurrentPage])

  const register = useCallback((pid: string, h: PageHandle | null) => {
    if (h) handles.current.set(pid, h)
    else handles.current.delete(pid)
  }, [])

  // ---------- drawing ----------
  const pageAt = (x: number, y: number): string | null => {
    for (const el of document.elementsFromPoint(x, y)) {
      const pid = (el as HTMLElement).closest?.('[data-page-id]')?.getAttribute('data-page-id')
      if (pid) return pid
    }
    return null
  }
  const toPage = (pid: string, x: number, y: number) => {
    const r = handles.current.get(pid)!.el.getBoundingClientRect()
    const z = currentZoom.current
    return [(x - r.left) / z, (y - r.top) / z] as const
  }
  const liveCtx = (pid: string) => {
    const h = handles.current.get(pid)
    if (!h) return null
    const ctx = h.live.getContext('2d')!
    ctx.setTransform(1, 0, 0, 1, 0, 0)
    ctx.clearRect(0, 0, h.live.width, h.live.height)
    const s = h.live.width / PAGE_W
    ctx.setTransform(s, 0, 0, s, 0, 0)
    return { ctx, dark: h.dark }
  }
  const clearLive = (pid: string) => liveCtx(pid)

  const eraseAt = (
    x: number,
    y: number,
    removed: { pageId: string; stroke: Stroke; index: number }[],
    orig: Map<string, Stroke[]>,
  ) => {
    const pid = pageAt(x, y)
    if (!pid) return
    const [px, py] = toPage(pid, x, y)
    const r = SIZES.eraser[sizeIdx.eraser]
    const page = pagesRef.current.find((p) => p.id === pid)
    if (!page) return
    const hits: { pageId: string; stroke: Stroke; index: number }[] = []
    page.strokes.forEach((s, index) => {
      if (hitsStroke(s, px, py, r)) hits.push({ pageId: pid, stroke: s, index })
    })
    // Show the eraser circle.
    for (const h of handles.current.keys()) if (h !== pid) clearLive(h)
    const lc = liveCtx(pid)
    if (lc) {
      lc.ctx.beginPath()
      lc.ctx.arc(px, py, r, 0, Math.PI * 2)
      lc.ctx.fillStyle = 'rgba(120,120,120,0.15)'
      lc.ctx.strokeStyle = 'rgba(90,90,90,0.6)'
      lc.ctx.lineWidth = 1 / currentZoom.current
      lc.ctx.fill()
      lc.ctx.stroke()
    }
    if (!hits.length) return
    // Keep each stroke's index in the page as it was when the gesture began, for undo.
    if (!orig.has(pid)) orig.set(pid, page.strokes)
    const before = orig.get(pid)!
    for (const h of hits) h.index = before.indexOf(h.stroke)
    const ids = new Set(hits.map((h) => h.stroke.id))
    removed.push(...hits)
    pagesRef.current = pagesRef.current.map((p) =>
      p.id === pid ? { ...p, strokes: p.strokes.filter((s) => !ids.has(s.id)) } : p,
    )
    updatePage(pid, (p) => ({ ...p, strokes: p.strokes.filter((s) => !ids.has(s.id)) }))
  }

  const onPointerDown = (e: React.PointerEvent) => {
    if (e.pointerType === 'mouse' && e.button !== 0 && e.button !== 1) return
    const scroller = scrollerRef.current!
    if (e.pointerType === 'pen' && !stylusOnly && !loadPref('stylusAutoSet', false)) {
      setStylusOnly(true)
      savePref('stylusAutoSet', true)
    }
    if (e.pointerType === 'touch') {
      touches.current.set(e.pointerId, { x: e.clientX, y: e.clientY })
      if (touches.current.size === 2) {
        // A second finger turns whatever was happening into a pinch.
        const g = gesture.current
        if (g?.kind === 'draw') clearLive(g.pageId)
        const [a, b] = [...touches.current.values()]
        gesture.current = { kind: 'pinch', startDist: Math.hypot(a.x - b.x, a.y - b.y), startZoom: currentZoom.current }
        return
      }
      if (touches.current.size > 2) return
    }
    const wantsPan =
      tool === 'hand' ||
      spaceDown.current ||
      (e.pointerType === 'mouse' && e.button === 1) ||
      (e.pointerType === 'touch' && stylusOnly)
    scroller.setPointerCapture(e.pointerId)
    if (wantsPan) {
      gesture.current = { kind: 'pan', pointerId: e.pointerId, x: e.clientX, y: e.clientY }
      return
    }
    if (tool === 'eraser') {
      const removed: { pageId: string; stroke: Stroke; index: number }[] = []
      const orig = new Map<string, Stroke[]>()
      gesture.current = { kind: 'erase', pointerId: e.pointerId, removed, orig }
      eraseAt(e.clientX, e.clientY, removed, orig)
      return
    }
    const pid = pageAt(e.clientX, e.clientY)
    if (!pid) return
    const [x, y] = toPage(pid, e.clientX, e.clientY)
    const hasPressure = e.pointerType === 'pen' && e.pressure > 0
    const stroke: Stroke = {
      id: newId(),
      tool: tool === 'highlighter' ? 'highlighter' : 'pen',
      color: tool === 'highlighter' ? hlColor : penColor,
      size: tool === 'highlighter' ? SIZES.highlighter[sizeIdx.highlighter] : SIZES.pen[sizeIdx.pen],
      pressure: hasPressure,
      points: [[x, y, hasPressure ? e.pressure : 0.5]],
    }
    gesture.current = { kind: 'draw', pointerId: e.pointerId, pageId: pid, stroke }
    const lc = liveCtx(pid)
    if (lc) drawStroke(lc.ctx, stroke, true, lc.dark)
  }

  const onPointerMove = (e: React.PointerEvent) => {
    const g = gesture.current
    if (e.pointerType === 'touch' && touches.current.has(e.pointerId)) {
      touches.current.set(e.pointerId, { x: e.clientX, y: e.clientY })
    }
    if (!g) return
    const scroller = scrollerRef.current!
    if (g.kind === 'pinch') {
      if (touches.current.size < 2) return
      const [a, b] = [...touches.current.values()]
      const dist = Math.hypot(a.x - b.x, a.y - b.y)
      const prev = g.mid
      const mid = { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 }
      if (prev) {
        scroller.scrollLeft -= mid.x - prev.x
        scroller.scrollTop -= mid.y - prev.y
      }
      g.mid = mid
      zoomTo(g.startZoom * (dist / g.startDist), mid.x, mid.y)
      return
    }
    if (g.pointerId !== e.pointerId) return
    if (g.kind === 'pan') {
      scroller.scrollLeft -= e.clientX - g.x
      scroller.scrollTop -= e.clientY - g.y
      g.x = e.clientX
      g.y = e.clientY
      return
    }
    const events = e.nativeEvent.getCoalescedEvents?.() ?? [e.nativeEvent]
    if (g.kind === 'erase') {
      for (const ev of events.length ? events : [e.nativeEvent]) eraseAt(ev.clientX, ev.clientY, g.removed, g.orig)
      return
    }
    for (const ev of events.length ? events : [e.nativeEvent]) {
      const [x, y] = toPage(g.pageId, ev.clientX, ev.clientY)
      g.stroke.points.push([x, y, g.stroke.pressure ? ev.pressure : 0.5] as Point)
    }
    const lc = liveCtx(g.pageId)
    if (lc) drawStroke(lc.ctx, g.stroke, true, lc.dark)
  }

  const endGesture = (e: React.PointerEvent, cancelled: boolean) => {
    if (e.pointerType === 'touch') touches.current.delete(e.pointerId)
    const g = gesture.current
    if (!g) return
    if (g.kind === 'pinch') {
      if (touches.current.size < 2) gesture.current = null
      return
    }
    if (g.pointerId !== e.pointerId) return
    gesture.current = null
    if (g.kind === 'draw') {
      clearLive(g.pageId)
      if (cancelled) return
      const stroke = g.stroke
      updatePage(g.pageId, (p) => ({ ...p, strokes: [...p.strokes, stroke] }))
      pushAction({ kind: 'add', pageId: g.pageId, stroke })
    } else if (g.kind === 'erase') {
      for (const pid of handles.current.keys()) clearLive(pid)
      if (g.removed.length) pushAction({ kind: 'erase', items: g.removed })
    }
  }

  // ---------- keyboard ----------
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const t = e.target as HTMLElement
      if (t.tagName === 'INPUT' || t.tagName === 'TEXTAREA') return
      const mod = e.metaKey || e.ctrlKey
      if (mod && e.key.toLowerCase() === 'z') {
        e.preventDefault()
        if (e.shiftKey) redo()
        else undo()
      } else if (mod && e.key.toLowerCase() === 'y') {
        e.preventDefault()
        redo()
      } else if (mod && (e.key === '=' || e.key === '+')) {
        e.preventDefault()
        zoomTo(currentZoom.current * 1.2)
      } else if (mod && e.key === '-') {
        e.preventDefault()
        zoomTo(currentZoom.current / 1.2)
      } else if (!mod) {
        if (e.key === 'p') setTool('pen')
        else if (e.key === 'h') setTool('highlighter')
        else if (e.key === 'e') setTool('eraser')
        else if (e.key === ' ') {
          spaceDown.current = true
          e.preventDefault()
        }
      }
    }
    const onUp = (e: KeyboardEvent) => {
      if (e.key === ' ') spaceDown.current = false
    }
    window.addEventListener('keydown', onKey)
    window.addEventListener('keyup', onUp)
    return () => {
      window.removeEventListener('keydown', onKey)
      window.removeEventListener('keyup', onUp)
    }
  }, [undo, redo, zoomTo])

  // ---------- pages ----------
  const saveNotebook = async (next: Notebook) => {
    setNb(next)
    nbRef.current = next
    nbRef.current = await store.updateNotebook(next)
  }
  const scrollToPage = (pid: string) =>
    requestAnimationFrame(() => handles.current.get(pid)?.el.scrollIntoView({ behavior: 'smooth', block: 'start' }))

  const addPage = async () => {
    if (!nb) return
    const cur = pages[currentPage] ?? pages[pages.length - 1]
    const page: Page = {
      id: newId(),
      notebookId: nb.id,
      template: cur?.template ?? 'lined',
      paperColor: cur?.paperColor ?? 'white',
      strokes: [],
    }
    const at = currentPage + 1
    const nextPages = [...pages.slice(0, at), page, ...pages.slice(at)]
    setPages(nextPages)
    pagesRef.current = nextPages
    await store.putPages([page])
    await saveNotebook({ ...nb, pageIds: nextPages.map((p) => p.id) })
    scrollToPage(page.id)
  }

  const deleteCurrentPage = async () => {
    if (!nb || pages.length <= 1) return
    const victim = pages[currentPage]
    const nextPages = pages.filter((p) => p.id !== victim.id)
    const touchesVictim = (a: Action) =>
      a.kind === 'add' ? a.pageId === victim.id : a.items.some((i) => i.pageId === victim.id)
    undoStack.current = undoStack.current.filter((a) => !touchesVictim(a))
    redoStack.current = redoStack.current.filter((a) => !touchesVictim(a))
    dirty.current.delete(victim.id)
    setPages(nextPages)
    pagesRef.current = nextPages
    await saveNotebook({ ...nb, pageIds: nextPages.map((p) => p.id) })
    await store.deletePage(victim.id)
  }

  const setPaper = (template: PaperTemplate, paperColor: PaperColor, all: boolean) => {
    const targets = all ? pages : [pages[currentPage]]
    for (const p of targets) updatePage(p.id, (x) => ({ ...x, template, paperColor }))
  }

  if (missing)
    return (
      <div className="empty">
        <p>This notebook doesn't exist anymore.</p>
        <button className="btn primary" onClick={() => go.library()}>
          Back to library
        </button>
      </div>
    )

  const sizes = tool === 'hand' ? [] : SIZES[tool]
  const activeSize = tool === 'hand' ? -1 : sizeIdx[tool]
  const colors = tool === 'pen' ? PEN_COLORS : tool === 'highlighter' ? HIGHLIGHT_COLORS : []
  const activeColor = tool === 'pen' ? penColor : hlColor
  const setColor = tool === 'pen' ? setPenColor : setHlColor
  const cur = pages[currentPage]

  return (
    <div className="editor">
      <header className="ed-header">
        <button className="icon-btn" aria-label="Back to library" onClick={() => go.library(nb?.folderId ?? null)}>
          <IconBack />
        </button>
        {nb && (
          <input
            className="title-input"
            defaultValue={nb.title}
            key={nb.id}
            onBlur={(e) => {
              const v = e.target.value.trim()
              if (v && v !== nb.title) void saveNotebook({ ...nb, title: v })
              else e.target.value = nb.title
            }}
            onKeyDown={(e) => e.key === 'Enter' && (e.target as HTMLInputElement).blur()}
          />
        )}
        <div className="spacer" />
        <button className="icon-btn" aria-label="Undo" disabled={!undoStack.current.length} onClick={undo}>
          <IconUndo />
        </button>
        <button className="icon-btn" aria-label="Redo" disabled={!redoStack.current.length} onClick={redo}>
          <IconRedo />
        </button>
        <div className="divider" />
        <div className="zoom">
          <button className="icon-btn" aria-label="Zoom out" onClick={() => zoomTo(zoom / 1.2)}>
            <IconMinus />
          </button>
          <span>{Math.round(zoom * 100)}%</span>
          <button className="icon-btn" aria-label="Zoom in" onClick={() => zoomTo(zoom * 1.2)}>
            <IconPlus />
          </button>
        </div>
        <div className="divider" />
        <button
          className={`icon-btn ${stylusOnly ? 'on' : ''}`}
          aria-label="Draw with stylus only"
          title={stylusOnly ? 'Stylus only: fingers scroll and zoom' : 'Fingers and stylus both draw'}
          onClick={() => setStylusOnly((v) => !v)}
        >
          <IconStylus />
        </button>
        <div className="new-wrap">
          <button className="btn" onClick={() => setPagesMenu((v) => !v)}>
            <IconPages width={18} height={18} />
            {pages.length ? `${currentPage + 1} / ${pages.length}` : ''}
          </button>
          {pagesMenu && (
            <Menu
              onClose={() => setPagesMenu(false)}
              items={[
                { label: 'Add page after this one', onSelect: addPage },
                { label: 'Change paper…', onSelect: () => setTemplateDialog(true) },
                ...(pages.length > 1
                  ? [{ label: 'Delete this page', danger: true, onSelect: () => setConfirmDelete(true) }]
                  : []),
              ]}
            />
          )}
        </div>
      </header>

      <div className="toolbar">
        <div className="tools">
          <ToolBtn label="Pen (P)" on={tool === 'pen'} onClick={() => setTool('pen')}>
            <IconPen />
          </ToolBtn>
          <ToolBtn label="Highlighter (H)" on={tool === 'highlighter'} onClick={() => setTool('highlighter')}>
            <IconHighlighter />
          </ToolBtn>
          <ToolBtn label="Eraser (E)" on={tool === 'eraser'} onClick={() => setTool('eraser')}>
            <IconEraser />
          </ToolBtn>
          <ToolBtn label="Hand (hold Space)" on={tool === 'hand'} onClick={() => setTool('hand')}>
            <IconHand />
          </ToolBtn>
        </div>
        {colors.length > 0 && (
          <div className="colors">
            {colors.map((c) => (
              <button
                key={c}
                aria-label={`Color ${c}`}
                className={`color ${c === activeColor ? 'on' : ''}`}
                style={{ background: c }}
                onClick={() => setColor(c)}
              />
            ))}
            <label className="color custom" title="Custom color">
              <input type="color" value={activeColor} onChange={(e) => setColor(e.target.value)} />
            </label>
          </div>
        )}
        {sizes.length > 0 && (
          <div className="sizes">
            {sizes.map((s, i) => (
              <button
                key={s}
                aria-label={`Size ${i + 1}`}
                className={`size ${i === activeSize ? 'on' : ''}`}
                onClick={() => tool !== 'hand' && setSizeIdx({ ...sizeIdx, [tool]: i })}
              >
                <span style={{ width: 4 + i * 5, height: 4 + i * 5 }} />
              </button>
            ))}
          </div>
        )}
      </div>

      <div
        className={`scroller tool-${tool}`}
        ref={scrollerRef}
        onPointerDown={onPointerDown}
        onPointerMove={onPointerMove}
        onPointerUp={(e) => endGesture(e, false)}
        onPointerCancel={(e) => endGesture(e, true)}
        onPointerLeave={() => {
          if (gesture.current?.kind === 'erase') return
          if (tool === 'eraser') for (const pid of handles.current.keys()) clearLive(pid)
        }}
        onScroll={updateCurrentPage}
      >
        {zoom > 0 && (
          <div className="stack" ref={stackRef} style={{ width: PAGE_W * zoom, gap: PAGE_GAP * zoom }}>
            {pages.map((p, i) => (
              <PageView key={p.id} page={p} zoom={zoom} index={i} register={register} />
            ))}
          </div>
        )}
      </div>

      {templateDialog && cur && (
        <PaperDialog
          template={cur.template}
          color={cur.paperColor}
          onClose={() => setTemplateDialog(false)}
          onApply={(t, c, all) => {
            setPaper(t, c, all)
            setTemplateDialog(false)
          }}
        />
      )}
      {confirmDelete && (
        <Modal
          title="Delete this page?"
          onClose={() => setConfirmDelete(false)}
          footer={
            <>
              <button className="btn" onClick={() => setConfirmDelete(false)}>
                Cancel
              </button>
              <button
                className="btn danger"
                onClick={() => {
                  setConfirmDelete(false)
                  void deleteCurrentPage()
                }}
              >
                Delete
              </button>
            </>
          }
        >
          <p>Page {currentPage + 1} and everything on it will be deleted. This can't be undone.</p>
        </Modal>
      )}
    </div>
  )
}

function ToolBtn(props: { label: string; on: boolean; onClick: () => void; children: React.ReactNode }) {
  return (
    <button className={`tool ${props.on ? 'on' : ''}`} aria-label={props.label} title={props.label} onClick={props.onClick}>
      {props.children}
    </button>
  )
}

function PaperDialog(props: {
  template: PaperTemplate
  color: PaperColor
  onClose: () => void
  onApply: (t: PaperTemplate, c: PaperColor, all: boolean) => void
}) {
  const [t, setT] = useState(props.template)
  const [c, setC] = useState(props.color)
  return (
    <Modal
      title="Change paper"
      onClose={props.onClose}
      footer={
        <>
          <button className="btn" onClick={() => props.onApply(t, c, true)}>
            Apply to all pages
          </button>
          <button className="btn primary" onClick={() => props.onApply(t, c, false)}>
            Apply to this page
          </button>
        </>
      }
    >
      <div className="paper-options">
        {TEMPLATES.map((x) => (
          <button key={x.id} className={`paper-option ${x.id === t ? 'on' : ''}`} onClick={() => setT(x.id)}>
            <PaperPreview template={x.id} color={c} width={64} />
            <span>{x.label}</span>
          </button>
        ))}
      </div>
      <div className="seg" style={{ marginTop: 16 }}>
        {(Object.keys(PAPER_COLORS) as PaperColor[]).map((k) => (
          <button key={k} className={k === c ? 'on' : ''} onClick={() => setC(k)}>
            {PAPER_COLORS[k].label}
          </button>
        ))}
      </div>
    </Modal>
  )
}
