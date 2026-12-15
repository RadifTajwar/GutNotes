import { getStroke } from 'perfect-freehand'
import type { Point, Stroke } from './types'

export const HIGHLIGHT_ALPHA = 0.35

function strokeOptions(s: Pick<Stroke, 'tool' | 'size' | 'pressure'>, last: boolean) {
  if (s.tool === 'highlighter') {
    return { size: s.size, thinning: 0, smoothing: 0.5, streamline: 0.4, simulatePressure: false, last }
  }
  return {
    size: s.size,
    thinning: 0.6,
    smoothing: 0.55,
    streamline: 0.45,
    simulatePressure: !s.pressure,
    last,
  }
}

function outlineToPath(outline: number[][]) {
  const path = new Path2D()
  if (outline.length < 2) return path
  path.moveTo(outline[0][0], outline[0][1])
  for (let i = 1; i < outline.length; i++) {
    const [x0, y0] = outline[i]
    const [x1, y1] = outline[(i + 1) % outline.length]
    path.quadraticCurveTo(x0, y0, (x0 + x1) / 2, (y0 + y1) / 2)
  }
  path.closePath()
  return path
}

const pathCache = new WeakMap<Stroke, Path2D>()

export function strokePath(s: Stroke, live = false): Path2D {
  if (!live) {
    const cached = pathCache.get(s)
    if (cached) return cached
  }
  const outline = getStroke(s.points, strokeOptions(s, !live))
  const p = outlineToPath(outline)
  if (!live) pathCache.set(s, p)
  return p
}

export function drawStroke(ctx: CanvasRenderingContext2D, s: Stroke, live = false, darkPaper = false) {
  ctx.save()
  if (s.tool === 'highlighter') {
    ctx.globalAlpha = darkPaper ? 0.45 : HIGHLIGHT_ALPHA
    ctx.globalCompositeOperation = darkPaper ? 'screen' : 'multiply'
  }
  ctx.fillStyle = s.color
  ctx.fill(strokePath(s, live))
  ctx.restore()
}

function distToSegment(px: number, py: number, a: Point, b: Point) {
  const dx = b[0] - a[0]
  const dy = b[1] - a[1]
  const len2 = dx * dx + dy * dy
  let t = len2 === 0 ? 0 : ((px - a[0]) * dx + (py - a[1]) * dy) / len2
  t = Math.max(0, Math.min(1, t))
  const cx = a[0] + t * dx
  const cy = a[1] + t * dy
  return Math.hypot(px - cx, py - cy)
}

/** True if a circle at (x, y) with radius r touches the stroke. */
export function hitsStroke(s: Stroke, x: number, y: number, r: number) {
  const reach = r + s.size / 2
  const pts = s.points
  if (pts.length === 1) return Math.hypot(x - pts[0][0], y - pts[0][1]) <= reach
  for (let i = 1; i < pts.length; i++) {
    if (distToSegment(x, y, pts[i - 1], pts[i]) <= reach) return true
  }
  return false
}
