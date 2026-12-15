/**
 * Highlights that follow text: a highlighter stroke drawn over PDF text or a
 * typed text box becomes straight bars over the words it covers, one per line.
 */
import { pdfPageText } from './search'
import { newId } from './id'
import { textRect } from './geometry'
import type { Page, Point, Stroke, TextLine } from './types'

// PDF text is loaded in the background; snapping uses it only once it is ready,
// so lifting the highlighter never waits.
const ready = new Map<string, TextLine[]>()

/** Starts loading a PDF page's text so a highlight on it can snap. */
export function warmPdfText(page: Page) {
  if (!page.pdf) return
  const key = `${page.pdf.fileId}:${page.pdf.index}`
  if (ready.has(key)) return
  void pdfPageText(page.pdf.fileId, page.pdf.index).then((lines) => ready.set(key, lines))
}

/** Text lines on a page whose positions are known right now (typed text and loaded PDF text). */
export function textLinesNow(page: Page): TextLine[] {
  const out: TextLine[] = []
  if (page.pdf) out.push(...(ready.get(`${page.pdf.fileId}:${page.pdf.index}`) ?? []))
  for (const t of page.texts ?? []) {
    if (t.rot) continue
    const r = textRect(t)
    const rows = t.text.split('\n')
    const lh = t.size * 1.35
    // Typed text wraps, so only unwrapped rows can be measured; estimate their width.
    rows.forEach((row, i) => {
      if (!row.trim()) return
      const w = Math.min(r.w - 8, row.length * t.size * 0.52)
      out.push({ t: row, x: t.x + 5, y: t.y + 3 + i * lh, w, h: lh })
    })
  }
  return out
}

interface Row {
  y: number
  h: number
  items: TextLine[]
}

function rows(lines: TextLine[]): Row[] {
  const sorted = [...lines].sort((a, b) => a.y + a.h / 2 - (b.y + b.h / 2))
  const out: Row[] = []
  for (const l of sorted) {
    const c = l.y + l.h / 2
    const row = out.find((r) => Math.abs(r.y + r.h / 2 - c) < Math.min(r.h, l.h) * 0.4)
    if (row) {
      const top = Math.min(row.y, l.y)
      row.h = Math.max(row.y + row.h, l.y + l.h) - top
      row.y = top
      row.items.push(l)
    } else out.push({ y: l.y, h: l.h, items: [l] })
  }
  return out
}

/** Moves x to the nearest word edge inside a text item, using an even character width. */
function wordEdge(item: TextLine, x: number, side: 'start' | 'end') {
  const n = item.t.length
  if (!n) return x
  const cw = item.w / n
  let i = Math.max(0, Math.min(n, Math.round((x - item.x) / cw)))
  if (side === 'start') {
    while (i > 0 && /\S/.test(item.t[i - 1])) i--
    while (i < n && /\s/.test(item.t[i])) i++
  } else {
    while (i < n && /\S/.test(item.t[i])) i++
    while (i > 0 && /\s/.test(item.t[i - 1])) i--
  }
  return item.x + i * cw
}

/**
 * The bars a highlighter stroke turns into, or null to keep it as drawn
 * (it doesn't cross any known text, or it is a circle or a scribble).
 */
export function snapHighlight(stroke: Stroke, lines: TextLine[]): Stroke[] | null {
  if (stroke.tool !== 'highlighter' || stroke.points.length < 2 || !lines.length) return null
  const pts = stroke.points
  const bars: { x0: number; x1: number; row: Row }[] = []
  for (const row of rows(lines)) {
    const inRow = pts.filter(([, y]) => y >= row.y - row.h * 0.15 && y <= row.y + row.h * 1.15)
    if (inRow.length < 2) continue
    const xs = inRow.map(([x]) => x)
    let a = Math.min(...xs)
    let b = Math.max(...xs)
    const hit = row.items.filter((it) => it.x < b && it.x + it.w > a)
    if (!hit.length || b - a < 6) continue
    const first = hit.reduce((m, it) => (it.x < m.x ? it : m))
    const last = hit.reduce((m, it) => (it.x + it.w > m.x + m.w ? it : m))
    a = a <= first.x ? first.x : wordEdge(first, a, 'start')
    b = b >= last.x + last.w ? last.x + last.w : wordEdge(last, b, 'end')
    if (b - a > 2) bars.push({ x0: a, x1: b, row })
  }
  if (!bars.length) return null
  // A stroke that mostly wanders away from the text (a circle, an arrow) stays as drawn.
  const covered = pts.filter(([, y]) => bars.some((br) => y >= br.row.y - br.row.h * 0.3 && y <= br.row.y + br.row.h * 1.3)).length
  if (covered / pts.length < 0.7) return null
  return bars.map((br, i) => {
    const size = br.row.h * 0.92
    const yc = br.row.y + br.row.h * 0.5
    // The highlighter's round ends reach past the points by about half its width.
    const inset = Math.min(size * 0.35, (br.x1 - br.x0) / 3)
    const x0 = br.x0 + inset
    const x1 = br.x1 - inset
    const steps = Math.max(2, Math.ceil((x1 - x0) / 12))
    const points: Point[] = Array.from({ length: steps + 1 }, (_, k) => [x0 + ((x1 - x0) * k) / steps, yc, 0.5])
    return { ...stroke, id: i === 0 ? stroke.id : newId(), size, pressure: false, points }
  })
}
