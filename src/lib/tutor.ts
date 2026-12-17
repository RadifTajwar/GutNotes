import { newId } from './id'
import { onlyLayers } from './layers'
import { pageH, pageW, type Notebook, type Page, type Point, type Stroke, type TextBox } from './types'
import type { Verdict, WorkMark, WorkReport } from './ai'

/** The tutor writes its marks on their own layer, so they can be hidden or cleared in one go. */
export const TUTOR_LAYER = 'Tutor marks'

export const VERDICT_COLOR: Record<Verdict, string> = { correct: '#1f9d55', partial: '#e08600', wrong: '#e03131' }
export const SCORE_COLOR = '#e03131'

export const tutorLayerId = (nb: Notebook) => nb.layers?.find((l) => l.name === TUTOR_LAYER)?.id

/** The page as the tutor should see it: without any earlier marks. */
export const withoutMarks = (page: Page, layerId?: string) => (layerId ? onlyLayers(page, (l) => l !== layerId) : page)

export const hasMarks = (page: Page, layerId?: string) =>
  !!layerId && (page.strokes.some((s) => s.layer === layerId) || !!page.texts?.some((t) => t.layer === layerId))

/** Removes the tutor's marks from a page. */
export function clearMarks(page: Page, layerId?: string): Page {
  if (!layerId) return page
  return { ...page, strokes: page.strokes.filter((s) => s.layer !== layerId), texts: page.texts?.filter((t) => t.layer !== layerId) }
}

/** A small deterministic wobble so marks look hand-drawn but stay the same on every render. */
function wobble(seed: number) {
  let s = seed % 2147483647 || 1
  return () => ((s = (s * 16807) % 2147483647) / 2147483647 - 0.5)
}

/** A pen stroke through the given corners, with a few in-between points and a taper at the ends. */
function penPath(corners: [number, number][], color: string, size: number, layer: string, seed: number): Stroke {
  const rnd = wobble(seed)
  const pts: Point[] = []
  const steps = 8
  for (let i = 0; i < corners.length - 1; i++) {
    const [x0, y0] = corners[i]
    const [x1, y1] = corners[i + 1]
    for (let k = i ? 1 : 0; k <= steps; k++) {
      const f = k / steps
      pts.push([x0 + (x1 - x0) * f + rnd() * 0.8, y0 + (y1 - y0) * f + rnd() * 0.8, 0.5])
    }
  }
  const n = pts.length
  pts.forEach((p, i) => (p[2] = 0.35 + 0.5 * Math.sin((Math.PI * (i + 0.5)) / n)))
  return { id: newId(), tool: 'pen', pen: 'ball', color, size, pressure: true, points: pts, layer, t: Date.now() }
}

function tick(x: number, y: number, s: number, color: string, layer: string, seed: number) {
  return [penPath([[x, y + s * 0.55], [x + s * 0.35, y + s], [x + s, y]], color, 3.2, layer, seed)]
}
function cross(x: number, y: number, s: number, color: string, layer: string, seed: number) {
  return [penPath([[x, y], [x + s * 0.85, y + s * 0.9]], color, 3.2, layer, seed), penPath([[x + s * 0.85, y + s * 0.05], [x + s * 0.05, y + s * 0.95]], color, 3.2, layer, seed + 7)]
}
/** A tick with a short bar through it: the classic "half marks". */
function halfTick(x: number, y: number, s: number, color: string, layer: string, seed: number) {
  return [...tick(x, y, s, color, layer, seed), penPath([[x + s * 0.3, y + s * 0.35], [x + s * 0.85, y + s * 0.7]], color, 2.6, layer, seed + 3)]
}

/** A loose loop around a box, overshooting its start like a teacher circling a score. */
function loop(cx: number, cy: number, rx: number, ry: number, color: string, layer: string, seed: number): Stroke {
  const rnd = wobble(seed)
  const pts: Point[] = []
  const n = 36
  for (let i = 0; i <= n + 5; i++) {
    const a = -Math.PI * 0.6 + (i / n) * Math.PI * 2
    const r = 1 + rnd() * 0.04 + (i / n) * 0.06
    pts.push([cx + Math.cos(a) * rx * r, cy + Math.sin(a) * ry * r, 0.4 + 0.4 * Math.sin((Math.PI * i) / (n + 5))])
  }
  return { id: newId(), tool: 'pen', pen: 'ball', color, size: 3, pressure: true, points: pts, layer, t: Date.now() }
}

const fmt = (n: number) => (Number.isInteger(n) ? String(n) : n % 1 === 0.5 ? `${Math.floor(n) || ''}½` : n.toFixed(1))
export const scoreText = (s: { got: number; total: number }) => `${fmt(s.got)} / ${fmt(s.total)}`

interface Rect {
  x: number
  y: number
  w: number
  h: number
}
const overlaps = (a: Rect, b: Rect) => a.x < b.x + b.w && b.x < a.x + a.w && a.y < b.y + b.h && b.y < a.y + a.h
const textHeight = (text: string, w: number, size: number) => Math.max(1, Math.ceil((text.length * size * 0.5) / Math.max(40, w))) * size * 1.3 + 4

/** Page coordinates of a mark's box. */
export function markRect(page: Page, m: WorkMark): Rect {
  const W = pageW(page)
  const H = pageH(page)
  const [t, l, b, r] = m.box
  return { x: (l / 1000) * W, y: (t / 1000) * H, w: ((r - l) / 1000) * W, h: ((b - t) / 1000) * H }
}

/**
 * Writes the tutor's marks onto the page in "red pen": a tick, half tick or cross beside each answer,
 * a short margin note for anything not fully right, and the score circled at the top.
 * Earlier marks on the tutor layer are replaced.
 */
export function applyMarks(page: Page, report: WorkReport, layer: string): Page {
  const W = pageW(page)
  const H = pageH(page)
  const strokes: Stroke[] = []
  const texts: TextBox[] = []
  const taken: Rect[] = []
  let seed = 11
  for (const m of report.marks) {
    const r = markRect(page, m)
    const color = VERDICT_COLOR[m.verdict]
    const s = Math.max(18, Math.min(34, r.h * 0.9))
    const mx = Math.min(r.x + r.w + 10, W - s - 8)
    const my = Math.max(4, Math.min(H - s - 4, r.y + r.h / 2 - s / 2))
    const draw = m.verdict === 'correct' ? tick : m.verdict === 'partial' ? halfTick : cross
    strokes.push(...draw(mx, my, s, color, layer, (seed += 13)))
    taken.push({ x: mx, y: my, w: s, h: s })
    if (m.verdict === 'correct' || !m.comment.trim()) continue
    const size = 17
    let box: Rect
    const right = mx + s + 8
    if (W - right - 12 >= 150) {
      const w = Math.min(240, W - right - 12)
      box = { x: right, y: my - 2, w, h: textHeight(m.comment, w, size) }
    } else {
      const w = Math.min(300, W - r.x - 12)
      box = { x: Math.max(8, r.x), y: r.y + r.h + 4, w, h: textHeight(m.comment, w, size) }
    }
    for (let i = 0; i < 12 && taken.some((t) => overlaps(t, box)); i++) box = { ...box, y: box.y + size }
    box.y = Math.min(box.y, H - box.h - 4)
    taken.push(box)
    texts.push({ id: newId(), x: box.x, y: box.y, w: box.w, text: m.comment, color, size, font: 'hand', layer })
  }
  if (report.score) {
    const text = scoreText(report.score)
    const size = 30
    const w = text.length * size * 0.55 + 16
    const x = W - w - 36
    const y = 26
    texts.push({ id: newId(), x, y, w, text, color: SCORE_COLOR, size, font: 'hand', align: 'center', layer })
    strokes.push(loop(x + w / 2, y + size * 0.62, w / 2 + 14, size * 0.85, SCORE_COLOR, layer, (seed += 13)))
  }
  const base = clearMarks(page, layer)
  return { ...base, strokes: [...base.strokes, ...strokes], texts: [...(base.texts ?? []), ...texts] }
}
