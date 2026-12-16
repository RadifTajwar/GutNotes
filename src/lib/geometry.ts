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

/** Box of a rectangle turned `deg` degrees about its centre. */
export function rotatedBox(b: Box, deg = 0): Box {
  if (!deg) return b
  const a = (deg * Math.PI) / 180
  const c = Math.abs(Math.cos(a))
  const s = Math.abs(Math.sin(a))
  const w = b.w * c + b.h * s
  const h = b.w * s + b.h * c
  return { x: b.x + b.w / 2 - w / 2, y: b.y + b.h / 2 - h / 2, w, h }
}

/** The text as shown: list markers added to each line of a bulleted or numbered box. */
export function displayText(t: Pick<TextBox, 'text' | 'list'>) {
  if (!t.list) return t.text
  let n = 0
  return t.text
    .split('\n')
    .map((l) => (l.trim() ? (t.list === 'bullet' ? `•  ${l}` : `${++n}.  ${l}`) : l))
    .join('\n')
}

/** Rough size of a text box before rotation. */
export function textRect(t: TextBox): Box {
  const lines = Math.max(1, t.text.split('\n').length)
  return { x: t.x, y: t.y, w: t.w, h: lines * t.size * 1.35 + 8 }
}

/** Rough area of a text box (including rotation), for hit testing and selection frames. */
export function textBox(t: TextBox): Box {
  return rotatedBox(textRect(t), t.rot)
}

/** Area an image covers, including rotation. */
export function imageBox(i: ImageItem): Box {
  return rotatedBox({ x: i.x, y: i.y, w: i.w, h: i.h }, i.rot)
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

// ---------- transforms (uniform scale and rotation about an origin, then translate) ----------
export interface Transform {
  dx: number
  dy: number
  scale: number
  ox: number
  oy: number
  /** Turn, in degrees clockwise, about (ox, oy). */
  rot?: number
}
function apply(t: Transform, x: number, y: number): [number, number] {
  let px = (x - t.ox) * t.scale
  let py = (y - t.oy) * t.scale
  if (t.rot) {
    const a = (t.rot * Math.PI) / 180
    const c = Math.cos(a)
    const s = Math.sin(a)
    ;[px, py] = [px * c - py * s, px * s + py * c]
  }
  return [t.ox + px + t.dx, t.oy + py + t.dy]
}
const normDeg = (d: number) => {
  const r = ((d % 360) + 360) % 360
  return Math.abs(r) < 0.01 || Math.abs(r - 360) < 0.01 ? undefined : r
}

export function transformStroke(s: Stroke, t: Transform): Stroke {
  return {
    ...s,
    size: s.size * (s.shape ? Math.sqrt(t.scale) : t.scale),
    points: s.points.map(([x, y, p]) => [...apply(t, x, y), p] as Point),
  }
}
/** Moves a box's centre with the transform and turns the box by the transform's rotation. */
function moveRect<T extends { x: number; y: number; rot?: number }>(item: T, w: number, h: number, t: Transform): Omit<T, 'rot'> & { rot?: number } {
  if (!t.rot) {
    // Plain move or resize: keep the top-left exact so repeated edits don't drift.
    const [x, y] = apply(t, item.x, item.y)
    return { ...item, x, y }
  }
  const [cx, cy] = apply(t, item.x + w / 2, item.y + h / 2)
  const nw = w * t.scale
  const nh = h * t.scale
  const rot = normDeg((item.rot ?? 0) + (t.rot ?? 0))
  const { rot: _old, ...rest } = item
  return { ...rest, x: cx - nw / 2, y: cy - nh / 2, ...(rot ? { rot } : {}) }
}
export function transformText(b: TextBox, t: Transform): TextBox {
  const r = textRect(b)
  return { ...moveRect(b, r.w, r.h, t), w: b.w * t.scale, size: b.size * t.scale } as TextBox
}
export function transformImage(i: ImageItem, t: Transform): ImageItem {
  return { ...moveRect(i, i.w, i.h, t), w: i.w * t.scale, h: i.h * t.scale } as ImageItem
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
/**
 * Keeps only points at least `step` apart. Apple Pencil on iPad sends up to
 * 240 samples a second (plus repeated coalesced samples), so raw points along a
 * fast letter can jitter back and forth by a pixel; resampling by distance
 * makes the scribble test see the shape, not the sensor noise.
 */
export function resamplePath(pts: Point[], step: number): Point[] {
  if (!pts.length) return []
  const out: Point[] = [pts[0]]
  for (const p of pts) {
    const q = out[out.length - 1]
    if (Math.hypot(p[0] - q[0], p[1] - q[1]) >= step) out.push(p)
  }
  return out
}

/** A scribble goes back and forth many times inside a small area. */
export function isScribble(raw: Point[]) {
  const pts = resamplePath(raw, 3)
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
  for (let i = 1; i < pts.length; i++) {
    const d = pts[i][axis] - pts[i - 1][axis]
    if (Math.abs(d) < 1.5) continue
    const nd = Math.sign(d)
    if (dir && nd !== dir) reversals++
    dir = nd
  }
  return reversals >= 5
}

const segDist = (x: number, y: number, a: Point, b: Point) => {
  const dx = b[0] - a[0], dy = b[1] - a[1]
  const l2 = dx * dx + dy * dy
  const t = l2 ? Math.max(0, Math.min(1, ((x - a[0]) * dx + (y - a[1]) * dy) / l2)) : 0
  return Math.hypot(x - (a[0] + t * dx), y - (a[1] + t * dy))
}

/**
 * True when a scribble really covers a stroke: most of the stroke lies under
 * the scribble, not just a crossing or a touch. Without this, writing fast
 * (the second line of an "x", a letter joined to the one before) could be
 * read as scribbling out the letter before, and both vanished.
 */
export function scribbleCovers(scribble: Point[], s: Stroke, share = 0.5) {
  const sc = resamplePath(scribble, 2)
  const pts = resamplePath(s.points, 2)
  if (!sc.length || !pts.length) return false
  const reach = 6 + s.size / 2
  const xs = sc.map((p) => p[0]), ys = sc.map((p) => p[1])
  const box = { x: Math.min(...xs) - reach, y: Math.min(...ys) - reach, x2: Math.max(...xs) + reach, y2: Math.max(...ys) + reach }
  let covered = 0
  for (const [x, y] of pts) {
    if (x < box.x || x > box.x2 || y < box.y || y > box.y2) continue
    for (let i = 0; i < sc.length; i++) {
      if (segDist(x, y, sc[i], sc[Math.min(i + 1, sc.length - 1)]) <= reach) {
        covered++
        break
      }
    }
  }
  return covered / pts.length >= share
}
