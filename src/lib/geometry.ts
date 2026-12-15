import { newId } from './id'
import type { ImageItem, Point, ShapeKind, Stroke, TextBox } from './types'

export interface Box {
  x: number
  y: number
  w: number
  h: number
}

export function pointInPolygon(x: number, y: number, poly: [number, number][]) {
  let inside = false
  for (let i = 0, j = poly.length - 1; i < poly.length; j = i++) {
    const [xi, yi] = poly[i]
    const [xj, yj] = poly[j]
    if (yi > y !== yj > y && x < ((xj - xi) * (y - yi)) / (yj - yi) + xi) inside = !inside
  }
  return inside
}

export function strokeBox(s: Stroke): Box {
  let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity
  for (const [x, y] of s.points) {
    if (x < x0) x0 = x
    if (y < y0) y0 = y
    if (x > x1) x1 = x
    if (y > y1) y1 = y
  }
  const pad = s.size / 2
  return { x: x0 - pad, y: y0 - pad, w: x1 - x0 + pad * 2, h: y1 - y0 + pad * 2 }
}

/** Rough height of a text box, for hit testing and selection frames. */
export function textBox(t: TextBox): Box {
  const lines = Math.max(1, t.text.split('\n').length)
  return { x: t.x, y: t.y, w: t.w, h: lines * t.size * 1.35 + 8 }
}

export function unionBox(boxes: Box[]): Box | null {
  if (!boxes.length) return null
  let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity
  for (const b of boxes) {
    x0 = Math.min(x0, b.x)
    y0 = Math.min(y0, b.y)
    x1 = Math.max(x1, b.x + b.w)
    y1 = Math.max(y1, b.y + b.h)
  }
  return { x: x0, y: y0, w: x1 - x0, h: y1 - y0 }
}

export function inBox(x: number, y: number, b: Box, pad = 0) {
  return x >= b.x - pad && x <= b.x + b.w + pad && y >= b.y - pad && y <= b.y + b.h + pad
}

// ---------- transforms (translate + uniform scale about an origin) ----------
export interface Transform {
  dx: number
  dy: number
  scale: number
  ox: number
  oy: number
}
const tx = (t: Transform, x: number) => t.ox + (x - t.ox) * t.scale + t.dx
const ty = (t: Transform, y: number) => t.oy + (y - t.oy) * t.scale + t.dy

export function transformStroke(s: Stroke, t: Transform): Stroke {
  return {
    ...s,
    size: s.size * (s.shape ? Math.sqrt(t.scale) : t.scale),
    points: s.points.map(([x, y, p]) => [tx(t, x), ty(t, y), p] as Point),
  }
}
export function transformText(b: TextBox, t: Transform): TextBox {
  return { ...b, x: tx(t, b.x), y: ty(t, b.y), w: b.w * t.scale, size: b.size * t.scale }
}
export function transformImage(i: ImageItem, t: Transform): ImageItem {
  return { ...i, x: tx(t, i.x), y: ty(t, i.y), w: i.w * t.scale, h: i.h * t.scale }
}

// ---------- partial eraser ----------
/** Adds points so no two neighbours are more than `step` apart. */
export function densify(points: Point[], step = 2): Point[] {
  if (points.length < 2) return points
  const out: Point[] = [points[0]]
  for (let i = 1; i < points.length; i++) {
    const a = points[i - 1]
    const b = points[i]
    const d = Math.hypot(b[0] - a[0], b[1] - a[1])
    const n = Math.floor(d / step)
    for (let k = 1; k < n; k++) {
      const t = k / n
      out.push([a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t, a[2] + (b[2] - a[2]) * t])
    }
    out.push(b)
  }
  return out
}

/** Cuts the part of a stroke under the eraser circle. Returns null when nothing was hit. */
export function cutStroke(s: Stroke, x: number, y: number, r: number): Stroke[] | null {
  const reach = r + s.size / 4
  const pts = densify(s.points, Math.max(1, Math.min(4, reach / 2)))
  let hit = false
  const pieces: Point[][] = [[]]
  for (const p of pts) {
    if (Math.hypot(p[0] - x, p[1] - y) <= reach) {
      hit = true
      if (pieces[pieces.length - 1].length) pieces.push([])
    } else pieces[pieces.length - 1].push(p)
  }
  if (!hit) return null
  return pieces
    .filter((p) => p.length >= 2)
    .map((points) => ({ ...s, id: newId(), points, fill: undefined }))
}

// ---------- shapes ----------
export function shapePoints(kind: ShapeKind, x0: number, y0: number, x1: number, y1: number): Point[] {
  const P = (x: number, y: number): Point => [x, y, 0.5]
  switch (kind) {
    case 'line':
      return [P(x0, y0), P(x1, y1)]
    case 'arrow': {
      const ang = Math.atan2(y1 - y0, x1 - x0)
      const len = Math.min(28, Math.hypot(x1 - x0, y1 - y0) * 0.35)
      const a1 = ang + Math.PI * 0.82
      const a2 = ang - Math.PI * 0.82
      return [
        P(x0, y0), P(x1, y1),
        P(x1 + Math.cos(a1) * len, y1 + Math.sin(a1) * len),
        P(x1, y1),
        P(x1 + Math.cos(a2) * len, y1 + Math.sin(a2) * len),
      ]
    }
    case 'rect':
      return [P(x0, y0), P(x1, y0), P(x1, y1), P(x0, y1), P(x0, y0)]
    case 'triangle':
      return [P((x0 + x1) / 2, y0), P(x1, y1), P(x0, y1), P((x0 + x1) / 2, y0)]
    case 'ellipse': {
      const cx = (x0 + x1) / 2, cy = (y0 + y1) / 2
      const rx = Math.abs(x1 - x0) / 2, ry = Math.abs(y1 - y0) / 2
      const n = 72
      return Array.from({ length: n + 1 }, (_, i) => {
        const a = (i / n) * Math.PI * 2
        return P(cx + Math.cos(a) * rx, cy + Math.sin(a) * ry)
      })
    }
  }
}

function perpDist(p: Point, a: Point, b: Point) {
  const dx = b[0] - a[0], dy = b[1] - a[1]
  const len = Math.hypot(dx, dy)
  if (!len) return Math.hypot(p[0] - a[0], p[1] - a[1])
  return Math.abs(dy * p[0] - dx * p[1] + b[0] * a[1] - b[1] * a[0]) / len
}

/** Ramer–Douglas–Peucker simplification. */
export function simplify(pts: Point[], eps: number): Point[] {
  if (pts.length < 3) return pts
  let idx = 0, max = 0
  for (let i = 1; i < pts.length - 1; i++) {
    const d = perpDist(pts[i], pts[0], pts[pts.length - 1])
    if (d > max) {
      max = d
      idx = i
    }
  }
  if (max <= eps) return [pts[0], pts[pts.length - 1]]
  return [...simplify(pts.slice(0, idx + 1), eps).slice(0, -1), ...simplify(pts.slice(idx), eps)]
}

/** Turns a hand-drawn stroke into a clean line, polygon or ellipse, or returns null. */
export function recognizeShape(pts: Point[]): Point[] | null {
  if (pts.length < 3) return null
  const xs = pts.map((p) => p[0]), ys = pts.map((p) => p[1])
  const x0 = Math.min(...xs), x1 = Math.max(...xs), y0 = Math.min(...ys), y1 = Math.max(...ys)
  const diag = Math.hypot(x1 - x0, y1 - y0)
  if (diag < 16) return null
  const first = pts[0], last = pts[pts.length - 1]
  const gap = Math.hypot(last[0] - first[0], last[1] - first[1])

  // Straight line: nothing strays far from the chord.
  const maxDev = Math.max(...pts.map((p) => perpDist(p, first, last)))
  if (gap > diag * 0.6 && maxDev < diag * 0.08) return [first, last].map((p) => [p[0], p[1], 0.5] as Point)

  if (gap > diag * 0.3) {
    // Open polyline: snap to its corners.
    const s = simplify(pts, diag * 0.06)
    return s.length <= 6 ? s.map((p) => [p[0], p[1], 0.5] as Point) : null
  }

  // Closed shape: polygon if it has few corners, otherwise an ellipse.
  const closed = [...pts.slice(0, -1), first]
  const s = simplify(closed, diag * 0.07)
  const corners = s.length - 1
  if (corners === 3 || corners === 4) {
    const out = s.slice(0, -1)
    if (corners === 4) {
      // Square up rectangles that are close to axis-aligned.
      const box = shapePoints('rect', x0, y0, x1, y1)
      const area = Math.abs(out.reduce((a, p, i) => {
        const q = out[(i + 1) % out.length]
        return a + p[0] * q[1] - q[0] * p[1]
      }, 0)) / 2
      if (area > (x1 - x0) * (y1 - y0) * 0.8) return box
    }
    return [...out, out[0]].map((p) => [p[0], p[1], 0.5] as Point)
  }
  return shapePoints('ellipse', x0, y0, x1, y1)
}

// ---------- scribble to erase ----------
/** A scribble goes back and forth many times inside a small area. */
export function isScribble(pts: Point[]) {
  if (pts.length < 12) return false
  let len = 0
  for (let i = 1; i < pts.length; i++) len += Math.hypot(pts[i][0] - pts[i - 1][0], pts[i][1] - pts[i - 1][1])
  const xs = pts.map((p) => p[0]), ys = pts.map((p) => p[1])
  const w = Math.max(...xs) - Math.min(...xs), h = Math.max(...ys) - Math.min(...ys)
  const diag = Math.hypot(w, h)
  if (diag < 12 || len / diag < 4.5) return false
  // Count direction reversals along the longer axis.
  const axis = w >= h ? 0 : 1
  let reversals = 0, dir = 0
  for (let i = 3; i < pts.length; i += 3) {
    const d = pts[i][axis] - pts[i - 3][axis]
    if (Math.abs(d) < 1.5) continue
    const nd = Math.sign(d)
    if (dir && nd !== dir) reversals++
    dir = nd
  }
  return reversals >= 5
}
