import { drawStroke } from './ink'
import { renderPage } from './render'
import { pageH, pageW, type Page, type Stroke } from './types'

/**
 * A time-lapse of a page being written: strokes appear in the order they were
 * written, each one drawn point by point like a pen moving. Typed text, images
 * and the paper are there from the start.
 */
export interface Timeline {
  strokes: Stroke[]
  /** When each stroke starts and ends, in ms of replay time. */
  start: number[]
  end: number[]
  duration: number
}

const MS_PER_POINT = 9
const GAP_MS = 140
const HOLD_MS = 1200

/** Order strokes by when they were written; ones without a time keep their place after the one before. */
export function orderStrokes(strokes: Stroke[]) {
  let last = -Infinity
  return strokes
    .map((s, i) => {
      if (typeof s.t === 'number') last = Math.max(last, s.t)
      return { s, key: typeof s.t === 'number' ? s.t : last, i }
    })
    .sort((a, b) => a.key - b.key || a.i - b.i)
    .map((x) => x.s)
}

/** Lays the strokes on a timeline that lasts about `target` ms (short pages play at natural speed). */
export function buildTimeline(page: Page, target = 20_000): Timeline {
  const strokes = orderStrokes(page.strokes)
  const raw = strokes.map((s) => (s.shape ? 240 : Math.max(60, s.points.length * MS_PER_POINT)))
  const natural = raw.reduce((a, b) => a + b + GAP_MS, 0)
  const k = natural > target ? target / natural : 1
  const start: number[] = []
  const end: number[] = []
  let t = 300
  raw.forEach((d) => {
    start.push(t)
    t += d * k
    end.push(t)
    t += GAP_MS * k
  })
  return { strokes, start, end, duration: t + HOLD_MS }
}

/** The page without its ink: paper, images, typed text and sticky notes. */
export const renderBase = (page: Page, scale: number) => renderPage({ ...page, strokes: [] }, scale)

/** Draws one frame of the replay onto `ctx` (already scaled to page units). */
export class ReplayPainter {
  private ink: HTMLCanvasElement
  private inkCtx: CanvasRenderingContext2D
  private done = 0
  private dark: boolean
  private page: Page
  private tl: Timeline
  private base: HTMLCanvasElement
  private scale: number

  constructor(page: Page, tl: Timeline, base: HTMLCanvasElement, scale: number) {
    this.page = page
    this.tl = tl
    this.base = base
    this.scale = scale
    this.ink = document.createElement('canvas')
    this.ink.width = base.width
    this.ink.height = base.height
    this.inkCtx = this.ink.getContext('2d')!
    this.inkCtx.setTransform(scale, 0, 0, scale, 0, 0)
    this.dark = page.paperColor === 'dark' && !page.pdf && !page.bgFileId
  }

  /** Strokes finished by `at` are kept on a cached layer so each frame only draws the one in progress. */
  paint(ctx: CanvasRenderingContext2D, at: number) {
    const { strokes, start, end } = this.tl
    let n = 0
    while (n < strokes.length && end[n] <= at) n++
    if (n < this.done) {
      this.inkCtx.clearRect(0, 0, pageW(this.page), pageH(this.page))
      this.done = 0
    }
    for (; this.done < n; this.done++) drawStroke(this.inkCtx, strokes[this.done], false, this.dark)
    ctx.save()
    ctx.setTransform(1, 0, 0, 1, 0, 0)
    ctx.drawImage(this.base, 0, 0)
    ctx.drawImage(this.ink, 0, 0)
    ctx.restore()
    const s = strokes[n]
    if (s && at > start[n]) {
      const f = (at - start[n]) / (end[n] - start[n])
      const pts = s.shape ? s.points : s.points.slice(0, Math.max(1, Math.ceil(s.points.length * f)))
      ctx.save()
      ctx.setTransform(this.scale, 0, 0, this.scale, 0, 0)
      if (s.shape) ctx.globalAlpha = Math.min(1, f * 1.4)
      drawStroke(ctx, { ...s, points: pts }, false, this.dark)
      ctx.restore()
    }
  }
}

/** The best video format this browser can record a canvas in. */
export function videoFormat() {
  if (typeof MediaRecorder === 'undefined') return null
  for (const [mime, ext] of [
    ['video/mp4;codecs=avc1', 'mp4'],
    ['video/mp4', 'mp4'],
    ['video/webm;codecs=vp9', 'webm'],
    ['video/webm', 'webm'],
  ] as const)
    if (MediaRecorder.isTypeSupported(mime)) return { mime, ext }
  return null
}
