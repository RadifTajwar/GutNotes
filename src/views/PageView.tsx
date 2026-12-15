import { useEffect, useLayoutEffect, useReducer, useRef, useState, type ReactNode } from 'react'
import { drawPaper } from '../lib/paper'
import { drawImageItem, drawStroke, onImageLoad } from '../lib/ink'
import { PAGE_H, PAGE_W, type Page } from '../lib/types'

export interface PageHandle {
  el: HTMLDivElement
  live: HTMLCanvasElement
  dark: boolean
}

const MAX_CANVAS_PX = 4096

/** Sizes a canvas for the zoom level and returns the page-to-pixel scale. */
export function fitCanvas(c: HTMLCanvasElement, zoom: number) {
  const dpr = window.devicePixelRatio || 1
  const w = Math.min(Math.round(PAGE_W * zoom * dpr), MAX_CANVAS_PX)
  const h = Math.round((w * PAGE_H) / PAGE_W)
  if (c.width !== w || c.height !== h) {
    c.width = w
    c.height = h
  }
  return w / PAGE_W
}

function useVisible(ref: React.RefObject<HTMLElement | null>) {
  const [visible, setVisible] = useState(false)
  useEffect(() => {
    const el = ref.current
    if (!el) return
    const io = new IntersectionObserver(([e]) => setVisible(e.isIntersecting), { rootMargin: '800px 0px' })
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
  /** Overlays drawn on top of the page (text boxes, selection). */
  children?: ReactNode
}) {
  const { page, zoom, register } = props
  const elRef = useRef<HTMLDivElement>(null)
  const baseRef = useRef<HTMLCanvasElement>(null)
  const liveRef = useRef<HTMLCanvasElement>(null)
  const rendered = useRef<{ page: Page | null; zoom: number; imgTick: number }>({ page: null, zoom: 0, imgTick: 0 })
  const visible = useVisible(elRef)
  const dark = page.paperColor === 'dark'
  const [imgTick, bump] = useReducer((n: number) => n + 1, 0)
  useEffect(() => onImageLoad(bump), [])

  useEffect(() => {
    register(page.id, { el: elRef.current!, live: liveRef.current!, dark })
    return () => register(page.id, null)
  }, [page.id, dark, register])

  useLayoutEffect(() => {
    if (!visible) return
    const r = rendered.current
    if (r.page === page && r.zoom === zoom && r.imgTick === imgTick) return
    const paint = () => {
      const c = baseRef.current
      const live = liveRef.current
      if (!c || !live) return
      const s = fitCanvas(c, zoom)
      fitCanvas(live, zoom)
      const ctx = c.getContext('2d')!
      ctx.setTransform(s, 0, 0, s, 0, 0)
      drawPaper(ctx, page.template, page.paperColor)
      for (const im of page.images ?? []) drawImageItem(ctx, im)
      for (const st of page.strokes) drawStroke(ctx, st, false, dark)
      rendered.current = { page, zoom, imgTick }
    }
    // Content changes repaint at once; zoom changes wait until zooming settles.
    if (r.zoom === zoom || r.zoom === 0) {
      paint()
      return
    }
    const t = setTimeout(paint, 140)
    return () => clearTimeout(t)
  }, [page, zoom, visible, dark, imgTick])

  const style = { width: PAGE_W * zoom, height: PAGE_H * zoom }
  return (
    <div className="page" data-page-id={page.id} ref={elRef} style={style}>
      <canvas ref={baseRef} style={style} />
      <canvas ref={liveRef} style={style} className="live" />
      {props.children}
    </div>
  )
}
