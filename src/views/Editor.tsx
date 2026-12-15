import { useCallback, useEffect, useLayoutEffect, useRef, useState } from 'react'
import * as store from '../lib/db'
import { go } from '../lib/router'
import { newId } from '../lib/id'
import { drawStroke, hitsStroke } from '../lib/ink'
import {
  cutStroke, inBox, isScribble, pointInPolygon, recognizeShape, shapePoints, strokeBox, textBox, transformImage,
  transformStroke, transformText, unionBox, type Box, type Transform,
} from '../lib/geometry'
import { PAPER_COLORS, TEMPLATES } from '../lib/paper'
import {
  PAGE_H, PAGE_W, type ImageItem, type Notebook, type Page, type PaperColor, type PaperTemplate, type Point,
  type Stroke, type TextBox, type Tool,
} from '../lib/types'
import { PageView, type PageHandle } from './PageView'
import { SelectionFrame, TextLayer } from './Overlays'
import { DEFAULT_SETTINGS, PEN_COLORS, SIZES, Toolbar, type ToolSettings } from './Toolbar'
import { Menu, Modal } from '../components/Modal'
import { PaperPreview } from '../components/PaperPreview'
import { IconBack, IconMinus, IconPages, IconPlus, IconRedo, IconStylus, IconUndo } from '../components/Icons'

const MIN_ZOOM = 0.35
const MAX_ZOOM = 4
const PAGE_GAP = 28
const HOLD_TO_SNAP_MS = 550

/** Every undoable change is a set of page snapshots. */
type Change = { pageId: string; before: Page; after: Page }
type Action = Change[]

interface Selection {
  pageId: string
  strokes: Set<string>
  texts: Set<string>
  images: Set<string>
}

interface Clip {
  strokes: Stroke[]
  texts: TextBox[]
  images: ImageItem[]
}

type Gesture =
  | { kind: 'draw'; pointerId: number; pageId: string; stroke: Stroke; snapped: boolean; holdTimer?: number; holdAt?: [number, number] }
  | { kind: 'shape'; pointerId: number; pageId: string; start: [number, number]; stroke: Stroke }
  | { kind: 'erase'; pointerId: number; before: Map<string, Page> }
  | { kind: 'lasso'; pointerId: number; pageId: string; path: [number, number][] }
  | { kind: 'move'; pointerId: number; pageId: string; base: Page; start: [number, number]; startScreen: [number, number]; t: Transform }
  | { kind: 'scale'; pointerId: number; pageId: string; base: Page; box: Box; corner: string; t: Transform }
  | { kind: 'pan'; pointerId: number; x: number; y: number }
  | { kind: 'pinch'; startDist: number; startZoom: number; mid?: { x: number; y: number }; startedAt: number; moved: boolean; fingers: number }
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

const emptySel = (pageId: string): Selection => ({ pageId, strokes: new Set(), texts: new Set(), images: new Set() })
const selCount = (s: Selection | null) => (s ? s.strokes.size + s.texts.size + s.images.size : 0)

function selectionBox(page: Page, sel: Selection): Box | null {
  return unionBox([
    ...page.strokes.filter((s) => sel.strokes.has(s.id)).map(strokeBox),
    ...(page.texts ?? []).filter((t) => sel.texts.has(t.id)).map(textBox),
    ...(page.images ?? []).filter((i) => sel.images.has(i.id)),
  ])
}

function applyTransform(page: Page, sel: Selection, t: Transform): Page {
  return {
    ...page,
    strokes: page.strokes.map((s) => (sel.strokes.has(s.id) ? transformStroke(s, t) : s)),
    texts: page.texts?.map((x) => (sel.texts.has(x.id) ? transformText(x, t) : x)),
    images: page.images?.map((x) => (sel.images.has(x.id) ? transformImage(x, t) : x)),
  }
}

function takeSelection(page: Page, sel: Selection): Clip {
  return {
    strokes: page.strokes.filter((s) => sel.strokes.has(s.id)),
    texts: (page.texts ?? []).filter((t) => sel.texts.has(t.id)),
    images: (page.images ?? []).filter((i) => sel.images.has(i.id)),
  }
}

function removeSelection(page: Page, sel: Selection): Page {
  return {
    ...page,
    strokes: page.strokes.filter((s) => !sel.strokes.has(s.id)),
    texts: page.texts?.filter((t) => !sel.texts.has(t.id)),
    images: page.images?.filter((i) => !sel.images.has(i.id)),
  }
}

/** Adds a clip to a page with fresh ids, shifted by (dx, dy). Returns the new page and a selection of what was added. */
function addClip(page: Page, clip: Clip, dx: number, dy: number): [Page, Selection] {
  const t: Transform = { dx, dy, scale: 1, ox: 0, oy: 0 }
  const strokes = clip.strokes.map((s) => ({ ...transformStroke(s, t), id: newId() }))
  const texts = clip.texts.map((x) => ({ ...transformText(x, t), id: newId() }))
  const images = clip.images.map((x) => ({ ...transformImage(x, t), id: newId() }))
  const sel = emptySel(page.id)
  strokes.forEach((s) => sel.strokes.add(s.id))
  texts.forEach((s) => sel.texts.add(s.id))
  images.forEach((s) => sel.images.add(s.id))
  return [
    {
      ...page,
      strokes: [...page.strokes, ...strokes],
      texts: [...(page.texts ?? []), ...texts],
      images: [...(page.images ?? []), ...images],
    },
    sel,
  ]
}

// The clipboard is kept in localStorage so it works across notebooks.
const CLIP_KEY = 'gutnotes.clipboard'
const readClip = (): Clip | null => {
  try {
    return JSON.parse(localStorage.getItem(CLIP_KEY) ?? 'null')
  } catch {
    return null
  }
}

async function fileToImage(file: File): Promise<{ src: string; w: number; h: number }> {
  const url = URL.createObjectURL(file)
  try {
    const img = new Image()
    img.src = url
    await img.decode()
    const max = 1600
    const k = Math.min(1, max / Math.max(img.naturalWidth, img.naturalHeight))
    const w = Math.round(img.naturalWidth * k)
    const h = Math.round(img.naturalHeight * k)
    const c = document.createElement('canvas')
    c.width = w
    c.height = h
    c.getContext('2d')!.drawImage(img, 0, 0, w, h)
    // Keep PNG (and its transparency) for PNGs, use JPEG for photos.
    const src = file.type === 'image/png' || file.type === 'image/gif' ? c.toDataURL('image/png') : c.toDataURL('image/jpeg', 0.88)
    return { src, w, h }
  } finally {
    URL.revokeObjectURL(url)
  }
}

export function Editor({ id }: { id: string }) {
  const [nb, setNb] = useState<Notebook | null>(null)
  const [pages, setPages] = useState<Page[]>([])
  const [missing, setMissing] = useState(false)
  const [tool, setToolState] = useState<Tool>('pen')
  const [settings, setSettings] = useState<ToolSettings>(() => ({ ...DEFAULT_SETTINGS, ...loadPref('tools', {}) }))
  const [zoom, setZoom] = useState(() => loadPref('zoom', 0))
  const [stylusOnly, setStylusOnly] = useState(() => loadPref('stylusOnly', false))
  const [currentPage, setCurrentPage] = useState(0)
  const [, setHistoryTick] = useState(0)
  const [pagesMenu, setPagesMenu] = useState(false)
  const [templateDialog, setTemplateDialog] = useState(false)
  const [confirmDelete, setConfirmDelete] = useState(false)
  const [selection, setSelection] = useState<Selection | null>(null)
  const [editingText, setEditingText] = useState<{ pageId: string; id: string; before: Page } | null>(null)

  const scrollerRef = useRef<HTMLDivElement>(null)
  const stackRef = useRef<HTMLDivElement>(null)
  const handles = useRef(new Map<string, PageHandle>())
  const pagesRef = useRef(pages)
  pagesRef.current = pages
  const nbRef = useRef(nb)
  nbRef.current = nb
  const selRef = useRef(selection)
  selRef.current = selection
  const undoStack = useRef<Action[]>([])
  const redoStack = useRef<Action[]>([])
  const gesture = useRef<Gesture>(null)
  const touches = useRef(new Map<number, { x: number; y: number }>())
  const lastMultiTap = useRef<{ fingers: number; at: number } | null>(null)
  const anchor = useRef<{ sx: number; sy: number; screenX: number; screenY: number } | null>(null)
  const dirty = useRef(new Set<string>())
  const saveTimer = useRef<number | undefined>(undefined)
  const spaceDown = useRef(false)
  const pasteCount = useRef(0)
  const currentZoom = useRef(zoom)
  currentZoom.current = zoom
  const currentPageRef = useRef(currentPage)
  currentPageRef.current = currentPage

  const set = useCallback((patch: Partial<ToolSettings>) => setSettings((s) => ({ ...s, ...patch })), [])
  const setTool = useCallback((t: Tool) => {
    setToolState(t)
    if (t !== 'lasso') setSelection(null)
  }, [])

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

  useEffect(() => savePref('tools', settings), [settings])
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
    if (nbRef.current && ids.length) nbRef.current = await store.updateNotebook(nbRef.current)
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

  // ---------- page state and history ----------
  const getPage = (pid: string) => pagesRef.current.find((p) => p.id === pid)

  /** Replaces a page in state. `save` marks it for saving. */
  const putPage = useCallback(
    (next: Page, save = true) => {
      pagesRef.current = pagesRef.current.map((p) => (p.id === next.id ? next : p))
      setPages(pagesRef.current)
      if (save) markDirty(next.id)
    },
    [markDirty],
  )

  const pushAction = useCallback((a: Action) => {
    const real = a.filter((c) => c.before !== c.after)
    if (!real.length) return
    undoStack.current.push(real)
    if (undoStack.current.length > 200) undoStack.current.shift()
    redoStack.current = []
    setHistoryTick((t) => t + 1)
  }, [])

  /** Applies a new version of a page as one undoable step. */
  const commit = useCallback(
    (next: Page, before?: Page) => {
      const prev = before ?? getPage(next.id)
      if (!prev) return
      putPage(next)
      pushAction([{ pageId: next.id, before: prev, after: next }])
    },
    [putPage, pushAction],
  )

  const undo = useCallback(() => {
    const a = undoStack.current.pop()
    if (!a) return
    for (const c of a) putPage(c.before)
    redoStack.current.push(a)
    setSelection(null)
    setHistoryTick((t) => t + 1)
  }, [putPage])
  const redo = useCallback(() => {
    const a = redoStack.current.pop()
    if (!a) return
    for (const c of a) putPage(c.after)
    undoStack.current.push(a)
    setSelection(null)
    setHistoryTick((t) => t + 1)
  }, [putPage])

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
      if (h && h.el.getBoundingClientRect().top <= mid) best = i
    })
    setCurrentPage(best)
  }, [])
  useEffect(updateCurrentPage, [pages.length, zoom, updateCurrentPage])

  const register = useCallback((pid: string, h: PageHandle | null) => {
    if (h) handles.current.set(pid, h)
    else handles.current.delete(pid)
  }, [])

  // ---------- coordinates and live layer ----------
  const pageAt = (x: number, y: number): string | null => {
    for (const el of document.elementsFromPoint(x, y)) {
      const pid = (el as HTMLElement).closest?.('[data-page-id]')?.getAttribute('data-page-id')
      if (pid) return pid
    }
    return null
  }
  const toPage = (pid: string, x: number, y: number): [number, number] => {
    const r = handles.current.get(pid)!.el.getBoundingClientRect()
    const z = currentZoom.current
    return [(x - r.left) / z, (y - r.top) / z]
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
  const clearLive = (pid: string) => void liveCtx(pid)
  const clearAllLive = () => handles.current.forEach((_, pid) => clearLive(pid))

  // ---------- eraser ----------
  const eraseAt = (x: number, y: number, before: Map<string, Page>) => {
    const pid = pageAt(x, y)
    if (!pid) return
    const [px, py] = toPage(pid, x, y)
    const r = SIZES.eraser[settings.sizeIdx.eraser]
    const page = getPage(pid)
    if (!page) return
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
    let changed = false
    const strokes: Stroke[] = []
    for (const s of page.strokes) {
      if (settings.eraseHighlighterOnly && s.tool !== 'highlighter') {
        strokes.push(s)
        continue
      }
      if (settings.eraserMode === 'partial') {
        const cut = cutStroke(s, px, py, r)
        if (cut) {
          changed = true
          strokes.push(...cut)
        } else strokes.push(s)
      } else if (hitsStroke(s, px, py, r)) changed = true
      else strokes.push(s)
    }
    if (!changed) return
    if (!before.has(pid)) before.set(pid, page)
    putPage({ ...page, strokes })
  }

  // ---------- selection ----------
  const selectInLasso = (pid: string, path: [number, number][]) => {
    const page = getPage(pid)
    if (!page || path.length < 3) return null
    const sel = emptySel(pid)
    for (const s of page.strokes) {
      const inside = s.points.filter(([x, y]) => pointInPolygon(x, y, path)).length
      if (inside / s.points.length >= 0.5) sel.strokes.add(s.id)
    }
    for (const t of page.texts ?? []) {
      const b = textBox(t)
      if (pointInPolygon(b.x + b.w / 2, b.y + b.h / 2, path)) sel.texts.add(t.id)
    }
    for (const im of page.images ?? []) {
      if (pointInPolygon(im.x + im.w / 2, im.y + im.h / 2, path)) sel.images.add(im.id)
    }
    return selCount(sel) ? sel : null
  }

  const selectionAction = (a: 'copy' | 'cut' | 'duplicate' | 'delete' | 'front' | 'back') => {
    const sel = selRef.current
    const page = sel && getPage(sel.pageId)
    if (!sel || !page) return
    const clip = takeSelection(page, sel)
    if (a === 'copy' || a === 'cut') {
      localStorage.setItem(CLIP_KEY, JSON.stringify(clip))
      pasteCount.current = 0
    }
    if (a === 'cut' || a === 'delete') {
      commit(removeSelection(page, sel))
      setSelection(null)
    } else if (a === 'duplicate') {
      const [next, newSel] = addClip(page, clip, 24, 24)
      commit(next)
      setSelection(newSel)
    } else if (a === 'front' || a === 'back') {
      const rest = removeSelection(page, sel)
      const order = <T,>(x: T[] | undefined, y: T[]) => (a === 'front' ? [...(x ?? []), ...y] : [...y, ...(x ?? [])])
      commit({ ...rest, strokes: order(rest.strokes, clip.strokes), texts: order(rest.texts, clip.texts), images: order(rest.images, clip.images) })
    }
  }

  const recolorSelection = (color: string) => {
    const sel = selRef.current
    const page = sel && getPage(sel.pageId)
    if (!sel || !page) return
    commit({
      ...page,
      strokes: page.strokes.map((s) => (sel.strokes.has(s.id) ? { ...s, color, fill: s.fill ? `${color}33` : undefined } : s)),
      texts: page.texts?.map((t) => (sel.texts.has(t.id) ? { ...t, color } : t)),
    })
  }

  const pasteClip = (clip: Clip) => {
    const page = pagesRef.current[currentPageRef.current]
    if (!page) return
    pasteCount.current += 1
    const off = 24 * pasteCount.current
    const [next, sel] = addClip(page, clip, off, off)
    commit(next)
    setToolState('lasso')
    setSelection(sel)
  }

  const insertImage = async (file: File, at?: { pageId: string; x: number; y: number }) => {
    const img = await fileToImage(file)
    const page = at ? getPage(at.pageId) : pagesRef.current[currentPageRef.current]
    if (!page) return
    let w = Math.min(img.w, PAGE_W * 0.6)
    let h = (w * img.h) / img.w
    if (h > PAGE_H * 0.6) {
      h = PAGE_H * 0.6
      w = (h * img.w) / img.h
    }
    const item: ImageItem = {
      id: newId(),
      src: img.src,
      w,
      h,
      x: at ? at.x - w / 2 : (PAGE_W - w) / 2,
      y: at ? at.y - h / 2 : (PAGE_H - h) / 3,
    }
    commit({ ...page, images: [...(page.images ?? []), item] })
    const sel = emptySel(page.id)
    sel.images.add(item.id)
    setToolState('lasso')
    setSelection(sel)
  }

  // ---------- text ----------
  const startText = (pid: string, tid: string) => {
    const page = getPage(pid)
    if (!page) return
    setEditingText({ pageId: pid, id: tid, before: page })
  }
  const changeText = (pid: string, tid: string, text: string) => {
    const page = getPage(pid)
    if (!page) return
    putPage({ ...page, texts: page.texts?.map((t) => (t.id === tid ? { ...t, text } : t)) }, false)
  }
  const endText = (pid: string, tid: string) => {
    const page = getPage(pid)
    const ed = editingText
    setEditingText(null)
    if (!page || !ed) return
    const t = page.texts?.find((x) => x.id === tid)
    const next = t && !t.text.trim() ? { ...page, texts: page.texts?.filter((x) => x.id !== tid) } : page
    const old = ed.before.texts?.find((x) => x.id === tid)
    if (!old && next.texts?.every((x) => x.id !== tid)) {
      // An empty new box: drop it without an undo step.
      putPage(ed.before)
      return
    }
    putPage(next)
    pushAction([{ pageId: pid, before: ed.before, after: next }])
  }

  // ---------- pointer handling ----------
  const onPointerDown = (e: React.PointerEvent) => {
    if (e.pointerType === 'mouse' && e.button !== 0 && e.button !== 1) return
    const target = e.target as HTMLElement
    if (target.closest('textarea, .toolbar, .sel-bar')) return
    const scroller = scrollerRef.current!
    if (e.pointerType === 'pen' && !stylusOnly && !loadPref('stylusAutoSet', false)) {
      setStylusOnly(true)
      savePref('stylusAutoSet', true)
    }
    if (e.pointerType === 'touch') {
      touches.current.set(e.pointerId, { x: e.clientX, y: e.clientY })
      if (touches.current.size >= 2) {
        // More fingers turn whatever was happening into a pinch.
        const g = gesture.current
        if (g?.kind === 'draw' || g?.kind === 'shape' || g?.kind === 'lasso') clearLive(g.pageId)
        if (g?.kind === 'draw') window.clearTimeout(g.holdTimer)
        if ((g?.kind === 'move' || g?.kind === 'scale') && g.base) putPage(g.base, false)
        if (g?.kind === 'pinch') {
          g.fingers = Math.max(g.fingers, touches.current.size)
          return
        }
        const [a, b] = [...touches.current.values()]
        gesture.current = {
          kind: 'pinch',
          startDist: Math.hypot(a.x - b.x, a.y - b.y),
          startZoom: currentZoom.current,
          startedAt: performance.now(),
          moved: false,
          fingers: touches.current.size,
        }
        return
      }
    }
    const wantsPan =
      tool === 'hand' || spaceDown.current || (e.pointerType === 'mouse' && e.button === 1) || (e.pointerType === 'touch' && stylusOnly)
    if (editingText) (document.activeElement as HTMLElement | null)?.blur?.()
    scroller.setPointerCapture(e.pointerId)
    if (wantsPan) {
      gesture.current = { kind: 'pan', pointerId: e.pointerId, x: e.clientX, y: e.clientY }
      return
    }
    if (tool === 'eraser') {
      const before = new Map<string, Page>()
      gesture.current = { kind: 'erase', pointerId: e.pointerId, before }
      eraseAt(e.clientX, e.clientY, before)
      return
    }
    const pid = pageAt(e.clientX, e.clientY)
    if (!pid) {
      setSelection(null)
      return
    }
    const [x, y] = toPage(pid, e.clientX, e.clientY)

    if (tool === 'lasso') {
      const sel = selRef.current
      const page = getPage(pid)
      if (sel && page && sel.pageId === pid) {
        const box = selectionBox(page, sel)
        const handle = target.closest('[data-handle]')?.getAttribute('data-handle')
        if (box && handle) {
          gesture.current = { kind: 'scale', pointerId: e.pointerId, pageId: pid, base: page, box, corner: handle, t: { dx: 0, dy: 0, scale: 1, ox: 0, oy: 0 } }
          return
        }
        if (box && inBox(x, y, box, 8)) {
          gesture.current = {
            kind: 'move', pointerId: e.pointerId, pageId: pid, base: page, start: [x, y], startScreen: [e.clientX, e.clientY],
            t: { dx: 0, dy: 0, scale: 1, ox: 0, oy: 0 },
          }
          return
        }
      }
      setSelection(null)
      gesture.current = { kind: 'lasso', pointerId: e.pointerId, pageId: pid, path: [[x, y]] }
      return
    }

    if (tool === 'text') {
      const page = getPage(pid)
      if (!page) return
      const t: TextBox = {
        id: newId(), x, y: y - SIZES.text[settings.sizeIdx.text] * 0.7, w: Math.min(360, PAGE_W - x - 24),
        text: '', color: settings.textColor, size: SIZES.text[settings.sizeIdx.text], font: settings.textFont,
      }
      if (t.w < 80) t.w = 160
      setEditingText({ pageId: pid, id: t.id, before: page })
      putPage({ ...page, texts: [...(page.texts ?? []), t] }, false)
      e.preventDefault()
      return
    }

    const hasPressure = e.pointerType === 'pen' && e.pressure > 0
    const stroke: Stroke = {
      id: newId(),
      tool: tool === 'highlighter' ? 'highlighter' : 'pen',
      color: tool === 'highlighter' ? settings.hlColor : settings.penColor,
      size: tool === 'highlighter' ? SIZES.highlighter[settings.sizeIdx.highlighter] : SIZES.pen[settings.sizeIdx.pen],
      pressure: hasPressure,
      points: [[x, y, hasPressure ? e.pressure : 0.5]],
    }
    if (tool === 'pen' && settings.penType !== 'fountain') stroke.pen = settings.penType
    if (tool === 'shape') {
      stroke.shape = true
      if (settings.shapeFill && settings.shapeKind !== 'line' && settings.shapeKind !== 'arrow') stroke.fill = `${settings.penColor}33`
      gesture.current = { kind: 'shape', pointerId: e.pointerId, pageId: pid, start: [x, y], stroke }
      return
    }
    const g: Gesture = { kind: 'draw', pointerId: e.pointerId, pageId: pid, stroke, snapped: false }
    gesture.current = g
    armHold(g, x, y)
    const lc = liveCtx(pid)
    if (lc) drawStroke(lc.ctx, stroke, true, lc.dark)
  }

  /** Holding the pen still at the end of a stroke snaps it to a clean shape. */
  const armHold = (g: Extract<Gesture, { kind: 'draw' }>, x: number, y: number) => {
    window.clearTimeout(g.holdTimer)
    g.holdAt = [x, y]
    g.holdTimer = window.setTimeout(() => {
      if (gesture.current !== g || g.snapped || g.stroke.tool !== 'pen' || g.stroke.points.length < 6) return
      const pts = recognizeShape(g.stroke.points)
      if (!pts) return
      g.snapped = true
      g.stroke = { ...g.stroke, points: pts, shape: true, pen: undefined }
      const lc = liveCtx(g.pageId)
      if (lc) drawStroke(lc.ctx, g.stroke, true, lc.dark)
    }, HOLD_TO_SNAP_MS)
  }

  const onPointerMove = (e: React.PointerEvent) => {
    const g = gesture.current
    if (e.pointerType === 'touch' && touches.current.has(e.pointerId)) touches.current.set(e.pointerId, { x: e.clientX, y: e.clientY })
    if (!g) return
    const scroller = scrollerRef.current!
    if (g.kind === 'pinch') {
      if (touches.current.size < 2) return
      const [a, b] = [...touches.current.values()]
      const dist = Math.hypot(a.x - b.x, a.y - b.y)
      const mid = { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 }
      if (g.mid) {
        if (Math.hypot(mid.x - g.mid.x, mid.y - g.mid.y) > 0.5) g.moved = true
        scroller.scrollLeft -= mid.x - g.mid.x
        scroller.scrollTop -= mid.y - g.mid.y
      }
      g.mid = mid
      if (Math.abs(dist / g.startDist - 1) > 0.04) g.moved = true
      if (g.moved) zoomTo(g.startZoom * (dist / g.startDist), mid.x, mid.y)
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
    const events = e.nativeEvent.getCoalescedEvents?.() ?? []
    const evs = events.length ? events : [e.nativeEvent]
    if (g.kind === 'erase') {
      for (const ev of evs) eraseAt(ev.clientX, ev.clientY, g.before)
      return
    }
    const [x, y] = toPage(g.pageId, e.clientX, e.clientY)
    if (g.kind === 'lasso') {
      g.path.push([x, y])
      const lc = liveCtx(g.pageId)
      if (lc) {
        lc.ctx.beginPath()
        g.path.forEach(([px, py], i) => (i ? lc.ctx.lineTo(px, py) : lc.ctx.moveTo(px, py)))
        lc.ctx.closePath()
        lc.ctx.fillStyle = 'rgba(31,111,98,0.06)'
        lc.ctx.fill()
        lc.ctx.setLineDash([6 / currentZoom.current, 5 / currentZoom.current])
        lc.ctx.strokeStyle = '#1f6f62'
        lc.ctx.lineWidth = 1.5 / currentZoom.current
        lc.ctx.stroke()
      }
      return
    }
    if (g.kind === 'move') {
      g.t = { dx: x - g.start[0], dy: y - g.start[1], scale: 1, ox: 0, oy: 0 }
      putPage(applyTransform(g.base, selRef.current!, g.t), false)
      return
    }
    if (g.kind === 'scale') {
      const b = g.box
      // Scale about the opposite corner.
      const ox = g.corner.includes('w') ? b.x + b.w : b.x
      const oy = g.corner.includes('n') ? b.y + b.h : b.y
      const cx = g.corner.includes('w') ? b.x : b.x + b.w
      const cy = g.corner.includes('n') ? b.y : b.y + b.h
      const k = Math.max(0.1, Math.max(Math.abs(x - ox) / Math.max(1, Math.abs(cx - ox)), Math.abs(y - oy) / Math.max(1, Math.abs(cy - oy))))
      g.t = { dx: 0, dy: 0, scale: k, ox, oy }
      putPage(applyTransform(g.base, selRef.current!, g.t), false)
      return
    }
    if (g.kind === 'shape') {
      let [x1, y1] = [x, y]
      if (e.shiftKey && settings.shapeKind !== 'line' && settings.shapeKind !== 'arrow') {
        const d = Math.max(Math.abs(x1 - g.start[0]), Math.abs(y1 - g.start[1]))
        x1 = g.start[0] + Math.sign(x1 - g.start[0] || 1) * d
        y1 = g.start[1] + Math.sign(y1 - g.start[1] || 1) * d
      }
      g.stroke = { ...g.stroke, points: shapePoints(settings.shapeKind, g.start[0], g.start[1], x1, y1) }
      const lc = liveCtx(g.pageId)
      if (lc) drawStroke(lc.ctx, g.stroke, true, lc.dark)
      return
    }
    // draw
    if (g.snapped) return
    for (const ev of evs) {
      const [px, py] = toPage(g.pageId, ev.clientX, ev.clientY)
      g.stroke.points.push([px, py, g.stroke.pressure ? ev.pressure : 0.5] as Point)
    }
    if (g.holdAt && Math.hypot(x - g.holdAt[0], y - g.holdAt[1]) > 3) armHold(g, x, y)
    const lc = liveCtx(g.pageId)
    if (lc) drawStroke(lc.ctx, g.stroke, true, lc.dark)
  }

  const endGesture = (e: React.PointerEvent, cancelled: boolean) => {
    if (e.pointerType === 'touch') touches.current.delete(e.pointerId)
    const g = gesture.current
    if (!g) return
    if (g.kind === 'pinch') {
      if (touches.current.size > 0) return
      gesture.current = null
      // Two-finger double tap undoes, three-finger double tap redoes.
      if (!g.moved && performance.now() - g.startedAt < 300) {
        const now = performance.now()
        const last = lastMultiTap.current
        if (last && last.fingers === g.fingers && now - last.at < 450) {
          lastMultiTap.current = null
          if (g.fingers === 2) undo()
          else if (g.fingers === 3) redo()
        } else lastMultiTap.current = { fingers: g.fingers, at: now }
      }
      return
    }
    if (g.pointerId !== e.pointerId) return
    gesture.current = null
    switch (g.kind) {
      case 'draw': {
        window.clearTimeout(g.holdTimer)
        clearLive(g.pageId)
        if (cancelled) return
        const page = getPage(g.pageId)
        if (!page) return
        if (g.stroke.tool === 'pen' && !g.snapped && isScribble(g.stroke.points)) {
          // Scribbling over ink deletes what it touches.
          const hit = (s: Stroke) => g.stroke.points.some(([x, y], i) => i % 2 === 0 && hitsStroke(s, x, y, 1))
          const victims = new Set(page.strokes.filter(hit).map((s) => s.id))
          const tv = new Set((page.texts ?? []).filter((t) => g.stroke.points.some(([x, y]) => inBox(x, y, textBox(t)))).map((t) => t.id))
          if (victims.size || tv.size) {
            commit({ ...page, strokes: page.strokes.filter((s) => !victims.has(s.id)), texts: page.texts?.filter((t) => !tv.has(t.id)) })
            return
          }
        }
        commit({ ...page, strokes: [...page.strokes, g.stroke] })
        return
      }
      case 'shape': {
        clearLive(g.pageId)
        const page = getPage(g.pageId)
        if (cancelled || !page || g.stroke.points.length < 2) return
        const b = strokeBox(g.stroke)
        if (b.w < 4 + g.stroke.size && b.h < 4 + g.stroke.size) return
        commit({ ...page, strokes: [...page.strokes, g.stroke] })
        return
      }
      case 'erase': {
        clearAllLive()
        pushAction([...g.before].map(([pid, before]) => ({ pageId: pid, before, after: getPage(pid)! })).filter((c) => c.after))
        return
      }
      case 'lasso': {
        clearLive(g.pageId)
        if (!cancelled) setSelection(selectInLasso(g.pageId, g.path))
        return
      }
      case 'move': {
        const sel = selRef.current
        if (!sel) return
        if (cancelled) {
          putPage(g.base, false)
          return
        }
        const dest = pageAt(e.clientX, e.clientY)
        const moved = getPage(g.pageId)!
        if (dest && dest !== g.pageId) {
          // Dropped on another page: move the selection there.
          const src = handles.current.get(g.pageId)!.el.getBoundingClientRect()
          const dst = handles.current.get(dest)!.el.getBoundingClientRect()
          const z = currentZoom.current
          const clip = takeSelection(moved, sel)
          const destPage = getPage(dest)!
          const [nextDest, newSel] = addClip(destPage, clip, (src.left - dst.left) / z, (src.top - dst.top) / z)
          const nextSrc = removeSelection(g.base, sel)
          putPage(nextSrc)
          putPage(nextDest)
          pushAction([
            { pageId: g.pageId, before: g.base, after: nextSrc },
            { pageId: dest, before: destPage, after: nextDest },
          ])
          setSelection(newSel)
          return
        }
        if (g.t.dx || g.t.dy) {
          putPage(moved)
          pushAction([{ pageId: g.pageId, before: g.base, after: moved }])
        }
        setSelection({ ...sel })
        return
      }
      case 'scale': {
        const page = getPage(g.pageId)!
        if (cancelled) {
          putPage(g.base, false)
          return
        }
        putPage(page)
        pushAction([{ pageId: g.pageId, before: g.base, after: page }])
        return
      }
    }
  }

  // ---------- keyboard, clipboard, drop ----------
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const t = e.target as HTMLElement
      if (t.tagName === 'INPUT' || t.tagName === 'TEXTAREA' || t.isContentEditable) return
      const mod = e.metaKey || e.ctrlKey
      const k = e.key.toLowerCase()
      if (mod && k === 'z') {
        e.preventDefault()
        if (e.shiftKey) redo()
        else undo()
      } else if (mod && k === 'y') {
        e.preventDefault()
        redo()
      } else if (mod && (e.key === '=' || e.key === '+')) {
        e.preventDefault()
        zoomTo(currentZoom.current * 1.2)
      } else if (mod && e.key === '-') {
        e.preventDefault()
        zoomTo(currentZoom.current / 1.2)
      } else if (mod && k === 'c' && selCount(selRef.current)) {
        e.preventDefault()
        selectionAction('copy')
      } else if (mod && k === 'x' && selCount(selRef.current)) {
        e.preventDefault()
        selectionAction('cut')
      } else if (mod && k === 'd' && selCount(selRef.current)) {
        e.preventDefault()
        selectionAction('duplicate')
      } else if ((e.key === 'Delete' || e.key === 'Backspace') && selCount(selRef.current)) {
        e.preventDefault()
        selectionAction('delete')
      } else if (e.key === 'Escape') {
        setSelection(null)
      } else if (!mod) {
        const keys: Record<string, Tool> = { p: 'pen', h: 'highlighter', e: 'eraser', l: 'lasso', s: 'shape', t: 'text' }
        if (keys[k]) setTool(keys[k])
        else if (e.key === ' ') {
          spaceDown.current = true
          e.preventDefault()
        }
      }
    }
    const onUp = (e: KeyboardEvent) => {
      if (e.key === ' ') spaceDown.current = false
    }
    const onPaste = (e: ClipboardEvent) => {
      const t = e.target as HTMLElement
      if (t.tagName === 'INPUT' || t.tagName === 'TEXTAREA') return
      const file = [...(e.clipboardData?.files ?? [])].find((f) => f.type.startsWith('image/'))
      if (file) {
        e.preventDefault()
        void insertImage(file)
        return
      }
      const clip = readClip()
      if (clip) {
        e.preventDefault()
        pasteClip(clip)
      }
    }
    window.addEventListener('keydown', onKey)
    window.addEventListener('keyup', onUp)
    window.addEventListener('paste', onPaste)
    return () => {
      window.removeEventListener('keydown', onKey)
      window.removeEventListener('keyup', onUp)
      window.removeEventListener('paste', onPaste)
    }
  })

  const onDrop = (e: React.DragEvent) => {
    const file = [...e.dataTransfer.files].find((f) => f.type.startsWith('image/'))
    if (!file) return
    e.preventDefault()
    const pid = pageAt(e.clientX, e.clientY)
    if (pid) {
      const [x, y] = toPage(pid, e.clientX, e.clientY)
      void insertImage(file, { pageId: pid, x, y })
    } else void insertImage(file)
  }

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
    const touchesVictim = (a: Action) => a.some((c) => c.pageId === victim.id)
    undoStack.current = undoStack.current.filter((a) => !touchesVictim(a))
    redoStack.current = redoStack.current.filter((a) => !touchesVictim(a))
    dirty.current.delete(victim.id)
    if (selection?.pageId === victim.id) setSelection(null)
    setPages(nextPages)
    pagesRef.current = nextPages
    await saveNotebook({ ...nb, pageIds: nextPages.map((p) => p.id) })
    await store.deletePage(victim.id)
  }

  const clearCurrentPage = () => {
    const page = pages[currentPage]
    if (!page) return
    if (selection?.pageId === page.id) setSelection(null)
    commit({ ...page, strokes: [], texts: [], images: [] })
  }

  const setPaper = (template: PaperTemplate, paperColor: PaperColor, all: boolean) => {
    const targets = all ? pages : [pages[currentPage]]
    for (const p of targets) putPage({ ...p, template, paperColor })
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

  const cur = pages[currentPage]
  const selPage = selection ? pages.find((p) => p.id === selection.pageId) : undefined
  const selBox = selection && selPage ? selectionBox(selPage, selection) : null
  const dragging = gesture.current?.kind === 'move' || gesture.current?.kind === 'scale'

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
                ...(readClip() ? [{ label: 'Paste', onSelect: () => pasteClip(readClip()!) }] : []),
                { label: 'Clear this page', onSelect: clearCurrentPage },
                ...(pages.length > 1 ? [{ label: 'Delete this page', danger: true, onSelect: () => setConfirmDelete(true) }] : []),
              ]}
            />
          )}
        </div>
      </header>

      <Toolbar tool={tool} setTool={setTool} s={settings} set={set} onInsertImage={(f) => void insertImage(f)} />

      <div
        className={`scroller tool-${tool}`}
        ref={scrollerRef}
        onPointerDown={onPointerDown}
        onPointerMove={onPointerMove}
        onPointerUp={(e) => endGesture(e, false)}
        onPointerCancel={(e) => endGesture(e, true)}
        onPointerLeave={() => {
          if (gesture.current?.kind === 'erase') return
          if (tool === 'eraser') clearAllLive()
        }}
        onDragOver={(e) => e.preventDefault()}
        onDrop={onDrop}
        onScroll={updateCurrentPage}
      >
        {zoom > 0 && (
          <div className="stack" ref={stackRef} style={{ width: PAGE_W * zoom, gap: PAGE_GAP * zoom }}>
            {pages.map((p, i) => (
              <PageView key={p.id} page={p} zoom={zoom} index={i} register={register}>
                {p.texts?.length ? (
                  <TextLayer
                    texts={p.texts}
                    zoom={zoom}
                    interactive={tool === 'text'}
                    editingId={editingText?.pageId === p.id ? editingText.id : null}
                    onStartEdit={(tid) => startText(p.id, tid)}
                    onChange={(tid, v) => changeText(p.id, tid, v)}
                    onEndEdit={(tid) => endText(p.id, tid)}
                  />
                ) : null}
                {selBox && selection?.pageId === p.id && (
                  <SelectionFrame
                    box={selBox}
                    zoom={zoom}
                    colors={dragging ? [] : PEN_COLORS.slice(0, 5)}
                    onColor={recolorSelection}
                    onAction={selectionAction}
                  />
                )}
              </PageView>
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
