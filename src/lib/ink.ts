import { getStroke } from 'perfect-freehand'
import type { ImageItem, Point, Stroke } from './types'

export const HIGHLIGHT_ALPHA = 0.35

function strokeOptions(s: Pick<Stroke, 'tool' | 'size' | 'pressure' | 'pen' | 'thin' | 'stab'>, last: boolean) {
  const base = nibOptions(s, last)
  return {
    ...base,
    ...(s.thin !== undefined && s.tool === 'pen' ? { thinning: s.thin } : {}),
    ...(s.stab !== undefined ? { streamline: 0.2 + s.stab * 0.7, smoothing: 0.3 + s.stab * 0.6 } : {}),
  }
}

function nibOptions(s: Pick<Stroke, 'tool' | 'size' | 'pressure' | 'pen'>, last: boolean) {
  if (s.tool === 'highlighter' || s.pen === 'ball') {
    return { size: s.size, thinning: 0, smoothing: 0.5, streamline: 0.4, simulatePressure: false, last }
  }
  if (s.pen === 'pencil') {
    return { size: s.size * 0.9, thinning: 0.35, smoothing: 0.4, streamline: 0.35, simulatePressure: !s.pressure, last }
  }
  if (s.pen === 'brush') {
    return { size: s.size * 1.6, thinning: 0.85, smoothing: 0.6, streamline: 0.5, simulatePressure: !s.pressure, last }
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

/** The stroke's outline as an SVG path string (for PDF export). */
export function strokeSvgPath(s: Stroke): string {
  if (s.shape || s.dash) return s.points.map(([x, y], i) => `${i ? 'L' : 'M'}${x.toFixed(2)} ${y.toFixed(2)}`).join(' ')
  const o = getStroke(s.points, strokeOptions(s, true))
  if (o.length < 2) return ''
  const f = (n: number) => n.toFixed(2)
  let d = `M${f(o[0][0])} ${f(o[0][1])}`
  for (let i = 1; i < o.length; i++) {
    const [x0, y0] = o[i]
    const [x1, y1] = o[(i + 1) % o.length]
    d += ` Q${f(x0)} ${f(y0)} ${f((x0 + x1) / 2)} ${f((y0 + y1) / 2)}`
  }
  return d + ' Z'
}

/** Dash lengths for a dashed or dotted stroke, scaled to its width. */
export function dashPattern(s: Pick<Stroke, 'dash' | 'size'>): number[] | null {
  if (s.dash === 'dash') return [s.size * 3, s.size * 2.2]
  if (s.dash === 'dot') return [0.01, s.size * 2]
  return null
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
  if (s.shape || s.dash) {
    const path = new Path2D()
    s.points.forEach(([x, y], i) => (i ? path.lineTo(x, y) : path.moveTo(x, y)))
    if (s.fill) {
      ctx.fillStyle = s.fill
      ctx.fill(path)
    }
    ctx.strokeStyle = s.color
    ctx.lineWidth = s.size
    ctx.lineCap = 'round'
    ctx.lineJoin = 'round'
    const pattern = dashPattern(s)
    if (pattern) ctx.setLineDash(pattern)
    ctx.stroke(path)
  } else if (s.pen === 'pencil') {
    // Graphite: a grainy fill that lets the paper show through.
    ctx.globalAlpha = 0.85
    ctx.fillStyle = grain(ctx, s.color)
    ctx.fill(strokePath(s, live))
  } else {
    ctx.fillStyle = s.color
    ctx.fill(strokePath(s, live))
  }
  ctx.restore()
}

const grains = new Map<string, HTMLCanvasElement>()
function grain(ctx: CanvasRenderingContext2D, color: string): CanvasPattern | string {
  let c = grains.get(color)
  if (!c) {
    c = document.createElement('canvas')
    c.width = c.height = 64
    const g = c.getContext('2d')!
    g.fillStyle = color
    // Deterministic noise so a stroke looks the same every time it's drawn.
    let seed = 7
    const rnd = () => ((seed = (seed * 16807) % 2147483647) / 2147483647)
    for (let y = 0; y < 64; y++)
      for (let x = 0; x < 64; x++) {
        g.globalAlpha = 0.35 + rnd() * 0.65
        g.fillRect(x, y, 1, 1)
      }
    grains.set(color, c)
  }
  const p = ctx.createPattern(c, 'repeat')
  if (!p) return color
  p.setTransform(new DOMMatrix().scale(0.5))
  return p
}

// ---------- images ----------
const images = new Map<string, HTMLImageElement>()
const imageListeners = new Set<() => void>()
export function onImageLoad(fn: () => void) {
  imageListeners.add(fn)
  return () => {
    imageListeners.delete(fn)
  }
}
function getImage(src: string) {
  let img = images.get(src)
  if (!img) {
    img = new Image()
    img.onload = () => imageListeners.forEach((fn) => fn())
    img.src = src
    images.set(src, img)
  }
  return img.complete && img.naturalWidth ? img : null
}
export function loadImage(src: string): Promise<HTMLImageElement> {
  const img = images.get(src) ?? new Image()
  if (!images.has(src)) {
    img.onload = () => imageListeners.forEach((fn) => fn())
    img.src = src
    images.set(src, img)
  }
  return img.complete && img.naturalWidth ? Promise.resolve(img) : img.decode().then(() => img)
}
export function drawImageItem(ctx: CanvasRenderingContext2D, it: ImageItem) {
  const img = getImage(it.src)
  if (!img) return
  ctx.save()
  ctx.translate(it.x + it.w / 2, it.y + it.h / 2)
  if (it.rot) ctx.rotate((it.rot * Math.PI) / 180)
  if (it.crop) {
    const W = img.naturalWidth || img.width
    const H = img.naturalHeight || img.height
    ctx.drawImage(img, it.crop.x * W, it.crop.y * H, it.crop.w * W, it.crop.h * H, -it.w / 2, -it.h / 2, it.w, it.h)
  } else ctx.drawImage(img, -it.w / 2, -it.h / 2, it.w, it.h)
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
  if (s.fill && s.points.length > 2) {
    // A filled shape is hit anywhere inside it.
    let inside = false
    const p = s.points
    for (let i = 0, j = p.length - 1; i < p.length; j = i++) {
      if (p[i][1] > y !== p[j][1] > y && x < ((p[j][0] - p[i][0]) * (y - p[i][1])) / (p[j][1] - p[i][1]) + p[i][0])
        inside = !inside
    }
    if (inside) return true
  }
  const pts = s.points
  if (pts.length === 1) return Math.hypot(x - pts[0][0], y - pts[0][1]) <= reach
  for (let i = 1; i < pts.length; i++) {
    if (distToSegment(x, y, pts[i - 1], pts[i]) <= reach) return true
  }
  return false
}
