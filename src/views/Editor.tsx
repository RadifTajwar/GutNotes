import { useCallback, useEffect, useLayoutEffect, useRef, useState } from 'react'
import { t as tr } from '../lib/i18n'
import * as store from '../lib/db'
import { go } from '../lib/router'
import { newId } from '../lib/id'
import { recordVersions, restoredPage } from '../lib/history'
import { HistoryDialog } from '../components/HistoryDialog'
import { SignatureDialog } from '../components/SignatureDialog'
import { exportMarkdownZip } from '../lib/mdexport'
import { FormLayer } from './FormLayer'
import { SplitPane, splitKey } from './SplitPane'
import { drawStroke, hitsStroke } from '../lib/ink'
import {
  cutStroke, imageBox, inBox, isScribble, pointInPolygon, scribbleCovers, recognizeShape, shapePoints, strokeBox, textBox, transformImage,
  transformStroke, transformText, unionBox, type Box, type Transform,
} from '../lib/geometry'
import { PAPER_COLORS, TEMPLATES } from '../lib/paper'
import {
  PAGE_SIZES, PAGE_W, pageH, pageW, type ImageItem, type LinkItem, type OutlineEntry, type Notebook, type Page, type PaperColor, type PaperTemplate, type Point, type TextLine,
  type Stroke, type TextBox, type Tool, type StickyNote, type TapeItem, type Flashcard, type Recording,
} from '../lib/types'
import { PageView, type PageHandle } from './PageView'
import { SelectionFrame, TextLayer } from './Overlays'
import { DEFAULT_SETTINGS, PEN_COLORS, SIZES, Toolbar, type ToolSettings } from './Toolbar'
import { Menu, Modal, type MenuItem } from '../components/Modal'
import { PaperPreview } from '../components/PaperPreview'
import { IconBack, IconMinus, IconMore, IconPages, IconPlus, IconRedo, IconSearch, IconStylus, IconUndo, IconEye, IconPresent, IconMic, IconTimer, IconShare, IconComment, IconSparkle, IconCheckWork } from '../components/Icons'
import { dropboxEnabled, googleDriveEnabled, saveToDropbox, saveToGoogleDrive } from '../lib/clouddrive'
import { CommentPins, CommentPrompt, CommentsPanel, LiveCursors, LivePeers, ShareDialog, useComments } from './Sharing'
import { useLive } from '../lib/live'
import { keepLocalStrokes, rebasePage } from '../lib/rebase'
import { PalmGuard, suppressPressAndHold } from '../lib/palm'
import { keepsInkOnCancel, missedPenDown, type LastEnd } from '../lib/penstroke'
import { onPushed, syncNow } from '../lib/sync'
import { AudioPanel, CardEditor, Recorder, StudyDialog, TabStrip, TimeKeeper, readPosition, savePosition, type Playback } from './Widgets'
import { renderPage } from '../lib/render'
import { ThemeSwitch } from '../components/ThemeSwitch'
import { COMPACT, PHONE, useMedia } from '../lib/media'
import { getTheme, setTheme } from '../lib/theme'
import { IconMoon, IconSun, IconMonitor } from '../components/Icons'
import {
  MiCard, MiCards, MiClear, MiCloud, MiForm, MiHistory, MiImage, MiKeyboard, MiLayers, MiMarkdown, MiPagePlus, MiPaper, MiPaste, MiPdf, MiPrint,
  MiScan, MiScrollH, MiScrollV, MiSignature, MiSpace, MiSplit, MiTemplate, MiTrash, MiUnlock, MiVideo, MiZoomIn, MiZoomOut,
} from '../components/MenuIcons'
import { FindBar } from './FindBar'
import {
  ElementsPanel, nearRuler, normalizeClip, saveElement, snapToRuler, StickyLayer, STICKY_COLORS, TapeLayer, Ruler, ZoomWindow,
  type RulerState, type ZoomBox,
} from './Extras'
import { PasswordDialog } from '../components/PasswordDialog'
import { CropDialog, applyCrop } from '../components/CropDialog'
import { MathDialog, type MathResult } from '../components/MathDialog'
import { GraphDialog, GRAPH_H, GRAPH_W } from '../components/GraphDialog'
import { graphImage, type GraphSpec } from '../lib/graph'
import { latexToImage } from '../lib/math'
import { snapHighlight, textLinesNow, warmPdfText } from '../lib/hlsnap'
import { checkLock, isUnlocked, markUnlocked } from '../lib/lock'
import { searchPage, type Hit } from '../lib/search'
import { getOcrLang, needsOcr, ocrKey, OCR_LANGUAGES, recognizePage, recognizeStrokes, setOcrLang } from '../lib/ocr'
import { Sidebar, type PageAction } from './Sidebar'
import { download, exportPdf, pageToPng, printPages, safeName } from '../lib/export'
import { copyPagesTo, pdfToPages } from '../lib/importers'
import { getFile, saveFile } from '../lib/files'
import { attachAt, pruneLinks, routeConnectors, snapMove } from '../lib/diagram'
import { hiddenLayers, isHidden, layerOrder, layerView, tagNew, withoutHidden } from '../lib/layers'
import { ReplayDialog } from '../components/ReplayDialog'
import { TUTOR_LAYER, tutorLayerId } from '../lib/tutor'
import { LayersPanel } from './LayersPanel'
import { GalleryDialog } from './Gallery'
import { templatePage } from '../lib/gallery'
import { AiPanel, SpellMarks, type AiTab, type SelectionSnapshot, type SpellMark } from './AiPanel'
import { canvasToImage, markdownToPlain, transcribe } from '../lib/ai'
import { textToPages } from '../lib/office'
import { hasFormFields, openPdfData } from '../lib/pdf'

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
  | { kind: 'draw'; pointerId: number; pageId: string; stroke: Stroke; snapped: boolean; holdTimer?: number; holdAt?: [number, number]; ruler?: boolean }
  | { kind: 'laser'; pointerId: number; pageId: string }
  | { kind: 'tape'; pointerId: number; pageId: string; start: [number, number]; end: [number, number] }
  | { kind: 'shape'; pointerId: number; pageId: string; start: [number, number]; stroke: Stroke }
  | { kind: 'erase'; pointerId: number; before: Map<string, Page> }
  | { kind: 'lasso'; pointerId: number; pageId: string; path: [number, number][] }
  | { kind: 'move'; pointerId: number; pageId: string; base: Page; start: [number, number]; startScreen: [number, number]; t: Transform }
  | { kind: 'scale'; pointerId: number; pageId: string; base: Page; box: Box; corner: string; t: Transform }
  | { kind: 'space'; pointerId: number; pageId: string; base: Page; y0: number; dy: number }
  | { kind: 'rotate'; pointerId: number; pageId: string; base: Page; cx: number; cy: number; a0: number; t: Transform }
  | { kind: 'pan'; pointerId: number; x: number; y: number; sx?: number; sy?: number; touch?: boolean }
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
    ...(page.images ?? []).filter((i) => sel.images.has(i.id)).map(imageBox),
  ])
}

/** Whiteboards grow to the right and down when content comes near an edge. */
const GROW_MARGIN = 400
const GROW_STEP = 1600
function growBoard(page: Page): Page {
  const box = unionBox([...page.strokes.map(strokeBox), ...(page.texts ?? []).map(textBox), ...(page.images ?? []).map(imageBox), ...(page.stickies ?? [])])
  if (!box) return page
  const w = pageW(page)
  const h = pageH(page)
  const nw = box.x + box.w > w - GROW_MARGIN ? w + GROW_STEP : w
  const nh = box.y + box.h > h - GROW_MARGIN ? h + GROW_STEP : h
  return nw === w && nh === h ? page : { ...page, w: nw, h: nh }
}

/** Moves everything that starts below y0 down by dy (up when dy is negative): "insert space". */
function shiftBelow(page: Page, y0: number, dy: number): Page {
  const below = (top: number) => top >= y0
  return {
    ...page,
    strokes: page.strokes.map((s) => (below(strokeBox(s).y) ? { ...s, points: s.points.map(([x, y, p]) => [x, y + dy, p] as Point) } : s)),
    texts: page.texts?.map((t) => (below(t.y) ? { ...t, y: t.y + dy } : t)),
    images: page.images?.map((i) => (below(i.y) ? { ...i, y: i.y + dy } : i)),
    stickies: page.stickies?.map((n) => (below(n.y) ? { ...n, y: n.y + dy } : n)),
    tapes: page.tapes?.map((n) => (below(n.y) ? { ...n, y: n.y + dy } : n)),
  }
}

/** The colour of the page at a point, as #rrggbb (null over blank paper). */
async function sampleColor(page: Page, x: number, y: number) {
  const c = await renderPage(page, 1, { background: true })
  const d = c.getContext('2d')!.getImageData(Math.round(x), Math.round(y), 1, 1).data
  if (d[3] === 0) return null
  return '#' + [d[0], d[1], d[2]].map((v) => v.toString(16).padStart(2, '0')).join('')
}

/** Angle (degrees) of the best-fit line through handwriting, used to straighten it. */
function inkSlope(strokes: Stroke[]) {
  const pts = strokes.flatMap((s) => s.points)
  if (pts.length < 4) return 0
  const mx = pts.reduce((a, p) => a + p[0], 0) / pts.length
  const my = pts.reduce((a, p) => a + p[1], 0) / pts.length
  let sxx = 0
  let sxy = 0
  for (const [x, y] of pts) {
    sxx += (x - mx) ** 2
    sxy += (x - mx) * (y - my)
  }
  return sxx ? (Math.atan(sxy / sxx) * 180) / Math.PI : 0
}

function applyTransform(page: Page, sel: Selection, t: Transform): Page {
  return {
    ...page,
    strokes: page.strokes.map((s) => (sel.strokes.has(s.id) ? transformStroke(s, t) : s)),
    texts: page.texts?.map((x) => (sel.texts.has(x.id) ? transformText(x, t) : x)),
    images: page.images?.map((x) => (sel.images.has(x.id) ? transformImage(x, t) : x)),
  }
}

/** The selected equation or graph, when that is the whole selection. */
function selectedSpecial(page: Page | undefined, sel: Selection): ImageItem | undefined {
  if (!page || sel.images.size !== 1 || sel.strokes.size || sel.texts.size) return undefined
  const im = page.images?.find((i) => sel.images.has(i.id))
  return im && (im.math || im.graph) ? im : undefined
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

/** Set by library search so the editor opens with find showing this query. */
export const FIND_KEY = 'gutnotes.find'

type FindHit = Hit & { pageIndex: number }

export function Editor({ id, pageId: startPageId }: { id: string; pageId?: string }) {
  const [nb, setNb] = useState<Notebook | null>(null)
  const [pages, setPages] = useState<Page[]>([])
  const [missing, setMissing] = useState(false)
  const [tool, setToolState] = useState<Tool>('pen')
  useEffect(() => {
    // Load PDF text in the background so highlights can follow it as soon as they're drawn.
    if (tool === 'highlighter' || tool === 'lasso') pages.forEach(warmPdfText)
  }, [tool, pages])
  const [settings, setSettings] = useState<ToolSettings>(() => ({ ...DEFAULT_SETTINGS, ...loadPref('tools', {}) }))
  const [zoom, setZoom] = useState(() => loadPref('zoom', 0))
  const compact = useMedia(COMPACT)
  const phone = useMedia(PHONE)
  const [stylusOnly, setStylusOnly] = useState(() => loadPref('stylusOnly', false))
  const [currentPage, setCurrentPage] = useState(0)
  const [, setHistoryTick] = useState(0)
  const [pagesMenu, setPagesMenu] = useState(false)
  const [templateDialog, setTemplateDialog] = useState(false)
  const [confirmDelete, setConfirmDelete] = useState<number | null>(null)
  const [sidebar, setSidebar] = useState(() => loadPref('sidebar', false))
  const [horizontal, setHorizontal] = useState(() => loadPref('horizontal', false))
  const [busy, setBusy] = useState<string | null>(null)
  const toastTimer = useRef(0)
  const showToast = (msg: string) => {
    setBusy(msg)
    window.clearTimeout(toastTimer.current)
    toastTimer.current = window.setTimeout(() => setBusy(null), 2200)
  }
  const [pickNotebook, setPickNotebook] = useState<{ title: string; onPick: (n: Notebook) => void } | null>(null)
  const openSplitPicker = () =>
    setPickNotebook({
      title: 'Open beside this notebook',
      onPick: (n) => {
        localStorage.setItem(splitKey(id), n.id)
        setSplitWith(n.id)
      },
    })
  const [prompt, setPrompt] = useState<{ title: string; label: string; initial: string; onSubmit: (v: string) => void } | null>(null)
  const pdfInput = useRef<HTMLInputElement>(null)
  const [selection, setSelection] = useState<Selection | null>(null)
  const [editingText, setEditingText] = useState<{ pageId: string; id: string; before: Page } | null>(null)
  const [cropping, setCropping] = useState<{ pageId: string; id: string } | null>(null)
  /** The equation or graph dialog: `id` set when editing one already on the page. */
  const [mathEdit, setMathEdit] = useState<{ pageId?: string; id?: string } | null>(null)
  const [graphEdit, setGraphEdit] = useState<{ pageId?: string; id?: string } | null>(null)
  const [pdfTextSel, setPdfTextSel] = useState<{ pageId: string; lines: TextLine[]; x: number; y: number } | null>(null)
  /** Insert space: the next vertical drag on a page pushes everything below down (or pulls it up). */
  const [spaceMode, setSpaceMode] = useState(false)
  /** Eyedropper: the next tap on a page picks that colour for this setting. */
  const eyedrop = useRef<null | 'penColor' | 'hlColor' | 'textColor'>(null)
  const [eyedropOn, setEyedropOn] = useState(false)
  // Alignment and list buttons also change the text box being (or just) edited.
  const lastTextRef = useRef<{ pageId: string; id: string } | null>(null)
  const toolRef = useRef(tool)
  toolRef.current = tool
  useEffect(() => {
    if (editingText) lastTextRef.current = { pageId: editingText.pageId, id: editingText.id }
  }, [editingText])
  useEffect(() => {
    const ed = lastTextRef.current
    const page = ed && getPage(ed.pageId)
    if (!ed || !page || toolRef.current !== 'text') return
    commit(
      {
        ...page,
        texts: page.texts?.map((t) =>
          t.id === ed.id
            ? { ...t, align: settings.textAlign === 'left' ? undefined : settings.textAlign, list: settings.textList === 'none' ? undefined : settings.textList }
            : t,
        ),
      },
    )
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [settings.textAlign, settings.textList])
  const [findOpen, setFindOpen] = useState(false)
  const [shareOpen, setShareOpen] = useState(false)
  // Bumped when the share dialog closes, so sharing (or unsharing) joins or leaves the live room without a reload.
  const [shareRev, setShareRev] = useState(0)
  const [commentsOpen, setCommentsOpen] = useState(false)
  const [placingComment, setPlacingComment] = useState(false)
  const [activeComment, setActiveComment] = useState<string | null>(null)
  const [commentDraft, setCommentDraft] = useState<{ pageId: string; x: number; y: number } | null>(null)
  const comments = useComments(nb?.id)
  const openComments = comments.comments.filter((c) => !c.parentId && !c.resolved).length
  const live = useLive(nb?.id, undefined, {
    onInk: (pid, st) => {
      const page = pagesRef.current.find((p) => p.id === pid)
      const stroke = st as Stroke
      if (!page || !stroke?.id || page.strokes.some((x) => x.id === stroke.id)) return
      liveInk.current.set(stroke.id, { pageId: pid, stroke, at: Date.now() })
      pagesRef.current = pagesRef.current.map((p) => (p.id === pid ? { ...p, strokes: [...p.strokes, stroke] } : p))
      rememberStrokes(pagesRef.current.find((p) => p.id === pid)!)
      setPages(pagesRef.current)
    },
    onErase: (pid, ids) => {
      const gone = new Set(ids)
      for (const id of ids) liveInk.current.delete(id)
      pagesRef.current = pagesRef.current.map((p) => (p.id === pid ? { ...p, strokes: p.strokes.filter((x) => !gone.has(x.id)) } : p))
      setPages(pagesRef.current)
    },
    onChanged: () => void syncNow(),
  }, shareRev)
  const liveRef = useRef(live)
  liveRef.current = live
  useEffect(() => onPushed(() => liveRef.current.sendChanged()), [])
  const [findQuery, setFindQuery] = useState('')
  const [findHits, setFindHits] = useState<FindHit[]>([])
  const [findIndex, setFindIndex] = useState(0)
  const [searching, setSearching] = useState(false)
  const [indexing, setIndexing] = useState(0)
  const [ocrLang, setOcrLangState] = useState(getOcrLang)
  const [langDialog, setLangDialog] = useState(false)
  const [readOnly, setReadOnly] = useState(false)
  const [presenting, setPresenting] = useState(false)
  const [ruler, setRuler] = useState<RulerState | null>(null)
  const rulerRef = useRef(ruler)
  rulerRef.current = ruler
  const [zoomBox, setZoomBox] = useState<ZoomBox | null>(null)
  const [elementsOpen, setElementsOpen] = useState(false)
  const [revealed, setRevealed] = useState<Set<string>>(new Set())
  const editorRef = useRef<HTMLDivElement>(null)
  const laser = useRef<{ pageId: string; pts: { x: number; y: number; t: number }[]; raf: number } | null>(null)
  const stickyBase = useRef(new Map<string, Page>())
  const [timerOpen, setTimerOpen] = useState(false)
  const [audioOpen, setAudioOpen] = useState(false)
  const recorder = useRef<Recorder | null>(null)
  const [recStart, setRecStart] = useState(0)
  const [playback, setPlayback] = useState<Playback | null>(null)
  const [seek, setSeek] = useState<{ id: string; at: number } | null>(null)
  const [cardDraft, setCardDraft] = useState<Partial<Flashcard> | null>(null)
  const [studyOpen, setStudyOpen] = useState(false)
  const [helpOpen, setHelpOpen] = useState(false)
  const [replayOpen, setReplayOpen] = useState(false)
  const [historyOpen, setHistoryOpen] = useState(false)
  const [signOpen, setSignOpen] = useState(false)
  const [formMode, setFormMode] = useState(false)
  const [hasForms, setHasForms] = useState(false)
  const [splitWith, setSplitWith] = useState<string | null>(() => localStorage.getItem(splitKey(id)))
  // Offer "Fill in PDF form" only for notebooks with fillable PDF pages.
  const pdfKey = pages.map((p) => (p.pdf ? `${p.pdf.fileId}:${p.pdf.index}` : '')).filter(Boolean).join()
  useEffect(() => {
    let alive = true
    if (!pdfKey) return
    void hasFormFields(pagesRef.current).then((v) => alive && setHasForms(v))
    return () => void (alive = false)
  }, [pdfKey])
  const [aiOpen, setAiOpen] = useState(false)
  const [layersOpen, setLayersOpen] = useState(false)
  const [galleryOpen, setGalleryOpen] = useState(false)
  const [activeLayer, setActiveLayer] = useState('')
  const activeLayerRef = useRef('')
  activeLayerRef.current = activeLayer
  const hiddenRef = useRef<Set<string>>(new Set())
  const [aiTab, setAiTab] = useState<AiTab>('ask')
  const [spellMarks, setSpellMarks] = useState<Record<string, SpellMark[]>>({})
  /** A stylus button (S Pen, eraser end) turns the pen into an eraser for that stroke. */
  const stylusErase = useRef(false)

  const scrollerRef = useRef<HTMLDivElement>(null)
  const stackRef = useRef<HTMLDivElement>(null)
  const handles = useRef(new Map<string, PageHandle>())
  const pagesRef = useRef(pages)
  pagesRef.current = pages
  /** Every stroke id each page has shown in this session, so saving can tell "erased here" from "not seen yet". */
  const seenStrokes = useRef(new Map<string, Set<string>>())
  const seenPages = useRef(new WeakSet<Page>())
  const rememberStrokes = (p: Page) => {
    if (seenPages.current.has(p)) return
    seenPages.current.add(p)
    let set = seenStrokes.current.get(p.id)
    if (!set) seenStrokes.current.set(p.id, (set = new Set()))
    for (const st of p.strokes) set.add(st.id)
  }
  for (const p of pages) rememberStrokes(p)
  /** Ink collaborators drew live that may not have reached the server yet. */
  const liveInk = useRef(new Map<string, { pageId: string; stroke: Stroke; at: number }>())
  const nbRef = useRef(nb)
  nbRef.current = nb
  const selRef = useRef(selection)
  selRef.current = selection
  const undoStack = useRef<Action[]>([])
  const redoStack = useRef<Action[]>([])
  const gesture = useRef<Gesture>(null)
  const touches = useRef(new Map<number, { x: number; y: number }>())
  const palm = useRef(new PalmGuard())
  const lastEnd = useRef<LastEnd | null>(null)
  const lastMultiTap = useRef<{ fingers: number; at: number } | null>(null)
  const anchor = useRef<{ sx: number; sy: number; screenX: number; screenY: number } | null>(null)
  const dirty = useRef(new Set<string>())
  /** Pages being written to local storage right now (page id → saves in flight). */
  const saving = useRef(new Map<string, number>())
  /** Local edits not yet in local storage: a copy read back from storage would lose them. */
  const unsaved = (pid: string) => dirty.current.has(pid) || saving.current.has(pid)
  const saveTimer = useRef<number | undefined>(undefined)
  const spaceDown = useRef(false)
  const pasteCount = useRef(0)
  const currentZoom = useRef(zoom)
  currentZoom.current = zoom
  const currentPageRef = useRef(currentPage)
  currentPageRef.current = currentPage

  const set = useCallback((patch: Partial<ToolSettings>) => setSettings((s) => ({ ...s, ...patch })), [])
  const prevTool = useRef<Tool>('pen')
  const setTool = useCallback((t: Tool) => {
    setToolState((cur) => {
      if (cur !== t && cur !== 'eraser') prevTool.current = cur
      return t
    })
    if (t !== 'lasso') setSelection(null)
    setPdfTextSel(null)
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
  // No text selection, loupe, callout or context menu from pressing and holding on the page.
  const unhold = useRef<(() => void) | null>(null)
  const scrollerEl = useCallback((el: HTMLDivElement | null) => {
    scrollerRef.current = el
    unhold.current?.()
    unhold.current = el ? suppressPressAndHold(el, () => toolRef.current === 'text') : null
  }, [])
  useEffect(() => savePref('sidebar', sidebar), [sidebar])
  useEffect(() => savePref('horizontal', horizontal), [horizontal])
  useEffect(() => {
    if (zoom) savePref('zoom', zoom)
  }, [zoom])

  // ---------- saving ----------
  const flush = useCallback(async () => {
    window.clearTimeout(saveTimer.current)
    const ids = [...dirty.current]
    dirty.current.clear()
    const toSave = pagesRef.current.filter((p) => ids.includes(p.id))
    toSave.forEach(rememberStrokes)
    if (toSave.length) {
      for (const id of ids) saving.current.set(id, (saving.current.get(id) ?? 0) + 1)
      const saved = await store.putPages(toSave, seenStrokes.current).finally(() => {
        for (const id of ids) {
          const n = (saving.current.get(id) ?? 1) - 1
          if (n > 0) saving.current.set(id, n)
          else saving.current.delete(id)
        }
      })
      // Strokes that reached this device by sync while the page had unsaved edits.
      const extra = new Map<string, Stroke[]>()
      saved.forEach((sp, i) => {
        if (sp.strokes.length !== toSave[i].strokes.length) extra.set(sp.id, sp.strokes.slice(toSave[i].strokes.length))
      })
      if (extra.size) {
        pagesRef.current = pagesRef.current.map((p) => {
          const add = extra.get(p.id)?.filter((st) => !p.strokes.some((x) => x.id === st.id))
          return add?.length ? { ...p, strokes: [...p.strokes, ...add] } : p
        })
        setPages(pagesRef.current)
      }
    }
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

  /**
   * A collaborator's live ink can show up here before their save reaches the
   * server. When a synced copy of the page arrives without it, keep it on
   * screen for a while instead of flickering it away.
   */
  const keepLiveInk = (p: Page): Page => {
    const now = Date.now()
    const have = new Set(p.strokes.map((x) => x.id))
    const erased = new Set(p.removedStrokeIds ?? [])
    const add: Stroke[] = []
    for (const [id, li] of liveInk.current) {
      if (now - li.at > 60_000 || have.has(id) || erased.has(id)) liveInk.current.delete(id)
      else if (li.pageId === p.id) add.push(li.stroke)
    }
    return add.length ? { ...p, strokes: [...p.strokes, ...add] } : p
  }

  // Changes synced from other devices or collaborators show up while the notebook is open.
  // Pages with unsaved local edits are left alone; their merge happens on the next sync.
  useEffect(
    () =>
      store.onRemoteChange(async (items) => {
        const nbNow = nbRef.current
        if (!nbNow) return
        const nbItem = items.find((i) => i.kind === 'notebook' && i.id === nbNow.id)
        if (nbItem?.deleted) return go.library(nbNow.folderId)
        const touched = items.filter((i) => i.kind === 'page' && pagesRef.current.some((p) => p.id === i.id) && !unsaved(i.id))
        // A synced copy never drops strokes drawn here that it doesn't have yet (writing fast while a sync lands).
        const merge = (fresh: Page) => {
          const local = pagesRef.current.find((p) => p.id === fresh.id)
          return keepLiveInk(local ? keepLocalStrokes(local, fresh) : fresh)
        }
        if (nbItem && !dirty.current.size && !saving.current.size) {
          const fresh = await store.getNotebook(nbNow.id)
          if (!fresh) return
          nbRef.current = fresh
          setNb(fresh)
          if (fresh.pageIds.join() !== pagesRef.current.map((p) => p.id).join()) {
            const pagesNow = await store.getPages(fresh)
            pagesRef.current = pagesNow.map((p) => (unsaved(p.id) ? (pagesRef.current.find((x) => x.id === p.id) ?? merge(p)) : merge(p)))
            setPages(pagesRef.current)
            return
          }
        }
        if (!touched.length) return
        const fresh = new Map<string, Page>()
        for (const t of touched) {
          const pg = await store.getPage(t.id)
          if (pg && !unsaved(t.id)) fresh.set(t.id, pg)
        }
        if (!fresh.size) return
        pagesRef.current = pagesRef.current.map((p) => (fresh.has(p.id) && !unsaved(p.id) ? merge(fresh.get(p.id)!) : p))
        setPages(pagesRef.current)
      }),
    [],
  )

  /**
   * Replaces a page in state. `save` marks it for saving. `base` is the copy of
   * the page that `next` was made from, when that may be older than what's on
   * screen now (undo, lasso moves): ink collaborators added or erased since then
   * is carried over instead of being wiped out. Returns the page as stored.
   */
  const putPage = useCallback(
    (nextIn: Page, save = true, base?: Page): Page => {
      const prev = pagesRef.current.find((p) => p.id === nextIn.id)
      const next = base && prev ? rebasePage(base, nextIn, prev) : nextIn
      if (prev) rememberStrokes(prev)
      if (save && prev && prev.strokes !== next.strokes && liveRef.current.connected) {
        // Show collaborators new ink and erasing right away; saving goes through sync.
        const before = new Set(prev.strokes.map((x) => x.id))
        const after = new Set(next.strokes.map((x) => x.id))
        for (const st of next.strokes) if (!before.has(st.id)) liveRef.current.sendInk(next.id, st)
        const erased = prev.strokes.filter((x) => !after.has(x.id)).map((x) => x.id)
        if (erased.length) liveRef.current.sendErase(next.id, erased)
      }
      pagesRef.current = pagesRef.current.map((p) => (p.id === next.id ? next : p))
      setPages(pagesRef.current)
      if (save) markDirty(next.id)
      return next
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
      const routed = routeConnectors(pruneLinks(tagNew(prev, next, activeLayerRef.current)))
      const grown = nbRef.current?.kind === 'whiteboard' ? growBoard(routed) : routed
      const stored = putPage(grown, true, prev)
      pushAction([{ pageId: next.id, before: prev, after: stored }])
    },
    [putPage, pushAction],
  )

  const undo = useCallback(() => {
    const a = undoStack.current.pop()
    if (!a) return
    for (const c of a) putPage(c.before, true, c.after)
    redoStack.current.push(a)
    setSelection(null)
    setHistoryTick((t) => t + 1)
  }, [putPage])
  const redo = useCallback(() => {
    const a = redoStack.current.pop()
    if (!a) return
    for (const c of a) putPage(c.after, true, c.before)
    undoStack.current.push(a)
    setSelection(null)
    setHistoryTick((t) => t + 1)
  }, [putPage])

  // ---------- handwriting recognition (background) ----------
  // Results are cached by content so undo/redo doesn't read a page twice.
  const ocrCache = useRef(new Map<string, NonNullable<Page['ocr']>>())
  const ocrRunning = useRef(false)
  useEffect(() => {
    if (ocrLang === 'off' || !nb) return
    const timer = window.setTimeout(async () => {
      if (ocrRunning.current) return
      ocrRunning.current = true
      try {
        for (;;) {
          const todo = pagesRef.current.filter((p) => needsOcr(p, ocrLang))
          setIndexing(todo.length)
          const page = todo[0]
          if (!page) break
          let res = ocrCache.current.get(`${ocrLang}:${ocrKey(page)}`)
          if (!res) {
            try {
              res = await recognizePage(page, ocrLang)
            } catch (err) {
              console.warn('Handwriting recognition failed', err)
              break
            }
            ocrCache.current.set(`${res.lang}:${res.key}`, res)
          }
          const latest = pagesRef.current.find((p) => p.id === page.id)
          if (!latest) continue
          if (needsOcr({ ...latest, ocr: res }, ocrLang)) continue // changed while reading; go again
          const next = { ...latest, ocr: res }
          const stored = putPage(next, false)
          await store.putPages([stored], seenStrokes.current)
        }
      } finally {
        ocrRunning.current = false
        setIndexing(0)
      }
    }, 2500)
    return () => window.clearTimeout(timer)
  }, [pages, ocrLang, nb, putPage])

  // ---------- find in notebook ----------
  useEffect(() => {
    if (!findOpen) return
    const q = findQuery.trim()
    if (!q) {
      setFindHits([])
      return
    }
    let cancelled = false
    setSearching(true)
    const timer = window.setTimeout(async () => {
      const out: FindHit[] = []
      const list = pagesRef.current
      for (let i = 0; i < list.length; i++) {
        for (const h of await searchPage(list[i], q)) out.push({ ...h, pageIndex: i })
        if (cancelled) return
      }
      out.sort((a, b) => a.pageIndex - b.pageIndex || a.box.y - b.box.y || a.box.x - b.box.x)
      setFindHits(out)
      setFindIndex((i) => Math.min(i, Math.max(0, out.length - 1)))
      setSearching(false)
    }, 200)
    return () => {
      cancelled = true
      window.clearTimeout(timer)
    }
  }, [findOpen, findQuery, pages])

  const showHit = (h: FindHit | undefined) => {
    if (!h) return
    const el = handles.current.get(h.pageId)?.el
    const scroller = scrollerRef.current
    if (!el || !scroller) return
    const z = currentZoom.current
    const pr = el.getBoundingClientRect()
    const sr = scroller.getBoundingClientRect()
    scroller.scrollTo({
      left: scroller.scrollLeft + pr.left - sr.left + h.box.x * z - scroller.clientWidth / 2,
      top: scroller.scrollTop + pr.top - sr.top + h.box.y * z - scroller.clientHeight / 3,
      behavior: 'smooth',
    })
  }
  const stepFind = (dir: 1 | -1) => {
    if (!findHits.length) return
    const i = (findIndex + dir + findHits.length) % findHits.length
    setFindIndex(i)
    showHit(findHits[i])
  }

  // Opening from a library search result: jump to the page and show the query.
  const startedAt = useRef(false)
  useEffect(() => {
    if (startedAt.current || !zoom || !pages.length) return
    startedAt.current = true
    const q = sessionStorage.getItem(FIND_KEY)
    sessionStorage.removeItem(FIND_KEY)
    if (q) {
      setFindQuery(q)
      setFindOpen(true)
    }
    if (startPageId && pages.some((p) => p.id === startPageId))
      requestAnimationFrame(() => handles.current.get(startPageId)?.el.scrollIntoView({ block: 'start', inline: 'center' }))
    else {
      // Reopen where this notebook was left.
      const pos = readPosition(id)
      if (pos && pages.some((p) => p.id === pos.pageId))
        requestAnimationFrame(() => {
          const el = handles.current.get(pos.pageId)?.el
          const sc = scrollerRef.current
          if (!el || !sc) return
          sc.scrollTop += el.getBoundingClientRect().top - sc.getBoundingClientRect().top + pos.offset * el.getBoundingClientRect().height
        })
    }
  }, [zoom, pages, startPageId, id])
  // When a search arrives with a target page, select the first match on it.
  const pendingHitPage = useRef(startPageId)
  useEffect(() => {
    if (!pendingHitPage.current || !findHits.length) return
    const i = findHits.findIndex((h) => h.pageId === pendingHitPage.current)
    pendingHitPage.current = undefined
    if (i >= 0) {
      setFindIndex(i)
      showHit(findHits[i])
    }
  }, [findHits])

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
    const r = scroller.getBoundingClientRect()
    const mid = horizontalRef.current ? r.left + scroller.clientWidth / 2 : r.top + scroller.clientHeight / 2
    let best = 0
    pagesRef.current.forEach((p, i) => {
      const h = handles.current.get(p.id)
      if (!h) return
      const pr = h.el.getBoundingClientRect()
      if ((horizontalRef.current ? pr.left : pr.top) <= mid) best = i
    })
    setCurrentPage(best)
    const p = pagesRef.current[best]
    const h = p && handles.current.get(p.id)
    if (h && nbRef.current) {
      const pr = h.el.getBoundingClientRect()
      savePosition(nbRef.current.id, p.id, (r.top - pr.top) / Math.max(1, pr.height))
    }
  }, [])
  const horizontalRef = useRef(horizontal)
  horizontalRef.current = horizontal
  useEffect(updateCurrentPage, [pages.length, zoom, horizontal, updateCurrentPage])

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
    // The pen-hover dot leaves alpha behind; without this, live ink looked faded.
    ctx.globalAlpha = 1
    ctx.globalCompositeOperation = 'source-over'
    ctx.clearRect(0, 0, h.live.width, h.live.height)
    const s = h.live.width / h.w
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
    const tapes = page.tapes?.filter((t) => !(px > t.x - r && px < t.x + t.w + r && py > t.y - r && py < t.y + t.h + r))
    if (tapes && tapes.length !== page.tapes?.length) changed = true
    for (const s of page.strokes) {
      if (s.locked || isHidden(s, hiddenRef.current) || (settings.eraseHighlighterOnly && s.tool !== 'highlighter')) {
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
    putPage({ ...page, strokes, tapes })
  }

  // ---------- selection ----------
  // ---------- circle to select ----------
  const [circleOffer, setCircleOffer] = useState<{ pageId: string; strokeId: string; path: [number, number][]; x: number; y: number } | null>(null)
  const circleTimer = useRef(0)
  /** After a closed loop drawn around something with the pen, offers to turn it into a selection. */
  const offerCircleSelect = (page: Page, s: Stroke) => {
    const pts = s.points
    if (pts.length < 12) return false
    const b = strokeBox(s)
    if (b.w < 30 || b.h < 30) return false
    let len = 0
    for (let i = 1; i < pts.length; i++) len += Math.hypot(pts[i][0] - pts[i - 1][0], pts[i][1] - pts[i - 1][1])
    const gap = Math.hypot(pts[0][0] - pts[pts.length - 1][0], pts[0][1] - pts[pts.length - 1][1])
    if (gap > Math.max(30, len * 0.12) || len < (b.w + b.h) * 1.4) return false
    const path = pts.map(([x, y]) => [x, y] as [number, number])
    if (!selectInLasso(page.id, path)) return false
    window.clearTimeout(circleTimer.current)
    setCircleOffer({ pageId: page.id, strokeId: s.id, path, x: b.x + b.w, y: b.y + b.h })
    circleTimer.current = window.setTimeout(() => setCircleOffer(null), 4000)
    return true
  }
  const acceptCircle = () => {
    const o = circleOffer
    setCircleOffer(null)
    const page = o && getPage(o.pageId)
    if (!o || !page) return
    commit({ ...page, strokes: page.strokes.filter((s) => s.id !== o.strokeId) })
    setToolState('lasso')
    setSelection(selectInLasso(o.pageId, o.path))
  }

  const selectInLasso = (pid: string, path: [number, number][]) => {
    const page = getPage(pid)
    if (!page || path.length < 3) return null
    const sel = emptySel(pid)
    const hid = hiddenRef.current
    for (const s of page.strokes) {
      if (s.locked || isHidden(s, hid)) continue
      const inside = s.points.filter(([x, y]) => pointInPolygon(x, y, path)).length
      if (inside / s.points.length >= 0.5) sel.strokes.add(s.id)
    }
    for (const t of page.texts ?? []) {
      const b = textBox(t)
      if (!isHidden(t, hid) && pointInPolygon(b.x + b.w / 2, b.y + b.h / 2, path)) sel.texts.add(t.id)
    }
    for (const im of page.images ?? []) {
      if (im.locked || isHidden(im, hid)) continue
      if (pointInPolygon(im.x + im.w / 2, im.y + im.h / 2, path)) sel.images.add(im.id)
    }
    return selCount(sel) ? sel : null
  }

  const selectionAction = (a: 'copy' | 'cut' | 'duplicate' | 'delete' | 'front' | 'back' | 'lock' | 'element') => {
    const sel = selRef.current
    const page = sel && getPage(sel.pageId)
    if (!sel || !page) return
    const clip = takeSelection(page, sel)
    if (a === 'lock') {
      commit({
        ...page,
        strokes: page.strokes.map((s) => (sel.strokes.has(s.id) ? { ...s, locked: true } : s)),
        images: page.images?.map((i) => (sel.images.has(i.id) ? { ...i, locked: true } : i)),
      })
      setSelection(null)
      flash('Locked. Unlock from the More menu.')
      return
    }
    if (a === 'element') {
      const box = selectionBox(page, sel)
      if (!box) return
      void saveElement(normalizeClip(clip, box), box.w, box.h).then(() => flash('Saved to Elements'))
      return
    }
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

  const convertToText = async () => {
    const sel = selRef.current
    const page = sel && getPage(sel.pageId)
    if (!sel || !page) return
    const ink = page.strokes.filter((s) => sel.strokes.has(s.id) && s.tool === 'pen' && !s.shape)
    if (!ink.length) return
    setBusy('Reading handwriting…')
    let res
    try {
      res = await recognizeStrokes(ink)
    } catch (err) {
      console.warn(err)
    }
    if (!res?.lines.length) {
      setBusy("Couldn't read that handwriting")
      window.setTimeout(() => setBusy(null), 2000)
      return
    }
    setBusy(null)
    const latest = getPage(page.id)
    if (!latest) return
    const hs = res.lines.map((l) => l.h).sort((a, b) => a - b)
    const size = Math.round(Math.min(64, Math.max(12, hs[hs.length >> 1] * 0.8)))
    const t: TextBox = {
      id: newId(),
      x: res.box.x,
      y: res.box.y,
      w: Math.max(res.box.w, 80),
      text: res.lines.map((l) => l.t).join('\n'),
      color: ink[0].color,
      size,
      font: 'sans',
    }
    const gone = new Set(ink.map((s) => s.id))
    commit({ ...latest, strokes: latest.strokes.filter((s) => !gone.has(s.id)), texts: [...(latest.texts ?? []), t] })
    const next = emptySel(page.id)
    next.texts.add(t.id)
    setSelection(next)
  }

  const startRecording = async () => {
    try {
      const r = new Recorder()
      await r.start()
      recorder.current = r
      setRecStart(r.startedAt)
    } catch {
      flash('Microphone not available')
    }
  }
  const stopRecording = async () => {
    const r = recorder.current
    recorder.current = null
    setRecStart(0)
    const rec = await r?.stop()
    if (rec && nbRef.current) await saveNotebook({ ...nbRef.current, recordings: [...(nbRef.current.recordings ?? []), rec] })
  }
  useEffect(() => () => void recorder.current?.stop(), [])
  const cardFromSelection = async () => {
    const sel = selRef.current
    const page = sel && getPage(sel.pageId)
    const box = sel && page && selectionBox(page, sel)
    if (!sel || !page || !box) return
    const clip = normalizeClip(takeSelection(page, sel), box)
    const s = Math.min(2, 600 / Math.max(box.w, 1))
    const c = await renderPage({ ...page, id: 'card', w: box.w, h: box.h, pdf: undefined, bgFileId: undefined, links: [], tapes: [], stickies: [], ...clip }, s, { background: false })
    setCardDraft({ frontImg: c.toDataURL('image/png') })
  }
  /** The lasso selection as a picture plus its parts, for the AI. */
  const selectionSnapshot = async (): Promise<SelectionSnapshot | null> => {
    const sel = selRef.current
    const page = sel && getPage(sel.pageId)
    const box = sel && page && selectionBox(page, sel)
    if (!sel || !page || !box) return null
    const clip = takeSelection(page, sel)
    const s = Math.min(3, 1200 / Math.max(box.w, box.h, 1))
    const c = await renderPage({ ...page, id: 'sel', w: box.w, h: box.h, pdf: undefined, bgFileId: undefined, links: [], tapes: [], stickies: [], ...normalizeClip(clip, box) }, s, { background: false })
    return { page, box, image: canvasToImage(c, 1200), texts: clip.texts, ink: clip.strokes }
  }
  const openAi = (t: AiTab) => {
    setAiTab(t)
    setAiOpen(true)
    setCommentsOpen(false)
  }
  const transcribeRecording = async (r: Recording) => {
    const nbNow = nbRef.current
    if (!nbNow) return
    setBusy('Transcribing… this can take a minute')
    try {
      const f = await getFile(r.fileId)
      if (!f) throw new Error('The recording file is missing on this device.')
      const res = await transcribe(f.data)
      const body = `${markdownToPlain(res.summary)}\n\nTranscript\n\n${res.transcript}`
      const newPages = await textToPages(`Meeting notes: ${r.name}`, body, nbNow.id)
      await insertPages(pagesRef.current.length, newPages)
      setBusy(null)
      flash('Added meeting notes and the transcript at the end')
    } catch (e) {
      setBusy(null)
      flash(e instanceof Error ? e.message : 'Transcription failed')
    }
  }
  /** The single shape selected, if that's all the selection is: it gets dots to grow a diagram. */
  const soleShape = (() => {
    if (!selection || selection.texts.size || selection.images.size || selection.strokes.size !== 1) return null
    const page = pages.find((p) => p.id === selection.pageId)
    const s = page?.strokes.find((x) => selection.strokes.has(x.id))
    return s && s.shape && !s.link && page ? { page, s } : null
  })()
  const addLinkedShape = (dir: 'n' | 'e' | 's' | 'w') => {
    if (!soleShape) return
    const page = getPage(soleShape.page.id)
    const s = page?.strokes.find((x) => x.id === soleShape.s.id)
    if (!page || !s) return
    const b = strokeBox(s)
    const gap = 110
    const t = { dx: dir === 'e' ? b.w + gap : dir === 'w' ? -(b.w + gap) : 0, dy: dir === 's' ? b.h + gap : dir === 'n' ? -(b.h + gap) : 0, scale: 1, ox: 0, oy: 0 }
    const copy: Stroke = { ...transformStroke(s, t), id: newId(), locked: undefined }
    const arrow: Stroke = { id: newId(), tool: 'pen', color: s.color, size: Math.max(2, Math.min(4, s.size)), pressure: false, shape: true, points: s.points.slice(0, 2), link: { from: s.id, to: copy.id, arrow: true } }
    commit({ ...page, strokes: [...page.strokes, copy, arrow] })
    const next = emptySel(page.id)
    next.strokes.add(copy.id)
    setSelection(next)
  }
  /** Removes a layer and everything on it, as one undoable step for the page content. */
  const deleteLayer = (id: string) => {
    const n = nbRef.current
    if (!n || !id) return
    const changes = pagesRef.current
      .map((p) => {
        const strokes = p.strokes.filter((s) => s.layer !== id)
        const texts = p.texts?.filter((t) => t.layer !== id)
        const images = p.images?.filter((i) => i.layer !== id)
        if (strokes.length === p.strokes.length && texts?.length === p.texts?.length && images?.length === p.images?.length) return null
        return { pageId: p.id, before: p, after: { ...p, strokes, texts, images } }
      })
      .filter((c): c is NonNullable<typeof c> => !!c)
    for (const c of changes) putPage(c.after)
    pushAction(changes)
    if (activeLayerRef.current === id) setActiveLayer('')
    void saveNotebook({ ...n, layers: (n.layers ?? []).filter((l) => l.id !== id) })
  }
  /** The layer the AI tutor writes its marks on; created the first time it's needed. */
  const tutorLayer = async () => {
    const n = nbRef.current!
    const had = tutorLayerId(n)
    if (had) return had
    const id = newId()
    await saveNotebook({ ...n, layers: [...(n.layers ?? []), { id, name: TUTOR_LAYER }] })
    return id
  }
  const saveCards = (cards: Flashcard[]) => nbRef.current && void saveNotebook({ ...nbRef.current, cards })

  const flash = (msg: string) => {
    setBusy(msg)
    window.setTimeout(() => setBusy((b) => (b === msg ? null : b)), 1800)
  }
  /** The middle of what's on screen, in the current page's units. */
  const viewCenter = (): { page: Page; x: number; y: number } | null => {
    const page = pagesRef.current[currentPageRef.current]
    const sc = scrollerRef.current
    if (!page || !sc || !handles.current.get(page.id)) return null
    const r = sc.getBoundingClientRect()
    const [x, y] = toPage(page.id, r.left + r.width / 2, r.top + r.height / 2)
    return { page, x: Math.min(pageW(page) - 60, Math.max(60, x)), y: Math.min(pageH(page) - 60, Math.max(60, y)) }
  }
  const addSticky = () => {
    const c = viewCenter()
    if (!c) return
    const n: StickyNote = { id: newId(), x: c.x - 110, y: c.y - 90, w: 220, h: 180, color: STICKY_COLORS[0], text: '', rotation: -2 }
    commit({ ...c.page, stickies: [...(c.page.stickies ?? []), n] })
  }
  const stickyLive = (pid: string, n: StickyNote) => {
    const page = getPage(pid)
    if (!page) return
    if (!stickyBase.current.has(n.id)) stickyBase.current.set(n.id, page)
    putPage({ ...page, stickies: page.stickies?.map((x) => (x.id === n.id ? n : x)) }, false)
  }
  const stickyCommit = (pid: string, n: StickyNote | null, id: string) => {
    const page = getPage(pid)
    if (!page) return
    const before = stickyBase.current.get(id) ?? page
    stickyBase.current.delete(id)
    const stickies = n ? page.stickies?.map((x) => (x.id === id ? n : x)) : page.stickies?.filter((x) => x.id !== id)
    commit({ ...page, stickies }, before)
  }
  const insertClipAtCenter = (clip: Clip) => {
    const c = viewCenter()
    if (!c) return
    let w = 0
    let h = 0
    for (const s of clip.strokes) for (const [x, y] of s.points) (w = Math.max(w, x)), (h = Math.max(h, y))
    for (const t of clip.texts) (w = Math.max(w, t.x + t.w)), (h = Math.max(h, t.y + 40))
    for (const i of clip.images) (w = Math.max(w, i.x + i.w)), (h = Math.max(h, i.y + i.h))
    const [next, sel] = addClip(c.page, clip, c.x - w / 2, c.y - h / 2)
    commit(next)
    setToolState('lasso')
    setSelection(sel)
  }
  const insertSticker = (src: string) => {
    const c = viewCenter()
    if (!c) return
    const item: ImageItem = { id: newId(), src, x: c.x - 48, y: c.y - 48, w: 96, h: 96 }
    commit({ ...c.page, images: [...(c.page.images ?? []), item] })
    const sel = emptySel(c.page.id)
    sel.images.add(item.id)
    setToolState('lasso')
    setSelection(sel)
  }
  /** Puts a new picture in the middle of the view and selects it, so it can be moved and resized. */
  const placeAtCenter = (make: (c: { page: Page; x: number; y: number }) => ImageItem) => {
    const c = viewCenter()
    if (!c) return
    const item = make(c)
    // Don't land on top of something inserted the same way: step down until the spot is free.
    const others = c.page.images ?? []
    const ph = pageH(c.page)
    for (let n = 0; n < 12; n++) {
      const hit = others.find((o) => item.x < o.x + o.w && o.x < item.x + item.w && item.y < o.y + o.h && o.y < item.y + item.h)
      if (!hit || hit.y + hit.h + 16 + item.h > ph) break
      item.y = hit.y + hit.h + 16
    }
    commit({ ...c.page, images: [...others, item] })
    const sel = emptySel(c.page.id)
    sel.images.add(item.id)
    setToolState('lasso')
    setSelection(sel)
  }
  const isDarkPage = (pageId?: string) => {
    const p = pageId ? getPage(pageId) : pagesRef.current[currentPageRef.current]
    return p?.paperColor === 'dark' && !p.pdf && !p.bgFileId
  }
  const editedImage = (e: { pageId?: string; id?: string } | null) => {
    const page = e?.pageId ? getPage(e.pageId) : undefined
    return { page, im: e?.id ? page?.images?.find((i) => i.id === e.id) : undefined }
  }
  const saveMath = async (r: MathResult) => {
    const { page, im } = editedImage(mathEdit)
    setMathEdit(null)
    if (page && im) {
      // Keep any resizing the person did: scale the new picture the same way.
      let k = 1
      if (im.math) k = im.w / (await latexToImage(im.math.tex, im.math.color, im.math.size).then((o) => o.w, () => im.w))
      const w = r.w * k
      const h = r.h * k
      const next = { ...im, src: r.src, math: r.math, w, h, y: im.y + (im.h - h) / 2 }
      const fresh = getPage(page.id) ?? page
      commit({ ...fresh, images: fresh.images?.map((i) => (i.id === im.id ? next : i)) })
      setSelection(selRef.current ? { ...selRef.current } : null)
      return
    }
    placeAtCenter((c) => {
      // Shrink an equation wider than the page.
      const k = Math.min(1, (pageW(c.page) - 40) / r.w)
      const w = r.w * k
      const h = r.h * k
      return { id: newId(), x: Math.max(20, Math.min(pageW(c.page) - w - 20, c.x - w / 2)), y: c.y - h / 2, w, h, src: r.src, math: r.math }
    })
  }
  const saveGraph = (spec: GraphSpec) => {
    const { page, im } = editedImage(graphEdit)
    setGraphEdit(null)
    if (page && im) {
      // Redrawn at its size on the page, so text stays sharp after resizing.
      const next = { ...im, src: graphImage(spec, im.w, im.h), graph: spec, crop: undefined }
      commit({ ...page, images: page.images?.map((i) => (i.id === im.id ? next : i)) })
      setSelection(selRef.current ? { ...selRef.current } : null)
      return
    }
    placeAtCenter((c) => {
      const pw = pageW(c.page)
      const w = Math.min(GRAPH_W, pw - 40)
      const h = (w * GRAPH_H) / GRAPH_W
      const x = Math.min(pw - w - 20, Math.max(20, c.x - w / 2))
      return { id: newId(), x, y: Math.max(20, c.y - h / 2), w, h, src: graphImage(spec, w, h), graph: spec }
    })
  }
  const unlockAll = () => {
    const page = pagesRef.current[currentPageRef.current]
    if (!page) return
    commit({
      ...page,
      strokes: page.strokes.map((s) => (s.locked ? { ...s, locked: undefined } : s)),
      images: page.images?.map((i) => (i.locked ? { ...i, locked: undefined } : i)),
    })
  }
  // The laser trail fades out over a second, then the live layer is cleared.
  const laserFrame = () => {
    const L = laser.current
    if (!L) return
    const now = performance.now()
    L.pts = L.pts.filter((p) => now - p.t < 900)
    const lc = liveCtx(L.pageId)
    if (lc && L.pts.length > 1) {
      const z = currentZoom.current
      for (let i = 1; i < L.pts.length; i++) {
        const a = L.pts[i - 1]
        const b = L.pts[i]
        const k = 1 - (now - b.t) / 900
        lc.ctx.strokeStyle = `rgba(255,40,40,${k})`
        lc.ctx.shadowColor = 'rgba(255,60,60,0.9)'
        lc.ctx.shadowBlur = 10 / z
        lc.ctx.lineWidth = (5 * k + 1) / z
        lc.ctx.lineCap = 'round'
        lc.ctx.beginPath()
        lc.ctx.moveTo(a.x, a.y)
        lc.ctx.lineTo(b.x, b.y)
        lc.ctx.stroke()
      }
    }
    if (L.pts.length || gesture.current?.kind === 'laser') L.raf = requestAnimationFrame(laserFrame)
    else {
      clearLive(L.pageId)
      laser.current = null
    }
  }
  const togglePresent = async () => {
    if (document.fullscreenElement) {
      await document.exitFullscreen()
      return
    }
    setSidebar(false)
    setFindOpen(false)
    setToolState('laser')
    setPresenting(true)
    await editorRef.current?.requestFullscreen?.().catch(() => {})
    requestAnimationFrame(() => {
      const sc = scrollerRef.current
      const page = pagesRef.current[currentPageRef.current]
      if (sc && page) {
        zoomTo(Math.min((sc.clientHeight - 24) / pageH(page), (sc.clientWidth - 24) / pageW(page)))
        scrollToPage(page.id)
      }
    })
  }
  useEffect(() => {
    const on = () => {
      if (!document.fullscreenElement) setPresenting(false)
    }
    document.addEventListener('fullscreenchange', on)
    return () => document.removeEventListener('fullscreenchange', on)
  }, [])

  const recolorSelection = (color: string) => {
    const sel = selRef.current
    const page = sel && getPage(sel.pageId)
    if (!sel || !page) return
    commit({
      ...page,
      strokes: page.strokes.map((s) => (sel.strokes.has(s.id) ? { ...s, color, fill: s.fill ? `${color}33` : undefined } : s)),
      texts: page.texts?.map((t) => (sel.texts.has(t.id) ? { ...t, color } : t)),
    })
    // Typed equations are redrawn in the new colour.
    const eqs = (page.images ?? []).filter((i) => sel.images.has(i.id) && i.math)
    if (eqs.length)
      void Promise.all(eqs.map((i) => latexToImage(i.math!.tex, color, i.math!.size).then((r) => [i.id, r.src] as const, () => null))).then((done) => {
        const fresh = getPage(page.id)
        const srcs = new Map(done.filter((d) => d !== null))
        if (!fresh || !srcs.size) return
        commit({ ...fresh, images: fresh.images?.map((i) => (srcs.has(i.id) && i.math ? { ...i, src: srcs.get(i.id)!, math: { ...i.math, color } } : i)) })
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
    const PW = pageW(page)
    const PH = pageH(page)
    let w = Math.min(img.w, PW * 0.6)
    let h = (w * img.h) / img.w
    if (h > PH * 0.6) {
      h = PH * 0.6
      w = (h * img.w) / img.h
    }
    const item: ImageItem = {
      id: newId(),
      src: img.src,
      w,
      h,
      x: at ? at.x - w / 2 : (PW - w) / 2,
      y: at ? at.y - h / 2 : (PH - h) / 3,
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
  /** The pen came down while touches were in progress: those were the writing hand, so undo what they started. */
  const dropTouches = () => {
    if (!touches.current.size) return
    const ids = [...touches.current.keys()]
    for (const id of ids) palm.current.ignore(id)
    touches.current.clear()
    const g = gesture.current
    if (!g) return
    if (g.kind === 'pinch') {
      gesture.current = null
      setZoom(g.startZoom)
      return
    }
    if (!ids.includes(g.pointerId)) return
    if (g.kind === 'pan') {
      gesture.current = null
      const sc = scrollerRef.current
      if (sc && g.touch && g.sx !== undefined && g.sy !== undefined) {
        sc.scrollLeft = g.sx
        sc.scrollTop = g.sy
      }
      return
    }
    endGesture({ pointerId: g.pointerId, pointerType: 'touch', clientX: 0, clientY: 0 } as React.PointerEvent, true)
    gesture.current = null
  }

  const onPointerDown = (e: React.PointerEvent) => {
    if (e.pointerType === 'mouse' && e.button !== 0 && e.button !== 1) return
    const target = e.target as HTMLElement
    if (target.closest('textarea, .toolbar, .sel-bar')) return
    // Palm rejection: a hand resting on the screen while writing never draws, pans or zooms.
    if (palm.current.down(e)) return
    if (e.pointerType === 'pen') {
      dropTouches()
      // iPad Safari sometimes never sends the last stroke's pointerup when writing fast: keep that stroke.
      const open = gesture.current
      if (open?.kind === 'draw' && open.pointerId !== e.pointerId) endGesture({ pointerId: open.pointerId, pointerType: 'pen', clientX: 0, clientY: 0 } as React.PointerEvent, false)
    }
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
        if ((g?.kind === 'move' || g?.kind === 'scale' || g?.kind === 'rotate') && g.base) putPage(g.base, false, g.base)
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
      ((readOnly || presenting) && tool !== 'laser') || tool === 'hand' || spaceDown.current || (e.pointerType === 'mouse' && e.button === 1) || (e.pointerType === 'touch' && stylusOnly)
    if (editingText) (document.activeElement as HTMLElement | null)?.blur?.()
    try {
      scroller.setPointerCapture(e.pointerId)
    } catch {
      // Safari already took the pointer away; the stroke still counts.
    }
    if (wantsPan) {
      gesture.current = { kind: 'pan', pointerId: e.pointerId, x: e.clientX, y: e.clientY, sx: scroller.scrollLeft, sy: scroller.scrollTop, touch: e.pointerType === 'touch' }
      return
    }
    if (eyedrop.current || spaceMode) {
      const pid = pageAt(e.clientX, e.clientY)
      const page = pid && getPage(pid)
      if (!pid || !page) return
      const [x, y] = toPage(pid, e.clientX, e.clientY)
      if (eyedrop.current) {
        const key = eyedrop.current
        eyedrop.current = null
        setEyedropOn(false)
        void sampleColor(page, x, y).then((c) => c && set({ [key]: c }))
        return
      }
      gesture.current = { kind: 'space', pointerId: e.pointerId, pageId: pid, base: page, y0: y, dy: 0 }
      return
    }
    // Barrel button or the eraser end of a stylus erases.
    stylusErase.current = e.pointerType === 'pen' && (e.button === 5 || e.button === 2 || (e.buttons & 32) !== 0)
    if (tool === 'eraser' || stylusErase.current) {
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
    const [x0, y0] = toPage(pid, e.clientX, e.clientY)
    if (audioOpen && nbRef.current?.recordings?.length) {
      const page = getPage(pid)
      const hit = page?.strokes.find((st) => st.t && hitsStroke(st, x0, y0, 6))
      const rec = hit && nbRef.current.recordings.find((r) => hit.t! >= r.startedAt && hit.t! <= r.startedAt + r.duration)
      if (hit && rec) {
        setSeek({ id: rec.id, at: Math.max(0, hit.t! - rec.startedAt - 1500) })
        return
      }
    }
    const rulerHit = !!ruler && (tool === 'pen' || tool === 'highlighter') && nearRuler(ruler, e.clientX, e.clientY)
    const [x, y] = rulerHit ? toPage(pid, ...snapToRuler(ruler!, e.clientX, e.clientY)) : toPage(pid, e.clientX, e.clientY)

    if (tool === 'laser') {
      if (laser.current && laser.current.pageId !== pid) clearLive(laser.current.pageId)
      if (!laser.current || laser.current.pageId !== pid) laser.current = { pageId: pid, pts: [], raf: 0 }
      laser.current.pts.push({ x, y, t: performance.now() })
      gesture.current = { kind: 'laser', pointerId: e.pointerId, pageId: pid }
      cancelAnimationFrame(laser.current.raf)
      laser.current.raf = requestAnimationFrame(laserFrame)
      return
    }
    if (tool === 'tape') {
      gesture.current = { kind: 'tape', pointerId: e.pointerId, pageId: pid, start: [x, y], end: [x, y] }
      return
    }

    if (tool === 'lasso') {
      const sel = selRef.current
      const page = getPage(pid)
      if (sel && page && sel.pageId === pid) {
        const box = selectionBox(page, sel)
        const handle = target.closest('[data-handle]')?.getAttribute('data-handle')
        if (box && handle === 'rot') {
          const cx = box.x + box.w / 2
          const cy = box.y + box.h / 2
          gesture.current = { kind: 'rotate', pointerId: e.pointerId, pageId: pid, base: page, cx, cy, a0: Math.atan2(y - cy, x - cx), t: { dx: 0, dy: 0, scale: 1, ox: cx, oy: cy, rot: 0 } }
          return
        }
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
        id: newId(), x, y: y - SIZES.text[settings.sizeIdx.text] * 0.7, w: Math.min(360, pageW(page) - x - 24),
        text: '', color: settings.textColor, size: SIZES.text[settings.sizeIdx.text], font: settings.textFont,
        ...(settings.textAlign !== 'left' ? { align: settings.textAlign } : {}),
        ...(settings.textList !== 'none' ? { list: settings.textList } : {}),
      }
      if (t.w < 80) t.w = 160
      setEditingText({ pageId: pid, id: t.id, before: page })
      putPage({ ...page, texts: [...(page.texts ?? []), t] }, false)
      e.preventDefault()
      return
    }

    if (tool === 'highlighter') {
      const pg = getPage(pid)
      if (pg) warmPdfText(pg)
    }
    const hasPressure = e.pointerType === 'pen' && e.pressure > 0
    const stroke: Stroke = {
      id: newId(),
      tool: tool === 'highlighter' ? 'highlighter' : 'pen',
      color: tool === 'highlighter' ? settings.hlColor : settings.penColor,
      size: tool === 'highlighter' ? SIZES.highlighter[settings.sizeIdx.highlighter] : SIZES.pen[settings.sizeIdx.pen],
      pressure: hasPressure,
      points: [[x, y, hasPressure ? e.pressure : 0.5]],
      t: Date.now(),
    }
    if (tool === 'pen' && settings.penType !== 'fountain') stroke.pen = settings.penType
    if (tool === 'pen' || tool === 'shape') {
      if (settings.penWidth) stroke.size = settings.penWidth
      if (settings.penDash !== 'solid') stroke.dash = settings.penDash
    }
    if (tool === 'pen') {
      if (settings.penThin !== null) stroke.thin = settings.penThin
      if (settings.penStab !== null) stroke.stab = settings.penStab
    }
    if (stroke.pen === 'pencil' && (e.tiltX || e.tiltY)) stroke.size *= 1 + Math.min(60, Math.hypot(e.tiltX, e.tiltY)) / 60
    if (rulerHit) stroke.pen = 'ball'
    if (tool === 'shape') {
      stroke.shape = true
      if (settings.shapeFill && settings.shapeKind !== 'line' && settings.shapeKind !== 'arrow') stroke.fill = `${settings.penColor}33`
      gesture.current = { kind: 'shape', pointerId: e.pointerId, pageId: pid, start: [x, y], stroke }
      return
    }
    const g: Gesture = { kind: 'draw', pointerId: e.pointerId, pageId: pid, stroke, snapped: false, ruler: rulerHit }
    gesture.current = g
    if (!rulerHit) armHold(g, x, y)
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
    if (palm.current.move(e)) return
    if (!gesture.current && !readOnly && !presenting && (tool === 'pen' || tool === 'highlighter') && missedPenDown(e, false, lastEnd.current)) {
      // iPad Safari lost this Pencil stroke's pointerdown (fast writing): start the stroke here.
      onPointerDown(e)
      return
    }
    const g = gesture.current
    if (e.pointerType === 'touch' && touches.current.has(e.pointerId)) touches.current.set(e.pointerId, { x: e.clientX, y: e.clientY })
    if (!g) {
      // Pen hover: show where the stroke will land before the tip touches.
      if (e.pointerType === 'pen' && e.buttons === 0 && (tool === 'pen' || tool === 'highlighter')) {
        const pid = pageAt(e.clientX, e.clientY)
        handles.current.forEach((_, id) => id !== pid && clearLive(id))
        const lc = pid && liveCtx(pid)
        if (lc && pid) {
          const [hx, hy] = toPage(pid, e.clientX, e.clientY)
          lc.ctx.fillStyle = tool === 'highlighter' ? settings.hlColor : settings.penColor
          lc.ctx.globalAlpha = 0.55
          lc.ctx.beginPath()
          lc.ctx.arc(hx, hy, Math.max(1.5, (tool === 'highlighter' ? SIZES.highlighter[settings.sizeIdx.highlighter] : SIZES.pen[settings.sizeIdx.pen]) / 2), 0, Math.PI * 2)
          lc.ctx.fill()
        }
      }
      return
    }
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
    if (g.kind === 'laser') {
      const now = performance.now()
      for (const ev of evs) {
        const [px, py] = toPage(g.pageId, ev.clientX, ev.clientY)
        laser.current?.pts.push({ x: px, y: py, t: now })
      }
      return
    }
    if (g.kind === 'tape') {
      g.end = [x, y]
      const lc = liveCtx(g.pageId)
      if (lc) {
        const t = tapeRect(g.start, g.end)
        lc.ctx.fillStyle = settings.tapeColor
        lc.ctx.globalAlpha = 0.85
        lc.ctx.fillRect(t.x, t.y, t.w, t.h)
      }
      return
    }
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
      const sel = selRef.current!
      let dx = x - g.start[0]
      let dy = y - g.start[1]
      const box = selectionBox(g.base, sel)
      const lc = liveCtx(g.pageId)
      if (box && !e.altKey) {
        const skip = new Set([...sel.strokes, ...sel.texts, ...sel.images])
        const snap = snapMove(g.base, box, skip, dx, dy, 6 / currentZoom.current, pageW(g.base), pageH(g.base))
        dx = snap.dx
        dy = snap.dy
        if (lc) {
          lc.ctx.save()
          lc.ctx.strokeStyle = '#e0457b'
          lc.ctx.lineWidth = 1 / currentZoom.current
          lc.ctx.setLineDash([4 / currentZoom.current, 3 / currentZoom.current])
          for (const gd of snap.guides) {
            lc.ctx.beginPath()
            if (gd.axis === 'v') (lc.ctx.moveTo(gd.at, gd.from - 12), lc.ctx.lineTo(gd.at, gd.to + 12))
            else (lc.ctx.moveTo(gd.from - 12, gd.at), lc.ctx.lineTo(gd.to + 12, gd.at))
            lc.ctx.stroke()
          }
          lc.ctx.restore()
        }
      }
      g.t = { dx, dy, scale: 1, ox: 0, oy: 0 }
      putPage(routeConnectors(applyTransform(g.base, sel, g.t)), false, g.base)
      return
    }
    if (g.kind === 'space') {
      g.dy = y - g.y0
      putPage(shiftBelow(g.base, g.y0, g.dy), false, g.base)
      const lc = liveCtx(g.pageId)
      if (lc) {
        lc.ctx.fillStyle = 'rgba(31,111,98,0.08)'
        lc.ctx.fillRect(0, Math.min(g.y0, y), pageW(g.base), Math.abs(g.dy))
        lc.ctx.strokeStyle = '#1f6f62'
        lc.ctx.lineWidth = 1.5 / currentZoom.current
        lc.ctx.setLineDash([6 / currentZoom.current, 5 / currentZoom.current])
        for (const ly of [g.y0, y]) {
          lc.ctx.beginPath()
          lc.ctx.moveTo(0, ly)
          lc.ctx.lineTo(pageW(g.base), ly)
          lc.ctx.stroke()
        }
      }
      return
    }
    if (g.kind === 'rotate') {
      let deg = ((Math.atan2(y - g.cy, x - g.cx) - g.a0) * 180) / Math.PI
      // Shift: 15° steps. Otherwise snap gently to right angles.
      if (e.shiftKey) deg = Math.round(deg / 15) * 15
      else {
        const near = Math.round(deg / 90) * 90
        if (Math.abs(deg - near) < 4) deg = near
      }
      g.t = { dx: 0, dy: 0, scale: 1, ox: g.cx, oy: g.cy, rot: deg }
      putPage(routeConnectors(applyTransform(g.base, selRef.current!, g.t)), false, g.base)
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
      putPage(routeConnectors(applyTransform(g.base, selRef.current!, g.t)), false, g.base)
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
      const [px, py] = g.ruler && rulerRef.current ? toPage(g.pageId, ...snapToRuler(rulerRef.current, ev.clientX, ev.clientY)) : toPage(g.pageId, ev.clientX, ev.clientY)
      g.stroke.points.push([px, py, g.stroke.pressure ? ev.pressure : 0.5] as Point)
    }
    if (!g.ruler && g.holdAt && Math.hypot(x - g.holdAt[0], y - g.holdAt[1]) > 3) armHold(g, x, y)
    const lc = liveCtx(g.pageId)
    if (lc) {
      // Predicted ink: draw a short tail where the pen is heading so the line keeps up with the tip.
      const predicted = g.ruler || g.stroke.dash ? [] : (e.nativeEvent.getPredictedEvents?.() ?? []).slice(0, 3)
      const tail = predicted.map((ev) => [...toPage(g.pageId, ev.clientX, ev.clientY), g.stroke.pressure ? ev.pressure || 0.5 : 0.5] as Point)
      drawStroke(lc.ctx, tail.length ? { ...g.stroke, points: [...g.stroke.points, ...tail] } : g.stroke, true, lc.dark)
    }
  }

  const onPointerEnd = (e: React.PointerEvent, cancelled: boolean) => {
    if (palm.current.up(e)) return
    lastEnd.current = { pointerId: e.pointerId, at: performance.now() }
    endGesture(e, cancelled)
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
        // A cancelled Pencil stroke is kept: iPad Safari cancels fast, short strokes (letters) it hands to Scribble.
        if (cancelled && !keepsInkOnCancel(e)) return
        const page = getPage(g.pageId)
        if (!page) return
        // Off unless turned on in the pen options: it made fast handwriting vanish.
        if (settings.scribbleErase === true && g.stroke.tool === 'pen' && !g.snapped && !g.ruler && isScribble(g.stroke.points)) {
          // Scribbling over ink deletes what it covers.
          // Only ink the scribble mostly covers goes; a stroke it merely crosses or touches stays.
          const victims = new Set(page.strokes.filter((s) => scribbleCovers(g.stroke.points, s)).map((s) => s.id))
          const tv = new Set((page.texts ?? []).filter((t) => g.stroke.points.some(([x, y]) => inBox(x, y, textBox(t)))).map((t) => t.id))
          if (victims.size || tv.size) {
            commit({ ...page, strokes: page.strokes.filter((s) => !victims.has(s.id)), texts: page.texts?.filter((t) => !tv.has(t.id)) })
            return
          }
        }
        if (settings.autoShapes && g.stroke.tool === 'pen' && !g.snapped && !g.ruler && g.stroke.points.length >= 6) {
          const pts = recognizeShape(g.stroke.points)
          if (pts) {
            commit({ ...page, strokes: [...page.strokes, { ...g.stroke, shape: true, pen: undefined, points: pts }] })
            return
          }
        }
        if (g.stroke.tool === 'pen' && !g.snapped && !g.ruler && offerCircleSelect(page, g.stroke)) {
          commit({ ...page, strokes: [...page.strokes, g.stroke] })
          return
        }
        const bars = g.stroke.tool === 'highlighter' && settings.hlFollowText !== false && !g.ruler ? snapHighlight(g.stroke, textLinesNow(page)) : null
        commit({ ...page, strokes: [...page.strokes, ...(bars ?? [g.stroke])] })
        return
      }
      case 'laser':
        return
      case 'tape': {
        clearLive(g.pageId)
        const page = getPage(g.pageId)
        if (cancelled || !page) return
        const t = tapeRect(g.start, g.end)
        if (t.w < 12) return
        const item: TapeItem = { id: newId(), ...t, color: settings.tapeColor }
        commit({ ...page, tapes: [...(page.tapes ?? []), item] })
        return
      }
      case 'shape': {
        clearLive(g.pageId)
        const page = getPage(g.pageId)
        if (cancelled || !page || g.stroke.points.length < 2) return
        const b = strokeBox(g.stroke)
        if (b.w < 4 + g.stroke.size && b.h < 4 + g.stroke.size) return
        let st = g.stroke
        if (settings.shapeKind === 'line' || settings.shapeKind === 'arrow') {
          // A line or arrow drawn from or to an object becomes a connector that follows it.
          const [x0, y0] = st.points[0]
          const [x1, y1] = st.points[1]
          const from = attachAt(page, x0, y0)
          const to = attachAt(page, x1, y1, from)
          if (from || to) st = { ...st, link: { from, to, arrow: settings.shapeKind === 'arrow' } }
        }
        commit({ ...page, strokes: [...page.strokes, st] })
        return
      }
      case 'space': {
        clearLive(g.pageId)
        setSpaceMode(false)
        if (cancelled || Math.abs(g.dy) < 2) {
          putPage(g.base, false, g.base)
          return
        }
        commit(shiftBelow(g.base, g.y0, g.dy), g.base)
        return
      }
      case 'erase': {
        clearAllLive()
        pushAction([...g.before].map(([pid, before]) => ({ pageId: pid, before, after: getPage(pid)! })).filter((c) => c.after))
        if (settings.eraserReturn && tool === 'eraser') setTool(prevTool.current)
        return
      }
      case 'lasso': {
        clearLive(g.pageId)
        if (cancelled) return
        setSelection(selectInLasso(g.pageId, g.path))
        // PDF text inside the loop can be copied or highlighted.
        const page = getPage(g.pageId)
        const lines = page?.pdf ? textLinesNow({ ...page, texts: [] }).filter((l) => pointInPolygon(l.x + l.w / 2, l.y + l.h / 2, g.path)) : []
        if (lines.length) {
          const b = unionBox(lines)!
          setPdfTextSel({ pageId: g.pageId, lines: lines.sort((a, c) => a.y - c.y || a.x - c.x), x: b.x, y: b.y + b.h })
        } else setPdfTextSel(null)
        return
      }
      case 'move': {
        clearLive(g.pageId)
        const sel = selRef.current
        if (!sel) return
        if (cancelled) {
          putPage(g.base, false, g.base)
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
          const nextSrc = putPage(removeSelection(g.base, sel), true, g.base)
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
      case 'rotate':
      case 'scale': {
        const page = getPage(g.pageId)!
        if (cancelled) {
          putPage(g.base, false, g.base)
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
      if (mod && k === 'f') {
        e.preventDefault()
        setFindOpen(true)
      } else if (mod && k === 'a') {
        e.preventDefault()
        const page = pagesRef.current[currentPageRef.current]
        if (page) {
          const sel = emptySel(page.id)
          page.strokes.forEach((x) => !x.locked && sel.strokes.add(x.id))
          page.texts?.forEach((x) => sel.texts.add(x.id))
          page.images?.forEach((x) => !x.locked && sel.images.add(x.id))
          setToolState('lasso')
          setSelection(selCount(sel) ? sel : null)
        }
      } else if (mod && k === 'p') {
        e.preventDefault()
        void runExport('print')
      } else if (mod && e.shiftKey && k === 'e') {
        e.preventDefault()
        void runExport('pdf')
      } else if (e.altKey && k === 'n') {
        e.preventDefault()
        addPage()
      } else if (!mod && (e.key === 'Home' || e.key === 'End')) {
        e.preventDefault()
        const list = pagesRef.current
        const target = e.key === 'Home' ? list[0] : list[list.length - 1]
        if (target) scrollToPage(target.id)
      } else if (!mod && e.key === '?') {
        setHelpOpen(true)
      } else if (!mod && e.key === '\\') {
        set({ toolbarHidden: !settings.toolbarHidden })
      } else if (!mod && k === 'r' && !e.shiftKey) {
        const r = scrollerRef.current?.getBoundingClientRect()
        setRuler((v) => (v || !r ? null : { cx: r.left + r.width / 2, cy: r.top + r.height / 2, angle: 0 }))
      } else if (!mod && k === 'm') {
        setAudioOpen((v) => !v)
      } else if (mod && k === 'z') {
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
        if (presenting) {
          if (document.fullscreenElement) void document.exitFullscreen()
          setPresenting(false)
        }
      } else if (!mod && (e.key === 'PageDown' || e.key === 'PageUp' || ((horizontalRef.current || presenting) && (e.key === 'ArrowRight' || e.key === 'ArrowLeft')) || (presenting && (e.key === 'ArrowDown' || e.key === 'ArrowUp')))) {
        e.preventDefault()
        const dir = e.key === 'PageDown' || e.key === 'ArrowRight' || e.key === 'ArrowDown' ? 1 : -1
        const next = pagesRef.current[Math.min(pagesRef.current.length - 1, Math.max(0, currentPageRef.current + dir))]
        if (next) scrollToPage(next.id)
      } else if (!mod) {
        const keys: Record<string, Tool> = { p: 'pen', h: 'highlighter', e: 'eraser', l: 'lasso', s: 'shape', t: 'text', k: 'laser', g: 'tape', v: 'hand' }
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
        return
      }
      // Pasted text (and web addresses) becomes a text box; links in it are clickable.
      const text = e.clipboardData?.getData('text/plain')?.trim()
      const c = text && viewCenter()
      if (text && c) {
        e.preventDefault()
        const size = SIZES.text[settings.sizeIdx.text]
        const w = Math.min(pageW(c.page) - 80, Math.max(240, Math.max(...text.split('\n').map((l) => l.length)) * size * 0.55))
        const t: TextBox = { id: newId(), x: Math.max(40, c.x - w / 2), y: c.y - size, w, text, color: settings.textColor, size, font: settings.textFont }
        commit({ ...c.page, texts: [...(c.page.texts ?? []), t] })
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
    requestAnimationFrame(() =>
      handles.current.get(pid)?.el.scrollIntoView({ behavior: 'smooth', block: horizontalRef.current ? 'center' : 'start', inline: 'center' }),
    )

  /** Replaces the page list and saves the notebook's page order. */
  const setPageList = async (nextPages: Page[], newPages: Page[] = []) => {
    if (!nbRef.current) return
    setPages(nextPages)
    pagesRef.current = nextPages
    if (newPages.length) await store.putPages(newPages)
    await saveNotebook({ ...nbRef.current, pageIds: nextPages.map((p) => p.id) })
  }

  const blankLike = (like?: Page): Page => ({
    id: newId(),
    notebookId: nbRef.current!.id,
    template: like?.pdf ? 'blank' : like?.template ?? 'lined',
    paperColor: like?.pdf ? 'white' : like?.paperColor ?? 'white',
    strokes: [],
    w: like?.w,
    h: like?.h,
    bgFileId: like?.bgFileId,
  })

  const insertPages = async (at: number, newPages: Page[]) => {
    const list = pagesRef.current
    await setPageList([...list.slice(0, at), ...newPages, ...list.slice(at)], newPages)
    if (newPages[0]) scrollToPage(newPages[0].id)
  }

  const addPage = () => insertPages(currentPageRef.current + 1, [blankLike(pagesRef.current[currentPageRef.current])])

  const forgetPage = (pid: string) => {
    const touches = (a: Action) => a.some((c) => c.pageId === pid)
    undoStack.current = undoStack.current.filter((a) => !touches(a))
    redoStack.current = redoStack.current.filter((a) => !touches(a))
    dirty.current.delete(pid)
    if (selRef.current?.pageId === pid) setSelection(null)
  }

  const deletePageAt = async (i: number) => {
    const list = pagesRef.current
    if (list.length <= 1) return
    const victim = list[i]
    forgetPage(victim.id)
    const outline = nbRef.current?.outline?.filter((o) => o.pageId !== victim.id)
    if (nbRef.current) nbRef.current = { ...nbRef.current, outline }
    await setPageList(list.filter((p) => p.id !== victim.id))
    await store.deletePage(victim.id)
  }

  const movePage = async (from: number, to: number) => {
    const list = [...pagesRef.current]
    const [p] = list.splice(from, 1)
    list.splice(to, 0, p)
    await setPageList(list)
  }

  const pageAction = async (i: number, a: PageAction) => {
    const page = pagesRef.current[i]
    if (!page) return
    switch (a) {
      case 'insertBefore':
        return insertPages(i, [blankLike(page)])
      case 'insertAfter':
        return insertPages(i + 1, [blankLike(page)])
      case 'duplicate':
        return insertPages(i + 1, [{ ...structuredClone(page), id: newId(), links: undefined }])
      case 'moveUp':
        return movePage(i, i - 1)
      case 'moveDown':
        return movePage(i, i + 1)
      case 'delete':
        return setConfirmDelete(i)
      case 'outline':
        return setPrompt({
          title: 'Add to outline',
          label: 'Title',
          initial: `Page ${i + 1}`,
          onSubmit: (title) =>
            void saveNotebook({ ...nbRef.current!, outline: [...(nbRef.current!.outline ?? []), { id: newId(), title, pageId: page.id }] }),
        })
      case 'exportImage':
        return download(await pageToPng(page), `${safeName(nbRef.current?.title ?? 'Page')} - page ${i + 1}.png`)
      case 'copyTo':
      case 'moveTo':
        return setPickNotebook({
          title: a === 'copyTo' ? `Copy page ${i + 1} to…` : `Move page ${i + 1} to…`,
          onPick: async (target) => {
            await flush()
            await copyPagesTo([page], target)
            if (a === 'moveTo') await deletePageAt(pagesRef.current.findIndex((p) => p.id === page.id))
          },
        })
    }
  }

  // ---------- PDF text ----------
  const copyPdfText = async () => {
    const s = pdfTextSel
    if (!s) return
    // Lines on the same row are joined with spaces, rows with line breaks.
    const rows: TextLine[][] = []
    for (const l of s.lines) {
      const row = rows.find((r) => Math.abs(r[0].y - l.y) < l.h * 0.4)
      if (row) row.push(l)
      else rows.push([l])
    }
    const text = rows.map((r) => r.sort((a, b) => a.x - b.x).map((l) => l.t).join(' ')).join('\n')
    await navigator.clipboard?.writeText(text).catch(() => {})
    setPdfTextSel(null)
    showToast(tr('Text copied'))
  }
  const highlightPdfText = () => {
    const s = pdfTextSel
    const page = s && getPage(s.pageId)
    if (!s || !page) return
    const bars = s.lines.map((l): Stroke => ({
      id: newId(), tool: 'highlighter', color: settings.hlColor, size: l.h * 0.92, pressure: false, t: Date.now(),
      points: [0, 0.5, 1].map((k) => [l.x + l.h * 0.3 + (l.w - l.h * 0.6) * k, l.y + l.h / 2, 0.5] as Point),
    }))
    commit({ ...page, strokes: [...page.strokes, ...bars] })
    setPdfTextSel(null)
    setSelection(null)
  }

  // ---------- straighten, screenshot, eyedropper ----------
  const straightenSelection = () => {
    const sel = selRef.current
    const page = sel && getPage(sel.pageId)
    const box = page && sel && selectionBox(page, sel)
    if (!sel || !page || !box) return
    const ink = page.strokes.filter((s) => sel.strokes.has(s.id) && s.tool === 'pen' && !s.shape)
    const angle = inkSlope(ink)
    if (Math.abs(angle) < 0.3 || Math.abs(angle) > 35) {
      showToast(Math.abs(angle) < 0.3 ? tr('Already straight') : tr('Too slanted to straighten'))
      return
    }
    commit(applyTransform(page, sel, { dx: 0, dy: 0, scale: 1, ox: box.x + box.w / 2, oy: box.y + box.h / 2, rot: -angle }))
    setSelection({ ...sel })
  }
  const snapshotSelection = async () => {
    const sel = selRef.current
    const page = sel && getPage(sel.pageId)
    const box = page && sel && selectionBox(page, sel)
    if (!page || !box) return
    const k = 2
    const full = await renderPage(page, k)
    const pad = 8
    const sx = Math.max(0, Math.floor((box.x - pad) * k))
    const sy = Math.max(0, Math.floor((box.y - pad) * k))
    const w = Math.min(full.width - sx, Math.ceil((box.w + pad * 2) * k))
    const h = Math.min(full.height - sy, Math.ceil((box.h + pad * 2) * k))
    const c = document.createElement('canvas')
    c.width = w
    c.height = h
    c.getContext('2d')!.drawImage(full, sx, sy, w, h, 0, 0, w, h)
    const blob = await new Promise<Blob>((r) => c.toBlob((b) => r(b!), 'image/png'))
    let copied = false
    try {
      await navigator.clipboard.write([new ClipboardItem({ 'image/png': blob })])
      copied = true
    } catch {
      // Clipboard images aren't allowed here; the download below still works.
    }
    const a = document.createElement('a')
    a.href = URL.createObjectURL(blob)
    a.download = `${nb?.title || 'GutNotes'} selection.png`
    a.click()
    setTimeout(() => URL.revokeObjectURL(a.href), 2000)
    showToast(copied ? tr('Picture saved and copied') : tr('Picture saved'))
  }
  const startEyedropper = async () => {
    const key = tool === 'highlighter' ? 'hlColor' : tool === 'text' ? 'textColor' : 'penColor'
    const ED = (window as unknown as { EyeDropper?: new () => { open: () => Promise<{ sRGBHex: string }> } }).EyeDropper
    if (ED) {
      try {
        const r = await new ED().open()
        set({ [key]: r.sRGBHex })
      } catch {
        // Cancelled.
      }
      return
    }
    eyedrop.current = key
    setEyedropOn(true)
    showToast(tr('Tap anything on the page to pick its colour'))
  }

  const clearCurrentPage = () => {
    const page = pages[currentPage]
    if (!page) return
    if (selection?.pageId === page.id) setSelection(null)
    commit({ ...page, strokes: [], texts: [], images: [] })
  }

  const applyPaper = (all: boolean, patch: Partial<Page>) => {
    const targets = all ? pagesRef.current : [pagesRef.current[currentPageRef.current]]
    for (const p of targets) {
      // PDF pages keep their own size.
      const { w, h, ...rest } = patch
      putPage({ ...p, ...rest, ...(p.pdf ? {} : { w, h }) })
    }
  }

  const importPdfPages = async (file: File) => {
    if (!nbRef.current) return
    setBusy('Importing PDF…')
    try {
      const { pages: newPages, outline } = await pdfToPages(file, nbRef.current.id, file.name)
      await insertPages(currentPageRef.current + 1, newPages)
      if (outline.length) await saveNotebook({ ...nbRef.current!, outline: [...(nbRef.current!.outline ?? []), ...outline] })
    } finally {
      setBusy(null)
    }
  }

  const saveToCloud = async (where: 'google' | 'dropbox') => {
    await flush()
    const title = nbRef.current?.title ?? 'Notebook'
    setBusy(where === 'google' ? 'Saving to Google Drive…' : 'Saving to Dropbox…')
    try {
      const pdf = await exportPdf(title, pagesRef.current, { outline: nbRef.current?.outline })
      if (where === 'google') await saveToGoogleDrive(pdf, `${safeName(title)}.pdf`)
      else await saveToDropbox(pdf, `${safeName(title)}.pdf`)
      flash(where === 'google' ? 'Saved to Google Drive' : 'Saved to Dropbox')
    } catch (e) {
      flash((e as Error).message)
    } finally {
      setBusy(null)
    }
  }
  const runExport = async (kind: 'pdf' | 'print' | 'image' | 'markdown') => {
    await flush()
    const title = nbRef.current?.title ?? 'Notebook'
    setBusy(kind === 'pdf' ? 'Making PDF…' : kind === 'print' ? 'Preparing to print…' : kind === 'markdown' ? 'Making Markdown…' : 'Saving image…')
    try {
      // Hidden layers are left out, so hiding layers is how you export chosen ones.
      const order = layerOrder(nbRef.current)
      const visible = pagesRef.current.map((p) => layerView(p, hiddenRef.current, order))
      if (kind === 'pdf') download(await exportPdf(title, visible, { outline: nbRef.current?.outline }), `${safeName(title)}.pdf`)
      else if (kind === 'print') await printPages(visible)
      else if (kind === 'markdown') download(await exportMarkdownZip(title, safeName(title), visible, nbRef.current?.outline), `${safeName(title)} (Markdown).zip`)
      else return pageAction(currentPageRef.current, 'exportImage')
    } finally {
      setBusy(null)
    }
  }

  // ---------- links ----------
  const addLinkFromSelection = () => {
    const sel = selRef.current
    const page = sel && getPage(sel.pageId)
    const box = page && sel && selectionBox(page, sel)
    if (!page || !box) return
    setPrompt({
      title: 'Add link',
      label: 'Web address, or a page number in this notebook',
      initial: '',
      onSubmit: (v) => {
        const n = Number(v)
        const link: LinkItem = { id: newId(), x: box.x, y: box.y, w: box.w, h: box.h }
        if (Number.isInteger(n) && n >= 1 && n <= pagesRef.current.length) link.pageId = pagesRef.current[n - 1].id
        else link.url = /^[a-z]+:/i.test(v) ? v : `https://${v}`
        commit({ ...page, links: [...(page.links ?? []), link] })
        setSelection(null)
      },
    })
  }
  const openLink = (l: LinkItem) => {
    if (l.pageId) scrollToPage(l.pageId)
    else if (l.url && /^(https?|mailto):/i.test(l.url)) window.open(l.url, '_blank', 'noopener')
  }
  const removeLink = (pageId: string, id: string) => {
    const page = getPage(pageId)
    if (page) commit({ ...page, links: page.links?.filter((l) => l.id !== id) })
  }

  if (missing)
    return (
      <div className="empty">
        <p>{tr('This notebook doesn\'t exist anymore.')}</p>
        <button className="btn primary" onClick={() => go.library()}>
          {tr('Back to library')}
        </button>
      </div>
    )

  if (nb?.lock && !isUnlocked(nb.id))
    return (
      <div className="editor locked">
        <PasswordDialog
          title={`“${nb.title}” is locked`}
          action="Unlock"
          onClose={() => go.library(nb.folderId)}
          onSubmit={async (pw) => {
            if (!nb.lock || !(await checkLock(nb.lock, pw))) return false
            markUnlocked(nb.id)
            setNb({ ...nb })
            return true
          }}
        />
      </div>
    )

  const cur = pages[currentPage]
  const hidden = hiddenLayers(nb)
  const order = layerOrder(nb)
  hiddenRef.current = hidden
  const selPage = selection ? pages.find((p) => p.id === selection.pageId) : undefined
  const selBox = selection && selPage ? selectionBox(selPage, selection) : null
  const dragging = gesture.current?.kind === 'move' || gesture.current?.kind === 'scale' || gesture.current?.kind === 'rotate'
  const maxW = pages.reduce((m, p) => Math.max(m, pageW(p)), PAGE_W)
  const linksLive = tool === 'hand' || tool === 'lasso'
  const themeNow = getTheme()
  const ThemeIcon = themeNow === 'dark' ? IconMoon : themeNow === 'light' ? IconSun : IconMonitor
  // Tablets and phones keep the essentials in the top bar and move the rest into More.
  const ic = { width: 18, height: 18 }
  const compactItems: MenuItem[] = !compact
    ? []
    : [
        ...(phone ? [{ tile: true, label: 'Stylus only', on: stylusOnly, icon: <IconStylus {...ic} />, onSelect: () => setStylusOnly((v) => !v) }] : []),
        ...(phone ? [{ tile: true, label: 'Check my work', on: aiOpen && aiTab === 'tutor', icon: <IconCheckWork {...ic} />, onSelect: () => (aiOpen && aiTab === 'tutor' ? setAiOpen(false) : openAi('tutor')) }] : []),
        ...(phone ? [{ tile: true, label: 'AI assistant', on: aiOpen, icon: <IconSparkle {...ic} />, onSelect: () => (aiOpen ? setAiOpen(false) : openAi(selection ? 'selection' : 'ask')) }] : []),
        { tile: true, label: openComments ? `Comments (${openComments})` : 'Comments', on: commentsOpen, icon: <IconComment {...ic} />, onSelect: () => (setCommentsOpen((v) => !v), setPlacingComment(false), setAiOpen(false)) },
        { tile: true, label: 'Find', on: findOpen, icon: <IconSearch {...ic} />, onSelect: () => setFindOpen((v) => !v) },
        { tile: true, label: recStart ? 'Recording' : 'Audio', on: audioOpen, icon: <IconMic {...ic} />, onSelect: () => setAudioOpen((v) => !v) },
        { tile: true, label: 'Timer', on: timerOpen, icon: <IconTimer {...ic} />, onSelect: () => setTimerOpen((v) => !v) },
        { tile: true, label: 'Read-only', on: readOnly, icon: <IconEye {...ic} />, onSelect: () => setReadOnly((v) => !v) },
        { tile: true, label: 'Present', icon: <IconPresent {...ic} />, onSelect: () => void togglePresent() },
        { tile: true, label: 'Zoom in', icon: <MiZoomIn {...ic} />, onSelect: () => zoomTo(zoom * 1.2) },
        { tile: true, label: 'Zoom out', icon: <MiZoomOut {...ic} />, onSelect: () => zoomTo(zoom / 1.2) },
        {
          tile: true,
          label: themeNow === 'dark' ? 'Dark theme' : themeNow === 'light' ? 'Light theme' : 'Auto theme',
          icon: <ThemeIcon {...ic} />,
          onSelect: () => setTheme(themeNow === 'light' ? 'dark' : themeNow === 'dark' ? 'system' : 'light'),
        },
      ]
  const board = nb?.kind === 'whiteboard'
  const closeSplit = () => (localStorage.removeItem(splitKey(id)), setSplitWith(null))
  const hasLocked = !!cur && (cur.strokes.some((x) => x.locked) || !!cur.images?.some((x) => x.locked))
  const clip = readClip()
  const pageMenu: MenuItem[] = [
    ...compactItems,
    // Page
    ...(board ? [] : [{ section: 'Page', label: 'Add page after this one', icon: <MiPagePlus {...ic} />, onSelect: addPage }]),
    { ...(board ? { section: 'Page' } : {}), label: 'Paper, size and template…', icon: <MiPaper {...ic} />, onSelect: () => setTemplateDialog(true) },
    ...(board ? [] : [{ label: 'Insert template page…', icon: <MiTemplate {...ic} />, onSelect: () => setGalleryOpen(true) }]),
    { label: 'Insert space…', icon: <MiSpace {...ic} />, onSelect: () => (setSpaceMode(true), showToast(tr('Drag down from where you want space (drag up to remove space)'))) },
    { label: 'Page history…', icon: <MiHistory {...ic} />, onSelect: () => setHistoryOpen(true) },
    ...(hasLocked ? [{ label: 'Unlock objects on this page', icon: <MiUnlock {...ic} />, onSelect: unlockAll }] : []),
    { label: 'Clear this page', icon: <MiClear {...ic} />, onSelect: clearCurrentPage },
    ...(pages.length > 1 ? [{ label: 'Delete this page', danger: true, icon: <MiTrash {...ic} />, onSelect: () => setConfirmDelete(currentPage) }] : []),
    // Insert
    ...(board ? [] : [{ label: 'Insert PDF pages…', icon: <MiPdf {...ic} />, onSelect: () => pdfInput.current?.click() }]).map((x) => ({ ...x, section: 'Insert' })),
    { ...(board ? { section: 'Insert' } : {}), label: 'Add signature…', icon: <MiSignature {...ic} />, onSelect: () => setSignOpen(true) },
    ...(hasForms ? [{ label: 'Fill in PDF form', on: formMode, icon: <MiForm {...ic} />, onSelect: () => setFormMode((v) => !v) }] : []),
    { label: 'New flashcard…', icon: <MiCard {...ic} />, onSelect: () => setCardDraft({}) },
    ...(nb?.cards?.length ? [{ label: 'Study flashcards', hint: String(nb.cards.length), icon: <MiCards {...ic} />, onSelect: () => setStudyOpen(true) }] : []),
    ...(clip ? [{ label: 'Paste', icon: <MiPaste {...ic} />, onSelect: () => pasteClip(clip) }] : []),
    // View
    { section: 'View', label: splitWith ? 'Close split view' : 'Split view…', on: !!splitWith, icon: <MiSplit {...ic} />, onSelect: () => (splitWith ? closeSplit() : openSplitPicker()) },
    { label: 'Layers…', hint: nb?.layers?.length ? String(nb.layers.length + 1) : undefined, icon: <MiLayers {...ic} />, onSelect: () => setLayersOpen(true) },
    { label: horizontal ? 'Scroll pages vertically' : 'Scroll pages horizontally', icon: horizontal ? <MiScrollV {...ic} /> : <MiScrollH {...ic} />, onSelect: () => setHorizontal((v) => !v) },
    // Export and share
    { section: 'Export and share', label: 'Export as PDF', icon: <MiPdf {...ic} />, onSelect: () => void runExport('pdf') },
    { label: 'Export as Markdown', icon: <MiMarkdown {...ic} />, onSelect: () => void runExport('markdown') },
    { label: 'Save this page as image', icon: <MiImage {...ic} />, onSelect: () => void runExport('image') },
    { label: 'Replay page as video…', icon: <MiVideo {...ic} />, onSelect: () => setReplayOpen(true) },
    ...(googleDriveEnabled ? [{ label: 'Save PDF to Google Drive', icon: <MiCloud {...ic} />, onSelect: () => void saveToCloud('google') }] : []),
    ...(dropboxEnabled ? [{ label: 'Save PDF to Dropbox', icon: <MiCloud {...ic} />, onSelect: () => void saveToCloud('dropbox') }] : []),
    { label: 'Print…', icon: <MiPrint {...ic} />, onSelect: () => void runExport('print') },
    // Settings and help
    {
      section: 'Settings and help',
      label: 'Handwriting language…',
      hint: OCR_LANGUAGES.find((l) => l.id === ocrLang)?.label ?? ocrLang,
      icon: <MiScan {...ic} />,
      onSelect: () => setLangDialog(true),
    },
    { label: 'Keyboard shortcuts', hint: '?', icon: <MiKeyboard {...ic} />, onSelect: () => setHelpOpen(true) },
  ]

  return (
    <div className={`editor ${presenting ? 'presenting' : ''} ${readOnly ? 'read-only' : ''}`} ref={editorRef}>
      {!presenting && <TabStrip current={id} />}
      <header className="ed-header">
        <button className="icon-btn" aria-label={tr('Back to library')} onClick={() => go.library(nb?.folderId ?? null)}>
          <IconBack />
        </button>
        <button className={`icon-btn ${sidebar ? 'on' : ''}`} aria-label={tr('Show pages')} title={tr('Pages and outline')} onClick={() => setSidebar((v) => !v)}>
          <IconPages />
        </button>
        {!compact && (
          <button
            className={`icon-btn ${splitWith ? 'on' : ''}`}
            aria-label={tr('Split view')}
            aria-pressed={!!splitWith}
            title={tr('Open another notebook beside this one')}
            onClick={() => (splitWith ? (localStorage.removeItem(splitKey(id)), setSplitWith(null)) : openSplitPicker())}
          >
            <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinejoin="round" aria-hidden="true">
              <rect x="3" y="4" width="18" height="16" rx="2.5" />
              <path d="M12 4v16" />
            </svg>
          </button>
        )}
        {nb && (
          <input
            className="title-input"
            aria-label={tr('Notebook title')}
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
        <button className="icon-btn" aria-label={tr('Undo')} disabled={!undoStack.current.length} onClick={undo}>
          <IconUndo />
        </button>
        <button className="icon-btn" aria-label={tr('Redo')} disabled={!redoStack.current.length} onClick={redo}>
          <IconRedo />
        </button>
        {!compact && <div className="divider" />}
        {!compact && <div className="zoom">
          <button className="icon-btn" aria-label={tr('Zoom out')} onClick={() => zoomTo(zoom / 1.2)}>
            <IconMinus />
          </button>
          <span>{Math.round(zoom * 100)}%</span>
          <button className="icon-btn" aria-label={tr('Zoom in')} onClick={() => zoomTo(zoom * 1.2)}>
            <IconPlus />
          </button>
        </div>}
        {!compact && <div className="divider" />}
        {!phone && <button
          className={`icon-btn ${stylusOnly ? 'on' : ''}`}
          aria-label={tr('Draw with stylus only')}
          title={stylusOnly ? 'Stylus only: fingers scroll and zoom' : 'Fingers and stylus both draw'}
          onClick={() => setStylusOnly((v) => !v)}
        >
          <IconStylus />
        </button>}
        {compact && !!recStart && (
          <button className="icon-btn recording" aria-label={tr('Recording audio')} onClick={() => setAudioOpen((v) => !v)}>
            <IconMic />
          </button>
        )}
        {!compact && <>
        <button
          className={`icon-btn ${audioOpen ? 'on' : ''} ${recStart ? 'recording' : ''}`}
          aria-label={recStart ? 'Recording audio' : 'Audio recordings'}
          title={tr('Record audio while you write')}
          onClick={() => setAudioOpen((v) => !v)}
        >
          <IconMic />
        </button>
        <button className={`icon-btn ${timerOpen ? 'on' : ''}`} aria-label={tr('Time keeper')} title={tr('Stopwatch and timer')} onClick={() => setTimerOpen((v) => !v)}>
          <IconTimer />
        </button>
        <button
          className={`icon-btn ${readOnly ? 'on' : ''}`}
          aria-label={tr('Read-only mode')}
          aria-pressed={readOnly}
          title={readOnly ? 'Read-only: tap to edit again' : 'Read-only: browse without making marks'}
          onClick={() => setReadOnly((v) => !v)}
        >
          <IconEye />
        </button>
        <button className="icon-btn" aria-label={tr('Present')} title={tr('Present full screen with a laser pointer')} onClick={() => void togglePresent()}>
          <IconPresent />
        </button>
        </>}
        <button className="icon-btn" aria-label={tr('Share')} title={tr('Share a view link')} onClick={() => setShareOpen(true)}>
          <IconShare />
        </button>
        {!compact && <button
          className={`icon-btn ${commentsOpen ? 'on' : ''}`}
          aria-label={tr('Comments')}
          title={tr('Comments')}
          onClick={() => (setCommentsOpen((v) => !v), setPlacingComment(false), setAiOpen(false))}
        >
          <IconComment />
          {openComments > 0 && <span className="badge">{openComments}</span>}
        </button>}
        {!phone && <button className={`icon-btn ${aiOpen && aiTab === 'tutor' ? 'on' : ''}`} aria-label={tr('Check my work')} title={tr('Check my work: an AI tutor marks your handwritten answers')} onClick={() => (aiOpen && aiTab === 'tutor' ? setAiOpen(false) : openAi('tutor'))}>
          <IconCheckWork />
        </button>}
        {!phone && <button className={`icon-btn ${aiOpen ? 'on' : ''}`} aria-label={tr('AI assistant')} title={tr('AI: ask, summarize, quiz, mind map')} onClick={() => (aiOpen ? setAiOpen(false) : openAi(selection ? 'selection' : 'ask'))}>
          <IconSparkle />
        </button>}
        {!compact && <>
        <button className={`icon-btn ${findOpen ? 'on' : ''}`} aria-label={tr('Find in notebook')} title={tr('Find (Ctrl/Cmd+F)')} onClick={() => setFindOpen((v) => !v)}>
          <IconSearch />
        </button>
        <ThemeSwitch />
        </>}
        <LivePeers live={live} />
        <span className="page-count">{nb?.kind === 'whiteboard' ? tr('Whiteboard') : pages.length ? `${currentPage + 1} / ${pages.length}` : ''}</span>
        <div className="new-wrap">
          <button className={`icon-btn ${pagesMenu ? 'on' : ''}`} aria-label={tr('More')} aria-haspopup="menu" aria-expanded={pagesMenu} onClick={() => setPagesMenu((v) => !v)}>
            <IconMore />
            {compact && openComments > 0 && <span className="badge">{openComments}</span>}
          </button>
          {pagesMenu && (
            <Menu className="ed-menu" onClose={() => setPagesMenu(false)} items={pageMenu} />
          )}
        </div>
        <input
          ref={pdfInput}
          type="file"
          accept="application/pdf,.pdf"
          hidden
          onChange={(e) => {
            const f = e.target.files?.[0]
            e.target.value = ''
            if (f) void importPdfPages(f)
          }}
        />
      </header>

      {findOpen && (
        <FindBar
          query={findQuery}
          hits={findHits}
          index={findIndex}
          searching={searching}
          indexing={indexing}
          onQuery={(q) => {
            setFindQuery(q)
            setFindIndex(0)
          }}
          onStep={stepFind}
          onClose={() => setFindOpen(false)}
        />
      )}
      <div className={`ed-body ${splitWith ? 'split' : ''}`}>
        {sidebar && (
          <Sidebar
            pages={pages}
            current={currentPage}
            outline={nb?.outline ?? []}
            onSelect={(i) => scrollToPage(pages[i].id)}
            onMove={(a, b) => void movePage(a, b)}
            onAction={(i, a) => void pageAction(i, a)}
            onAddPage={() => void insertPages(pages.length, [blankLike(pages[pages.length - 1])])}
            onOutlineGo={(o) => scrollToPage(o.pageId)}
            onOutlineRename={(o) =>
              setPrompt({
                title: 'Rename outline entry',
                label: 'Title',
                initial: o.title.trim(),
                onSubmit: (title) => void saveNotebook({ ...nbRef.current!, outline: nbRef.current!.outline?.map((x) => (x.id === o.id ? { ...x, title } : x)) }),
              })
            }
            onOutlineDelete={(o: OutlineEntry) => void saveNotebook({ ...nbRef.current!, outline: nbRef.current!.outline?.filter((x) => x.id !== o.id) })}
          />
        )}
        <div className="ed-main">
          {!readOnly && !presenting && settings.toolbarHidden && (
            <button className={`toolbar-tab pos-${settings.toolbarPos}`} onClick={() => set({ toolbarHidden: false })}>
              {tr('Show tools')}
            </button>
          )}
          {!readOnly && !presenting && !settings.toolbarHidden && (
            <Toolbar
              tool={tool}
              setTool={setTool}
              s={settings}
              set={set}
              onInsertImage={(f) => void insertImage(f)}
              onInsertMath={() => setMathEdit({})}
              onInsertGraph={() => setGraphEdit({})}
              onEyedropper={() => void startEyedropper()}
              ruler={!!ruler}
              onRuler={() => {
                const r = scrollerRef.current?.getBoundingClientRect()
                setRuler((v) => (v || !r ? null : { cx: r.left + r.width / 2, cy: r.top + r.height / 2, angle: 0 }))
              }}
              onSticky={addSticky}
              elements={elementsOpen}
              onElements={() => setElementsOpen((v) => !v)}
              zoomWindow={!!zoomBox}
              onZoomWindow={() => {
                if (zoomBox) return setZoomBox(null)
                const c = viewCenter()
                if (c) setZoomBox({ pageId: c.page.id, x: 40, y: Math.max(40, c.y - 120), w: 300, h: 80 })
              }}
            />
          )}
          {presenting && (
            <>
              <div className="present-hint">Laser pointer · arrow keys change page · Esc to exit</div>
              <button className="btn present-exit" onClick={() => (document.fullscreenElement ? void document.exitFullscreen() : undefined, setPresenting(false))}>
                {tr('Exit')}
              </button>
            </>
          )}
          {readOnly && <div className="present-hint">Read-only · tap the eye to edit again</div>}
          {formMode && (
            <div className="form-banner" role="status">
              <span>{tr('Filling in the form: tap a field to type')}</span>
              <button className="btn primary" onClick={() => setFormMode(false)}>{tr('Done')}</button>
            </div>
          )}
          <div
            className={`scroller tool-${tool} ${horizontal ? 'horizontal' : ''} ${eyedropOn ? 'eyedropping' : ''} ${spaceMode ? 'spacing' : ''}`}
            ref={scrollerEl}
            onPointerDown={onPointerDown}
            onPointerMove={onPointerMove}
            onPointerUp={(e) => onPointerEnd(e, false)}
            onPointerCancel={(e) => onPointerEnd(e, true)}
            onPointerLeave={() => {
              if (gesture.current?.kind === 'erase') return
              if (tool === 'eraser') clearAllLive()
            }}
            onDragOver={(e) => e.preventDefault()}
            onDrop={onDrop}
            onScroll={updateCurrentPage}
            onPointerMoveCapture={(e) => {
              if (!live.connected || e.pointerType === 'touch') return
              for (const [pid, hd] of handles.current) {
                const r = hd.el.getBoundingClientRect()
                if (e.clientX >= r.left && e.clientX <= r.right && e.clientY >= r.top && e.clientY <= r.bottom)
                  return live.sendCursor(pid, (e.clientX - r.left) / zoom, (e.clientY - r.top) / zoom)
              }
            }}
          >
            {zoom > 0 && (
              <div className="stack" ref={stackRef} style={horizontal ? { gap: PAGE_GAP * zoom } : { width: maxW * zoom, gap: PAGE_GAP * zoom }}>
                {pages.map((p, i) => (
                  <PageView key={p.id} page={layerView(playback ? replayPage(p, playback) : p, hidden, order)} zoom={zoom} index={i} register={register}>
                    {p.texts?.length ? (
                      <TextLayer
                        texts={hidden.size ? p.texts.filter((x) => !isHidden(x, hidden)) : p.texts}
                        zoom={zoom}
                        interactive={tool === 'text'}
                        editingId={editingText?.pageId === p.id ? editingText.id : null}
                        onStartEdit={(tid) => startText(p.id, tid)}
                        onChange={(tid, v) => changeText(p.id, tid, v)}
                        onEndEdit={(tid) => endText(p.id, tid)}
                      />
                    ) : null}
                    {p.stickies?.length ? (
                      <StickyLayer
                        notes={p.stickies}
                        zoom={zoom}
                        readOnly={readOnly || presenting}
                        onLive={(n) => stickyLive(p.id, n)}
                        onCommit={(n, sid) => stickyCommit(p.id, n, sid)}
                      />
                    ) : null}
                    {p.tapes?.length ? (
                      <TapeLayer
                        tapes={p.tapes}
                        zoom={zoom}
                        revealed={revealed}
                        interactive={readOnly || presenting || tool === 'hand' || tool === 'lasso' || tool === 'tape' || tool === 'laser'}
                        onTap={(tid) =>
                          setRevealed((r) => {
                            const n = new Set(r)
                            if (n.has(tid)) n.delete(tid)
                            else n.add(tid)
                            return n
                          })
                        }
                      />
                    ) : null}
                    {zoomBox?.pageId === p.id && (
                      <div className="zw-box" style={{ left: zoomBox.x * zoom, top: zoomBox.y * zoom, width: zoomBox.w * zoom, height: zoomBox.h * zoom }} />
                    )}
                    {p.links?.map((l) => (
                      <a
                        key={l.id}
                        className={`link-box ${linksLive ? 'live' : ''}`}
                        style={{ left: l.x * zoom, top: l.y * zoom, width: l.w * zoom, height: l.h * zoom }}
                        title={l.url ?? `Go to page ${pages.findIndex((x) => x.id === l.pageId) + 1}`}
                        onPointerDown={(e) => {
                          if (!linksLive) return
                          e.stopPropagation()
                          e.preventDefault()
                          if (e.altKey) removeLink(p.id, l.id)
                          else openLink(l)
                        }}
                      />
                    ))}
                    {findOpen &&
                      findHits.map((h, hi) =>
                        h.pageId === p.id ? (
                          <div
                            key={hi}
                            className={`find-hit ${hi === findIndex ? 'cur' : ''}`}
                            style={{ left: h.box.x * zoom - 2, top: h.box.y * zoom - 2, width: h.box.w * zoom + 4, height: h.box.h * zoom + 4 }}
                          />
                        ) : null,
                      )}
                    <LiveCursors pageId={p.id} live={live} zoom={zoom} />
                    {formMode && p.pdf && <FormLayer page={p} zoom={zoom} onChange={(next) => commit(next)} />}
                    {(commentsOpen || placingComment) && (
                      <CommentPins
                        pageId={p.id}
                        comments={comments.comments}
                        zoom={zoom}
                        placing={placingComment}
                        active={activeComment}
                        onOpen={(cid) => (setActiveComment(cid), setCommentsOpen(true))}
                        onPlace={(x, y) => {
                          setPlacingComment(false)
                          setCommentDraft({ pageId: p.id, x, y })
                        }}
                      />
                    )}
                    {spellMarks[p.id]?.length ? (
                      <SpellMarks
                        marks={spellMarks[p.id]}
                        zoom={zoom}
                        onDismiss={(mid) => setSpellMarks((m) => ({ ...m, [p.id]: m[p.id].filter((x) => x.id !== mid) }))}
                      />
                    ) : null}
                    {soleShape && selBox && soleShape.page.id === p.id && !dragging && !readOnly && (
                      <>
                        {(['e', 's', 'w'] as const).map((d) => (
                          <button
                            key={d}
                            className="link-dot"
                            aria-label={`Add a connected shape ${d === 's' ? 'below' : d === 'e' ? 'to the right' : 'to the left'}`}
                            style={{
                              left: (d === 'e' ? selBox.x + selBox.w + 22 : d === 'w' ? selBox.x - 22 : selBox.x + selBox.w / 2) * zoom,
                              top: (d === 's' ? selBox.y + selBox.h + 22 : selBox.y + selBox.h / 2) * zoom,
                            }}
                            onPointerDown={(e) => e.stopPropagation()}
                            onClick={() => addLinkedShape(d)}
                          >
                            +
                          </button>
                        ))}
                      </>
                    )}
                    {pdfTextSel?.pageId === p.id && (
                      <div className="pdf-text-bar" style={{ left: pdfTextSel.x * zoom, top: pdfTextSel.y * zoom + (selBox && selection?.pageId === p.id ? 40 : 8) }} onPointerDown={(e) => e.stopPropagation()}>
                        <button onClick={() => void copyPdfText()}>{tr('Copy text')}</button>
                        <button onClick={highlightPdfText}>{tr('Highlight')}</button>
                      </div>
                    )}
                    {circleOffer?.pageId === p.id && (
                      <button
                        className="circle-offer"
                        style={{ left: circleOffer.x * zoom, top: circleOffer.y * zoom }}
                        onPointerDown={(e) => e.stopPropagation()}
                        onClick={acceptCircle}
                      >
                        {tr('Select')}
                      </button>
                    )}
                    {selBox && selection?.pageId === p.id && (
                      <SelectionFrame
                        box={selBox}
                        zoom={zoom}
                        colors={dragging ? [] : PEN_COLORS.slice(0, 5)}
                        onColor={recolorSelection}
                        onAction={selectionAction}
                        onLink={addLinkFromSelection}
                        onLock={() => selectionAction('lock')}
                        onElement={() => selectionAction('element')}
                        onCard={() => void cardFromSelection()}
                        onAi={() => openAi('selection')}
                        onStraighten={
                          selPage?.strokes.some((s) => selection.strokes.has(s.id) && s.tool === 'pen' && !s.shape) ? straightenSelection : undefined
                        }
                        onSnapshot={() => void snapshotSelection()}
                        onCrop={
                          selection.images.size === 1 && !selection.strokes.size && !selection.texts.size && !selectedSpecial(selPage, selection)
                            ? () => setCropping({ pageId: selection.pageId, id: [...selection.images][0] })
                            : undefined
                        }
                        onEdit={(() => {
                          const im = selectedSpecial(selPage, selection)
                          if (!im) return undefined
                          const at = { pageId: selection.pageId, id: im.id }
                          return im.math
                            ? { label: tr('Edit equation'), run: () => setMathEdit(at) }
                            : { label: tr('Edit graph'), run: () => setGraphEdit(at) }
                        })()}
                        onToText={selPage?.strokes.some((s) => selection.strokes.has(s.id) && s.tool === 'pen' && !s.shape) ? () => void convertToText() : undefined}
                      />
                    )}
                  </PageView>
                ))}
              </div>
            )}
          </div>
          {commentsOpen && (
            <CommentsPanel
              api={comments}
              pageIds={pages.map((p) => p.id)}
              placing={placingComment}
              onPlace={() => setPlacingComment((v) => !v)}
              active={activeComment}
              onActive={setActiveComment}
              onJump={scrollToPage}
              onClose={() => (setCommentsOpen(false), setPlacingComment(false))}
            />
          )}
          {aiOpen && nb && (
            <AiPanel
              nb={nb}
              pages={pages}
              currentPage={currentPage}
              tab={aiTab}
              onTab={setAiTab}
              hasSelection={!!selection}
              snapshot={selectionSnapshot}
              getPage={getPage}
              commit={commit}
              insertPages={insertPages}
              saveCards={saveCards}
              onStudy={() => setStudyOpen(true)}
              onJump={scrollToPage}
              onSpell={(pid, marks) => setSpellMarks((m) => ({ ...m, [pid]: marks }))}
              tutorLayer={tutorLayer}
              onClose={() => setAiOpen(false)}
            />
          )}
          {galleryOpen && nb && (
            <GalleryDialog
              mode="insert"
              onPick={(tpl) => {
                setGalleryOpen(false)
                void insertPages(currentPageRef.current + 1, [templatePage(tpl, nb.id)])
              }}
              onClose={() => setGalleryOpen(false)}
            />
          )}
          {mathEdit &&
            (() => {
              const { im } = editedImage(mathEdit)
              const dark = isDarkPage(mathEdit.pageId)
              const pen = settings.penColor
              // Dark ink on dark paper would be invisible, so start with white there.
              const fallback = dark && ['#1d1d1f', '#000000'].includes(pen.toLowerCase()) ? '#ffffff' : pen
              return (
                <MathDialog
                  initial={im?.math}
                  colors={[...new Set([...PEN_COLORS, fallback])]}
                  defaultColor={fallback}
                  dark={dark}
                  onInsert={(r) => void saveMath(r)}
                  onClose={() => setMathEdit(null)}
                />
              )
            })()}
          {graphEdit &&
            (() => {
              const { im } = editedImage(graphEdit)
              return (
                <GraphDialog
                  initial={im?.graph}
                  w={im?.w}
                  h={im?.h}
                  dark={isDarkPage(graphEdit.pageId)}
                  onInsert={saveGraph}
                  onClose={() => setGraphEdit(null)}
                />
              )
            })()}
          {cropping &&
            (() => {
              const page = getPage(cropping.pageId)
              const im = page?.images?.find((i) => i.id === cropping.id)
              if (!page || !im) return null
              return (
                <CropDialog
                  image={im}
                  onClose={() => setCropping(null)}
                  onApply={(crop) => {
                    commit({ ...page, images: page.images!.map((i) => (i.id === im.id ? applyCrop(i, crop) : i)) })
                    setCropping(null)
                    setSelection(selRef.current ? { ...selRef.current } : null)
                  }}
                />
              )
            })()}
          {layersOpen && nb && (
            <LayersPanel
              nb={nb}
              active={activeLayer}
              onActive={setActiveLayer}
              onSave={(n) => void saveNotebook(n)}
              onDeleteLayer={deleteLayer}
              onExport={() => void runExport('pdf')}
              onClose={() => setLayersOpen(false)}
            />
          )}
          {timerOpen && <TimeKeeper onClose={() => setTimerOpen(false)} />}
          {audioOpen && (
            <AudioPanel
              recordings={nb?.recordings ?? []}
              recording={!!recStart}
              recStart={recStart}
              onRecord={() => void startRecording()}
              onStop={() => void stopRecording()}
              onDelete={(r) => nbRef.current && void saveNotebook({ ...nbRef.current, recordings: nbRef.current.recordings?.filter((x) => x.id !== r.id) })}
              onPlayback={setPlayback}
              onTranscribe={(r) => void transcribeRecording(r)}
              seek={seek}
              onClose={() => setAudioOpen(false)}
            />
          )}
          {ruler && <Ruler r={ruler} onChange={setRuler} onClose={() => setRuler(null)} />}
          {elementsOpen && <ElementsPanel onInsertClip={insertClipAtCenter} onInsertSticker={insertSticker} onClose={() => setElementsOpen(false)} />}
          {zoomBox && getPage(zoomBox.pageId) && !readOnly && !presenting && (
            <ZoomWindow
              page={getPage(zoomBox.pageId)!}
              base={handles.current.get(zoomBox.pageId)?.base ?? null}
              box={zoomBox}
              onBox={setZoomBox}
              makeStroke={(x, y, pressure, type) => {
                const hp = type === 'pen' && pressure > 0
                const st: Stroke = { id: newId(), tool: 'pen', color: settings.penColor, size: SIZES.pen[settings.sizeIdx.pen], pressure: hp, points: [[x, y, hp ? pressure : 0.5]], t: Date.now() }
                if (settings.penType !== 'fountain') st.pen = settings.penType
                return st
              }}
              onStroke={(st) => {
                const page = getPage(zoomBox.pageId)
                if (page) commit({ ...page, strokes: [...page.strokes, st] })
              }}
              onClose={() => setZoomBox(null)}
            />
          )}
        </div>
        {splitWith && (
          <SplitPane
            notebookId={splitWith}
            onPick={openSplitPicker}
            onClose={() => {
              localStorage.removeItem(splitKey(id))
              setSplitWith(null)
            }}
          />
        )}
      </div>

      {templateDialog && cur && (
        <PaperDialog
          page={cur}
          onClose={() => setTemplateDialog(false)}
          onApply={async (all, patch, templateFile) => {
            setTemplateDialog(false)
            if (templateFile) {
              setBusy('Adding template…')
              try {
                patch.bgFileId = await templateFromFile(templateFile)
              } finally {
                setBusy(null)
              }
            }
            applyPaper(all, patch)
          }}
        />
      )}
      {confirmDelete !== null && (
        <Modal
          title={tr('Delete this page?')}
          onClose={() => setConfirmDelete(null)}
          footer={
            <>
              <button className="btn" onClick={() => setConfirmDelete(null)}>
                {tr('Cancel')}
              </button>
              <button
                className="btn danger"
                onClick={() => {
                  const i = confirmDelete
                  setConfirmDelete(null)
                  void deletePageAt(i)
                }}
              >
                {tr('Delete')}
              </button>
            </>
          }
        >
          <p>Page {confirmDelete + 1} and everything on it will be deleted. This can't be undone.</p>
        </Modal>
      )}
      {pickNotebook && <NotebookPicker title={pickNotebook.title} exclude={nb?.id} onClose={() => setPickNotebook(null)} onPick={(n) => {
        setPickNotebook(null)
        pickNotebook.onPick(n)
      }} />}
      {prompt && <PromptDialog {...prompt} onClose={() => setPrompt(null)} />}
      {shareOpen && nb && <ShareDialog
          nb={nb}
          onClose={() => {
            setShareOpen(false)
            setShareRev((n) => n + 1)
          }}
        />}
      {commentDraft && (
        <CommentPrompt
          onClose={() => setCommentDraft(null)}
          onSubmit={(text) => void comments.add({ ...commentDraft, text }).catch((e: Error) => flash(e.message))}
        />
      )}
      {signOpen && (
        <SignatureDialog
          onClose={() => setSignOpen(false)}
          onInsert={(strokes) => {
            setSignOpen(false)
            insertClipAtCenter({ strokes, texts: [], images: [] })
          }}
        />
      )}
      {historyOpen && cur && (
        <HistoryDialog
          page={cur}
          pageNumber={currentPage + 1}
          onClose={() => setHistoryOpen(false)}
          onRestore={(old) => {
            const now = getPage(cur.id)
            if (!now) return
            setHistoryOpen(false)
            if (selection?.pageId === now.id) setSelection(null)
            // Keep the page as it is now in the history, then bring the old version back (undoable).
            void recordVersions([now], undefined, { force: true })
            const stored = putPage(restoredPage(now, old, newId), true)
            pushAction([{ pageId: now.id, before: now, after: stored }])
            showToast(tr('Page restored. Undo brings back what you had.'))
          }}
        />
      )}
      {replayOpen && cur && <ReplayDialog page={withoutHidden(cur, hidden)} title={nb?.title ?? ''} onClose={() => setReplayOpen(false)} />}
      {helpOpen && (
        <Modal title={tr('Keyboard shortcuts')} onClose={() => setHelpOpen(false)}>
          <table className="shortcut-table">
            <tbody>
              {SHORTCUTS.map(([k, v]) => (
                <tr key={k}>
                  <td>{k}</td>
                  <td>{v}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </Modal>
      )}
      {cardDraft && (
        <CardEditor
          initial={cardDraft}
          onClose={() => setCardDraft(null)}
          onSave={(c) => {
            setCardDraft(null)
            saveCards([...(nbRef.current?.cards ?? []), c])
            flash('Flashcard added')
          }}
        />
      )}
      {studyOpen && nb?.cards && (
        <StudyDialog
          cards={nb.cards}
          onUpdate={saveCards}
          onDelete={(cid) => saveCards((nbRef.current?.cards ?? []).filter((c) => c.id !== cid))}
          onClose={() => setStudyOpen(false)}
        />
      )}
      {langDialog && (
        <LanguageDialog
          value={ocrLang}
          onClose={() => setLangDialog(false)}
          onPick={(l) => {
            setLangDialog(false)
            setOcrLang(l)
            setOcrLangState(l)
          }}
        />
      )}
      {busy && <div className="toast">{busy}</div>}
    </div>
  )
}

/** Picks the language used to read handwriting for search and "To text". */
export function LanguageDialog(props: { value: string; onPick: (l: string) => void; onClose: () => void }) {
  const [v, setV] = useState(props.value)
  return (
    <Modal
      title={tr('Handwriting recognition')}
      onClose={props.onClose}
      footer={
        <>
          <button className="btn" onClick={props.onClose}>
            {tr('Cancel')}
          </button>
          <button className="btn primary" onClick={() => props.onPick(v)}>
            {tr('Save')}
          </button>
        </>
      }
    >
      <p className="muted">
        GutNotes reads your handwriting on this device so you can search it. English works offline; other languages download once (a few MB) the first time they're used.
      </p>
      <label className="field">
        <span>{tr('Language')}</span>
        <select className="text-input" value={v} onChange={(e) => setV(e.target.value)}>
          {OCR_LANGUAGES.map((l) => (
            <option key={l.id} value={l.id}>
              {l.id === 'off' ? 'Off (don\'t read handwriting)' : l.label}
            </option>
          ))}
        </select>
      </label>
    </Modal>
  )
}

/** Stores an image or the first page of a PDF as a page template. */
async function templateFromFile(file: File) {
  if (file.type === 'application/pdf' || file.name.toLowerCase().endsWith('.pdf')) {
    const doc = await openPdfData(await file.arrayBuffer())
    const page = await doc.getPage(1)
    const vp = page.getViewport({ scale: 2 })
    const c = document.createElement('canvas')
    c.width = vp.width
    c.height = vp.height
    await page.render({ canvas: c, canvasContext: c.getContext('2d')!, viewport: vp }).promise
    const blob = await new Promise<Blob>((r) => c.toBlob((b) => r(b!), 'image/png'))
    return (await saveFile(blob, file.name)).id
  }
  return (await saveFile(file, file.name)).id
}

function NotebookPicker(props: { title: string; exclude?: string; onClose: () => void; onPick: (n: Notebook) => void }) {
  const [list, setList] = useState<Notebook[]>([])
  useEffect(() => {
    void store.listNotebooks().then((all) => setList(all.filter((n) => !n.trashedAt && n.id !== props.exclude).sort((a, b) => b.updatedAt - a.updatedAt)))
  }, [props.exclude])
  return (
    <Modal title={props.title} onClose={props.onClose}>
      <div className="move-list">
        {list.length === 0 && <p>{tr('There are no other notebooks yet.')}</p>}
        {list.map((n) => (
          <button key={n.id} onClick={() => props.onPick(n)}>
            <span className="dot" style={{ background: n.cover }} /> {n.title}
          </button>
        ))}
      </div>
    </Modal>
  )
}

function PromptDialog(props: { title: string; label: string; initial: string; onSubmit: (v: string) => void; onClose: () => void }) {
  const [v, setV] = useState(props.initial)
  const ok = v.trim().length > 0
  const submit = () => {
    if (!ok) return
    props.onClose()
    props.onSubmit(v.trim())
  }
  return (
    <Modal
      title={props.title}
      onClose={props.onClose}
      footer={
        <>
          <button className="btn" onClick={props.onClose}>
            {tr('Cancel')}
          </button>
          <button className="btn primary" disabled={!ok} onClick={submit}>
            {tr('OK')}
          </button>
        </>
      }
    >
      <label className="field">
        <span>{props.label}</span>
        <input className="text-input" autoFocus value={v} onFocus={(e) => e.target.select()} onChange={(e) => setV(e.target.value)} onKeyDown={(e) => e.key === 'Enter' && submit()} />
      </label>
    </Modal>
  )
}

function PaperDialog(props: {
  page: Page
  onClose: () => void
  onApply: (all: boolean, patch: Partial<Page>, templateFile?: File) => void
}) {
  const p = props.page
  const [t, setT] = useState<PaperTemplate>(p.template)
  const [c, setC] = useState<PaperColor>(p.paperColor)
  const pw = pageW(p)
  const ph = pageH(p)
  const initialSize = PAGE_SIZES.find((s) => (s.w === pw && s.h === ph) || (s.w === ph && s.h === pw))?.id ?? 'a4'
  const [size, setSize] = useState(initialSize)
  const [landscape, setLandscape] = useState(pw > ph)
  const [file, setFile] = useState<File | null>(null)
  const [spacing, setSpacing] = useState(p.paperOpts?.spacing ?? (t === 'lined' || t === 'cornell' ? 32 : 24))
  const [lineColor, setLineColor] = useState(p.paperOpts?.lineColor ?? '')
  const patch = (): Partial<Page> => {
    const s = PAGE_SIZES.find((x) => x.id === size)!
    const [w, h] = landscape === s.w > s.h || s.w === s.h ? [s.w, s.h] : [s.h, s.w]
    return { template: t, paperColor: c, w, h, bgFileId: undefined, paperOpts: { spacing, lineColor: lineColor || undefined } }
  }
  return (
    <Modal
      title={tr('Paper, size and template')}
      onClose={props.onClose}
      footer={
        <>
          <button className="btn" onClick={() => props.onApply(true, patch(), file ?? undefined)}>
            {tr('Apply to all pages')}
          </button>
          <button className="btn primary" onClick={() => props.onApply(false, patch(), file ?? undefined)}>
            {tr('Apply to this page')}
          </button>
        </>
      }
    >
      <div className="paper-options">
        {TEMPLATES.map((x) => (
          <button key={x.id} className={`paper-option ${x.id === t && !file ? 'on' : ''}`} onClick={() => { setT(x.id); setFile(null) }}>
            <PaperPreview template={x.id} color={c} width={64} />
            <span>{x.label}</span>
          </button>
        ))}
        <label className={`paper-option custom-template ${file ? 'on' : ''}`}>
          <span className="custom-box">{file ? '✓' : '+'}</span>
          <span>{file ? file.name.slice(0, 12) : 'Your own'}</span>
          <input type="file" hidden accept="image/*,application/pdf,.pdf" onChange={(e) => setFile(e.target.files?.[0] ?? null)} />
        </label>
      </div>
      <div className="field" style={{ marginTop: 16 }}>
        <span>{tr('Paper color')}</span>
        <div className="seg">
          {(Object.keys(PAPER_COLORS) as PaperColor[]).map((k) => (
            <button key={k} className={k === c ? 'on' : ''} onClick={() => setC(k)}>
              {PAPER_COLORS[k].label}
            </button>
          ))}
        </div>
      </div>
      {t !== 'blank' && !file && (
        <div className="field">
          <span>{tr('Line spacing and colour')}</span>
          <div className="row">
            <input type="range" min={14} max={60} step={2} value={spacing} aria-label={tr('Line spacing')} onChange={(e) => setSpacing(+e.target.value)} />
            <span className="muted">{spacing}px</span>
            <input type="color" aria-label={tr('Line colour')} value={lineColor || PAPER_COLORS[c].line} onChange={(e) => setLineColor(e.target.value)} />
            {lineColor && <button className="btn" onClick={() => setLineColor('')}>{tr('Default')}</button>}
          </div>
        </div>
      )}
      <div className="field">
        <span>Page size{p.pdf ? ' (PDF pages keep their own size)' : ''}</span>
        <div className="row">
          <select className="mini-select" value={size} onChange={(e) => setSize(e.target.value)}>
            {PAGE_SIZES.map((s) => (
              <option key={s.id} value={s.id}>{s.label}</option>
            ))}
          </select>
          <div className="seg small">
            <button className={!landscape ? 'on' : ''} onClick={() => setLandscape(false)}>{tr('Portrait')}</button>
            <button className={landscape ? 'on' : ''} onClick={() => setLandscape(true)}>{tr('Landscape')}</button>
          </div>
        </div>
      </div>
    </Modal>
  )
}

/** A tape strip from a drag: thin drags become a strip of standard height. */
function tapeRect(a: [number, number], b: [number, number]) {
  const x = Math.min(a[0], b[0])
  const y = Math.min(a[1], b[1])
  const w = Math.abs(a[0] - b[0])
  const h = Math.abs(a[1] - b[1])
  return h < 26 ? { x, y: (a[1] + b[1]) / 2 - 14, w, h: 28 } : { x, y, w: Math.max(w, 28), h }
}

/** Hides ink written after the audio's current moment, so the page replays with the recording. */
const replayCache = new WeakMap<Page, { at: number; page: Page }>()
function replayPage(p: Page, pb: Playback): Page {
  const end = pb.rec.startedAt + pb.rec.duration
  const at = Math.round(pb.at / 250) * 250
  const hit = replayCache.get(p)
  if (hit && hit.at === at) return hit.page
  const strokes = p.strokes.filter((s) => !s.t || s.t < pb.rec.startedAt || s.t > end || s.t <= at)
  const page = strokes.length === p.strokes.length ? p : { ...p, strokes }
  replayCache.set(p, { at, page })
  return page
}

const SHORTCUTS: [string, string][] = [
  ['P / H / E / L / S / T', 'Pen, highlighter, eraser, lasso, shapes, text'],
  ['K / G / V', 'Laser pointer, tape, hand'],
  ['R', 'Show or hide the ruler'],
  ['M', 'Audio recordings'],
  ['\\', 'Hide or show the toolbar'],
  ['Hold Space', 'Pan with the mouse'],
  ['Ctrl/Cmd + Z, Shift + Z', 'Undo, redo'],
  ['Ctrl/Cmd + A', 'Select everything on the page'],
  ['Ctrl/Cmd + C / X / V / D', 'Copy, cut, paste, duplicate'],
  ['Delete', 'Delete the selection'],
  ['Ctrl/Cmd + F', 'Find in this notebook'],
  ['Ctrl/Cmd + = / -', 'Zoom in, out'],
  ['Page Up / Page Down', 'Previous, next page'],
  ['Home / End', 'First, last page'],
  ['Alt + N', 'Add a page after this one'],
  ['Ctrl/Cmd + P', 'Print'],
  ['Ctrl/Cmd + Shift + E', 'Export as PDF'],
  ['?', 'This list'],
]
