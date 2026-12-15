import { imageBox, shapePoints, strokeBox, textBox, type Box } from './geometry'
import type { Page, Stroke } from './types'

/**
 * Diagramming helpers: connectors (lines and arrows that stay attached to shapes, text, stickies
 * and pictures) and snapping with alignment guides.
 */

/** Every object a connector can attach to, by id. */
export function objectBoxes(page: Page) {
  const m = new Map<string, Box>()
  for (const s of page.strokes) if (s.shape && !s.link) m.set(s.id, strokeBox(s))
  for (const t of page.texts ?? []) m.set(t.id, textBox(t))
  for (const i of page.images ?? []) m.set(i.id, imageBox(i))
  for (const n of page.stickies ?? []) m.set(n.id, n)
  return m
}

/** The smallest object under a point (with a little slack), to attach a connector end to. */
export function attachAt(page: Page, x: number, y: number, exclude?: string) {
  let best: { id: string; area: number } | null = null
  for (const [id, b] of objectBoxes(page)) {
    if (id === exclude) continue
    const pad = 10
    if (x < b.x - pad || x > b.x + b.w + pad || y < b.y - pad || y > b.y + b.h + pad) continue
    const area = b.w * b.h
    if (!best || area < best.area) best = { id, area }
  }
  return best?.id
}

/** Where the line from a box's centre towards (tx, ty) leaves the box. */
function exitPoint(b: Box, tx: number, ty: number, gap = 6): [number, number] {
  const cx = b.x + b.w / 2
  const cy = b.y + b.h / 2
  const dx = tx - cx
  const dy = ty - cy
  if (!dx && !dy) return [cx, cy]
  const k = Math.min(Math.abs(dx) > 0 ? (b.w / 2 + gap) / Math.abs(dx) : Infinity, Math.abs(dy) > 0 ? (b.h / 2 + gap) / Math.abs(dy) : Infinity)
  return [cx + dx * Math.min(1, k), cy + dy * Math.min(1, k)]
}

const ends = (s: Stroke): [[number, number], [number, number]] => {
  const p = s.points
  return [
    [p[0][0], p[0][1]],
    // Arrow points end with the head; the shaft's tip is the 2nd point.
    s.link?.arrow ? [p[1][0], p[1][1]] : [p[p.length - 1][0], p[p.length - 1][1]],
  ]
}

/** Re-routes every connector so it meets the objects it is attached to. Unchanged pages come back as is. */
export function routeConnectors(page: Page): Page {
  if (!page.strokes.some((s) => s.link)) return page
  const boxes = objectBoxes(page)
  let changed = false
  const strokes = page.strokes.map((s) => {
    if (!s.link) return s
    const a = s.link.from ? boxes.get(s.link.from) : undefined
    const b = s.link.to ? boxes.get(s.link.to) : undefined
    if (!a && !b) return s
    let [[x0, y0], [x1, y1]] = ends(s)
    const ca: [number, number] = a ? [a.x + a.w / 2, a.y + a.h / 2] : [x0, y0]
    const cb: [number, number] = b ? [b.x + b.w / 2, b.y + b.h / 2] : [x1, y1]
    if (a) [x0, y0] = exitPoint(a, cb[0], cb[1])
    if (b) [x1, y1] = exitPoint(b, ca[0], ca[1])
    const pts = shapePoints(s.link.arrow ? 'arrow' : 'line', x0, y0, x1, y1)
    const same = pts.length === s.points.length && pts.every((p, i) => Math.abs(p[0] - s.points[i][0]) < 0.01 && Math.abs(p[1] - s.points[i][1]) < 0.01)
    if (same) return s
    changed = true
    return { ...s, points: pts }
  })
  return changed ? { ...page, strokes } : page
}

/** Drops links to objects that no longer exist, so connectors stay where they are. */
export function pruneLinks(page: Page): Page {
  if (!page.strokes.some((s) => s.link)) return page
  const boxes = objectBoxes(page)
  let changed = false
  const strokes = page.strokes.map((s) => {
    if (!s.link) return s
    const from = s.link.from && boxes.has(s.link.from) ? s.link.from : undefined
    const to = s.link.to && boxes.has(s.link.to) ? s.link.to : undefined
    if (from === s.link.from && to === s.link.to) return s
    changed = true
    return { ...s, link: { ...s.link, from, to } }
  })
  return changed ? { ...page, strokes } : page
}

export interface Guide {
  /** 'v' = vertical line at x = at; 'h' = horizontal line at y = at. */
  axis: 'v' | 'h'
  at: number
  from: number
  to: number
}

/**
 * Snaps a moving box to the edges and centres of other objects (and to the page centre).
 * Returns the corrected offset and the guide lines to show.
 */
export function snapMove(page: Page, moving: Box, skip: Set<string>, dx: number, dy: number, tolerance: number, pageW: number, pageH: number) {
  const others = [...objectBoxes(page)].filter(([id]) => !skip.has(id)).map(([, b]) => b)
  for (const s of page.strokes) if (!s.shape && !skip.has(s.id)) others.push(strokeBox(s))
  others.push({ x: 0, y: 0, w: pageW, h: pageH })
  const b = { x: moving.x + dx, y: moving.y + dy, w: moving.w, h: moving.h }
  const xs = [b.x, b.x + b.w / 2, b.x + b.w]
  const ys = [b.y, b.y + b.h / 2, b.y + b.h]
  let bestX: { d: number; at: number } | null = null
  let bestY: { d: number; at: number } | null = null
  for (const o of others) {
    const isPage = o.x === 0 && o.y === 0 && o.w === pageW && o.h === pageH
    const ox = isPage ? [o.w / 2] : [o.x, o.x + o.w / 2, o.x + o.w]
    const oy = isPage ? [o.h / 2] : [o.y, o.y + o.h / 2, o.y + o.h]
    for (const a of ox)
      for (const m of xs) {
        const d = a - m
        if (Math.abs(d) <= tolerance && (!bestX || Math.abs(d) < Math.abs(bestX.d))) bestX = { d, at: a }
      }
    for (const a of oy)
      for (const m of ys) {
        const d = a - m
        if (Math.abs(d) <= tolerance && (!bestY || Math.abs(d) < Math.abs(bestY.d))) bestY = { d, at: a }
      }
  }
  const nx = dx + (bestX?.d ?? 0)
  const ny = dy + (bestY?.d ?? 0)
  const guides: Guide[] = []
  const fb = { x: moving.x + nx, y: moving.y + ny, w: moving.w, h: moving.h }
  if (bestX) {
    const lines = others.filter((o) => [o.x, o.x + o.w / 2, o.x + o.w].some((v) => Math.abs(v - bestX!.at) < 0.5) || (o.w === pageW && Math.abs(o.w / 2 - bestX!.at) < 0.5))
    const ys2 = lines.flatMap((o) => [o.y, o.y + o.h])
    guides.push({ axis: 'v', at: bestX.at, from: Math.min(fb.y, ...ys2), to: Math.max(fb.y + fb.h, ...ys2) })
  }
  if (bestY) {
    const lines = others.filter((o) => [o.y, o.y + o.h / 2, o.y + o.h].some((v) => Math.abs(v - bestY!.at) < 0.5) || (o.h === pageH && Math.abs(o.h / 2 - bestY!.at) < 0.5))
    const xs2 = lines.flatMap((o) => [o.x, o.x + o.w])
    guides.push({ axis: 'h', at: bestY.at, from: Math.min(fb.x, ...xs2), to: Math.max(fb.x + fb.w, ...xs2) })
  }
  return { dx: nx, dy: ny, guides }
}
