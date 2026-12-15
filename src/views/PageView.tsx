import { useEffect, useLayoutEffect, useReducer, useRef, useState, type ReactNode } from 'react'
import { drawImageItem, drawStroke, onImageLoad } from '../lib/ink'
import { drawBackground, loadBackground } from '../lib/render'
import { pageH, pageW, type Page } from '../lib/types'

export interface PageHandle {
  el: HTMLDivElement
  live: HTMLCanvasElement
  base: HTMLCanvasElement
  dark: boolean
  w: number
}

const MAX_CANVAS_PX = 4096

/** Sizes a canvas for the zoom level and returns the page-to-pixel scale. */
export function fitCanvas(c: HTMLCanvasElement, zoom: number, pw: number, ph: number) {
  const dpr = window.devicePixelRatio || 1
  const k = Math.min(zoom * dpr, MAX_CANVAS_PX / Math.max(pw, ph))
  const w = Math.round(pw * k)
  const h = Math.round(ph * k)
  if (c.width !== w || c.height !== h) {
    c.width = w
    c.height = h
  }
  return w / pw
}

function useVisible(ref: React.RefObject<HTMLElement | null>) {
  const [visible, setVisible] = useState(false)
  useEffect(() => {
    const el = ref.current
    if (!el) return
    const io = new IntersectionObserver(([e]) => setVisible(e.isIntersecting), { rootMargin: '800px 800px' })
    io.observe(el)
    return () => io.disconnect()
  }, [ref])
  return visible
}

export function PageView(props: {
  page: Page
  zoom: number
  index: number
  register: (id: string, h: PageHandle | null) => void
  /** Overlays drawn on top of the page (text boxes, selection, links). */
  children?: ReactNode
}) {
  const { page, zoom, register } = props
  const elRef = useRef<HTMLDivElement>(null)
  const baseRef = useRef<HTMLCanvasElement>(null)
  const liveRef = useRef<HTMLCanvasElement>(null)
  const rendered = useRef<{ page: Page | null; zoom: number; tick: number }>({ page: null, zoom: 0, tick: 0 })
  const visible = useVisible(elRef)
  const dark = page.paperColor === 'dark' && !page.pdf && !page.bgFileId
  const pw = pageW(page)
  const ph = pageH(page)
  const [tick, bump] = useReducer((n: number) => n + 1, 0)
  useEffect(() => onImageLoad(bump), [])

  // PDF pages and custom templates load asynchronously.
  const bg = useRef<{ key: string; img: CanvasImageSource | null }>({ key: '', img: null })
  const hasBg = !!(page.pdf || page.bgFileId)
  const bgKey = hasBg ? `${page.pdf?.fileId}:${page.pdf?.index}:${page.bgFileId}:${Math.ceil(zoom * (window.devicePixelRatio || 1) * 2) / 2}` : ''
  useEffect(() => {
    if (!visible || !hasBg || bg.current.key === bgKey) return
    let alive = true
    const t = setTimeout(() => {
      loadBackground(page, zoom * (window.devicePixelRatio || 1)).then((img) => {
        if (!alive) return
        bg.current = { key: bgKey, img }
        bump()
      })
    }, 60)
    return () => {
      alive = false
      clearTimeout(t)
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [bgKey, visible, hasBg])

  useEffect(() => {
    register(page.id, { el: elRef.current!, live: liveRef.current!, base: baseRef.current!, dark, w: pw })
    return () => register(page.id, null)
  }, [page.id, dark, pw, register])

  useLayoutEffect(() => {
    if (!visible) return
    const r = rendered.current
    if (r.page === page && r.zoom === zoom && r.tick === tick) return
    const paint = () => {
      const c = baseRef.current
      const live = liveRef.current
      if (!c || !live) return
      const s = fitCanvas(c, zoom, pw, ph)
      fitCanvas(live, zoom, pw, ph)
      const ctx = c.getContext('2d')!
      ctx.setTransform(s, 0, 0, s, 0, 0)
      drawBackground(ctx, page, bg.current.img)
      for (const im of page.images ?? []) drawImageItem(ctx, im)
      for (const st of page.strokes) drawStroke(ctx, st, false, dark)
      rendered.current = { page, zoom, tick }
    }
    // Content changes repaint at once; zoom changes wait until zooming settles.
    if (r.zoom === zoom || r.zoom === 0) {
      paint()
      return
    }
    const t = setTimeout(paint, 140)
    return () => clearTimeout(t)
  }, [page, zoom, visible, dark, tick, pw, ph])

  const style = { width: pw * zoom, height: ph * zoom }
  return (
    <div className="page" data-page-id={page.id} ref={elRef} style={style}>
      <canvas ref={baseRef} style={style} />
      <canvas ref={liveRef} style={style} className="live" />
      {props.children}
    </div>
  )
}
