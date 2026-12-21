import { useCallback, useEffect, useRef, useState } from 'react'
import * as store from '../lib/db'
import { t as tr } from '../lib/i18n'
import { isUnlocked } from '../lib/lock'
import { go } from '../lib/router'
import { pageW, type Notebook, type Page } from '../lib/types'
import { PageView } from './PageView'

const WIDTH_KEY = 'gutnotes.splitWidth'
const MIN_W = 260
const noop = () => {}

/** Which notebook is open beside which, remembered per notebook on this device. */
export const splitKey = (notebookId: string) => `gutnotes.split.${notebookId}`

/**
 * A second notebook or PDF open beside the one you're writing in: scroll and
 * read it (a textbook, slides, last week's notes) while taking notes. It stays
 * up to date as that notebook changes.
 */
export function SplitPane(props: { notebookId: string; onPick: () => void; onClose: () => void }) {
  const [nb, setNb] = useState<Notebook | null>(null)
  const [pages, setPages] = useState<Page[]>([])
  const [missing, setMissing] = useState(false)
  const [width, setWidth] = useState(() => Number(localStorage.getItem(WIDTH_KEY)) || Math.round(window.innerWidth * 0.42))
  const [zoomIn, setZoomIn] = useState(1)
  const [current, setCurrent] = useState(0)
  const scroller = useRef<HTMLDivElement>(null)
  // The pane's real inner width (it's the full width on phones, where it sits below the page).
  const [inner, setInner] = useState(0)
  useEffect(() => {
    const el = scroller.current
    if (!el) return
    const ro = new ResizeObserver(() => setInner(el.clientWidth))
    ro.observe(el)
    return () => ro.disconnect()
  }, [])

  const load = useCallback(async () => {
    const n = await store.getNotebook(props.notebookId)
    if (!n || n.trashedAt) return setMissing(true)
    setMissing(false)
    setNb(n)
    setPages(n.lock && !isUnlocked(n.id) ? [] : await store.getPages(n))
  }, [props.notebookId])
  useEffect(() => {
    void load()
    return store.onDbChange(() => void load())
  }, [load])

  // Fit the widest page to the pane, then the + and − buttons scale from there.
  const maxW = Math.max(1, ...pages.map(pageW))
  const zoom = Math.max(0.1, (((inner || width) - 32) / maxW) * zoomIn)

  const onScroll = () => {
    const el = scroller.current
    if (!el) return
    const mid = el.scrollTop + el.clientHeight / 3
    const kids = [...el.querySelectorAll<HTMLElement>('.page')]
    const i = kids.findIndex((k) => k.offsetTop + k.offsetHeight > mid)
    if (i >= 0 && i !== current) setCurrent(i)
  }

  const drag = (e: React.PointerEvent) => {
    e.preventDefault()
    const startX = e.clientX
    const startW = width
    const move = (ev: PointerEvent) => setWidth(Math.max(MIN_W, Math.min(window.innerWidth - 320, startW - (ev.clientX - startX))))
    const up = () => {
      window.removeEventListener('pointermove', move)
      window.removeEventListener('pointerup', up)
      setWidth((w) => (localStorage.setItem(WIDTH_KEY, String(w)), w))
    }
    window.addEventListener('pointermove', move)
    window.addEventListener('pointerup', up)
  }

  return (
    <aside className="split-pane" style={{ '--split-w': `${width}px` } as React.CSSProperties} aria-label={tr('Split view')}>
      <div className="split-divider" role="separator" aria-orientation="vertical" aria-label={tr('Drag to resize')} onPointerDown={drag} />
      <div className="split-head">
        <button className="split-title" onClick={props.onPick} title={tr('Open a different notebook here')}>
          {nb && <span className="dot" style={{ background: nb.cover }} />}
          <span>{missing ? tr('Notebook not found') : nb?.title ?? '…'}</span>
          <span aria-hidden>▾</span>
        </button>
        <span className="muted split-count">{pages.length ? `${current + 1} / ${pages.length}` : ''}</span>
        <button className="icon-btn" aria-label={tr('Zoom out')} onClick={() => setZoomIn((z) => Math.max(0.5, z / 1.2))}>−</button>
        <button className="icon-btn" aria-label={tr('Zoom in')} onClick={() => setZoomIn((z) => Math.min(3, z * 1.2))}>+</button>
        {nb && (
          <button className="icon-btn" aria-label={tr('Open this notebook to write in it')} title={tr('Open to write in it')} onClick={() => go.notebook(nb.id, pages[current]?.id)}>
            ↗
          </button>
        )}
        <button className="icon-btn" aria-label={tr('Close split view')} onClick={props.onClose}>✕</button>
      </div>
      <div className="split-scroller" ref={scroller} onScroll={onScroll}>
        {nb?.lock && !isUnlocked(nb.id) ? (
          <p className="muted split-note">{tr('This notebook is locked. Open it once to unlock it, then it can show here.')}</p>
        ) : (
          <div className="split-stack" style={{ gap: 16 * zoom }}>
            {pages.map((p, i) => (
              <PageView key={p.id} page={p} zoom={zoom} index={i} register={noop} />
            ))}
          </div>
        )}
      </div>
    </aside>
  )
}
