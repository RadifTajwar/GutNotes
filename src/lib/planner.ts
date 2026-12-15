import * as store from './db'
import { newId } from './id'
import type { LinkItem, Notebook, Page, Stroke, TextBox } from './types'

const W = 794
const H = 1123
const INK = '#2f3a46'
const ACCENT = '#1f6f62'

const text = (x: number, y: number, w: number, t: string, size = 16, color = INK): TextBox => ({ id: newId(), x, y, w, text: t, size, color, font: 'sans' })
const rect = (x: number, y: number, w: number, h: number, color = '#c3ccd6', size = 1.2): Stroke => ({
  id: newId(), tool: 'pen', color, size, pressure: false, shape: true,
  points: [[x, y, 0.5], [x + w, y, 0.5], [x + w, y + h, 0.5], [x, y + h, 0.5], [x, y, 0.5]],
})
const line = (x1: number, y1: number, x2: number, y2: number, color = '#d5dbe2'): Stroke => ({
  id: newId(), tool: 'pen', color, size: 1, pressure: false, shape: true, points: [[x1, y1, 0.5], [x2, y2, 0.5]],
})
const link = (x: number, y: number, w: number, h: number, pageId: string): LinkItem => ({ id: newId(), x, y, w, h, pageId })

const MONTHS = Array.from({ length: 12 }, (_, m) => new Date(2000, m, 1).toLocaleString(undefined, { month: 'long' }))
const DAYS = Array.from({ length: 7 }, (_, d) => new Date(2024, 0, 1 + d).toLocaleString(undefined, { weekday: 'short' })) // 2024-01-01 is a Monday
const mondayOf = (d: Date) => new Date(d.getFullYear(), d.getMonth(), d.getDate() - ((d.getDay() + 6) % 7))
const short = (d: Date) => d.toLocaleDateString(undefined, { month: 'short', day: 'numeric' })

/** Builds a linked planner: year overview, a page per month, a page per week. */
export async function createPlanner(year: number, folderId: string | null): Promise<Notebook> {
  const nb = await store.createNotebook({ title: `Planner ${year}`, cover: '#2f4b7c', template: 'blank', paperColor: 'white', folderId })
  const [initial] = await store.getPages(nb)
  const blank = (): Page => ({ id: newId(), notebookId: nb.id, template: 'blank', paperColor: 'white', strokes: [], texts: [], links: [], w: W, h: H })

  const yearPage = blank()
  const months = MONTHS.map(blank)
  // Weeks that touch the year, Monday first.
  const weeks: { start: Date; page: Page }[] = []
  for (let d = mondayOf(new Date(year, 0, 1)); d.getFullYear() <= year; d = new Date(d.getFullYear(), d.getMonth(), d.getDate() + 7)) {
    if (d.getFullYear() > year || (d.getFullYear() === year + 1)) break
    weeks.push({ start: d, page: blank() })
  }
  const weekOf = (d: Date) => weeks.find((w) => +mondayOf(d) === +w.start)

  // Year overview: 3 x 4 month cards, each a link.
  yearPage.texts!.push(text(60, 50, 400, String(year), 44, ACCENT))
  const cw = (W - 120 - 2 * 24) / 3
  const ch = 220
  MONTHS.forEach((name, m) => {
    const x = 60 + (m % 3) * (cw + 24)
    const y = 140 + Math.floor(m / 3) * (ch + 22)
    yearPage.strokes.push(rect(x, y, cw, ch))
    yearPage.texts!.push(text(x + 10, y + 8, cw - 20, name, 17, ACCENT))
    const first = new Date(year, m, 1)
    const offset = (first.getDay() + 6) % 7
    const days = new Date(year, m + 1, 0).getDate()
    const cell = (cw - 20) / 7
    DAYS.forEach((d, i) => yearPage.texts!.push(text(x + 10 + i * cell, y + 40, cell + 4, d[0], 10, '#8a94a0')))
    for (let day = 1; day <= days; day++) {
      const k = offset + day - 1
      yearPage.texts!.push(text(x + 10 + (k % 7) * cell, y + 60 + Math.floor(k / 7) * 24, cell + 6, String(day), 11))
    }
    yearPage.links!.push(link(x, y, cw, ch, months[m].id))
  })

  // Month pages: a calendar grid; each week row links to its week page.
  months.forEach((page, m) => {
    page.texts!.push(text(60, 46, 500, `${MONTHS[m]} ${year}`, 34, ACCENT))
    page.texts!.push(text(W - 200, 58, 150, '← Year', 14, '#6c7079'))
    page.links!.push(link(W - 205, 52, 100, 30, yearPage.id))
    const gx = 60
    const gy = 130
    const cw2 = (W - 120) / 7
    const rows = 6
    const rh = 130
    DAYS.forEach((d, i) => page.texts!.push(text(gx + i * cw2 + 6, gy - 28, cw2, d, 13, '#6c7079')))
    page.strokes.push(rect(gx, gy, W - 120, rows * rh))
    for (let r = 1; r < rows; r++) page.strokes.push(line(gx, gy + r * rh, W - 60, gy + r * rh, '#c3ccd6'))
    for (let c = 1; c < 7; c++) page.strokes.push(line(gx + c * cw2, gy, gx + c * cw2, gy + rows * rh, '#c3ccd6'))
    const first = new Date(year, m, 1)
    const offset = (first.getDay() + 6) % 7
    const days = new Date(year, m + 1, 0).getDate()
    for (let day = 1; day <= days; day++) {
      const k = offset + day - 1
      page.texts!.push(text(gx + (k % 7) * cw2 + 6, gy + Math.floor(k / 7) * rh + 4, 40, String(day), 14))
    }
    for (let r = 0; r * 7 < offset + days; r++) {
      const wk = weekOf(new Date(year, m, 1 - offset + r * 7))
      if (wk) {
        page.texts!.push(text(W - 56, gy + r * rh + rh / 2 - 10, 50, '›', 20, '#8a94a0'))
        page.links!.push(link(W - 58, gy + r * rh, 40, rh, wk.page.id))
      }
    }
  })

  // Week pages: a section per day with writing lines.
  weeks.forEach(({ start, page }, i) => {
    const end = new Date(start.getFullYear(), start.getMonth(), start.getDate() + 6)
    page.texts!.push(text(60, 46, 560, `Week ${i + 1} · ${short(start)} – ${short(end)}`, 26, ACCENT))
    const m = start.getFullYear() < year ? 0 : start.getMonth()
    page.texts!.push(text(W - 200, 54, 150, `← ${MONTHS[m].slice(0, 3)}`, 14, '#6c7079'))
    page.links!.push(link(W - 205, 48, 100, 30, months[m].id))
    const top = 110
    const sh = (H - top - 50) / 7
    for (let d = 0; d < 7; d++) {
      const day = new Date(start.getFullYear(), start.getMonth(), start.getDate() + d)
      const y = top + d * sh
      page.strokes.push(line(60, y, W - 60, y, '#9aa6b2'))
      page.texts!.push(text(60, y + 6, 160, `${DAYS[d]} ${day.getDate()}`, 15, INK))
      for (let ly = y + 38; ly < y + sh - 6; ly += 28) page.strokes.push(line(200, ly, W - 60, ly))
    }
  })

  const pages = [yearPage, ...months, ...weeks.map((w) => w.page)]
  await store.putPages(pages)
  const next = await store.updateNotebook({ ...nb, pageIds: pages.map((p) => p.id), outline: [
    { id: newId(), title: String(year), pageId: yearPage.id },
    ...months.map((p, m) => ({ id: newId(), title: MONTHS[m], pageId: p.id })),
  ] })
  if (initial) await store.deletePage(initial.id)
  return next
}
