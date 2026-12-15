import { newId } from './id'
import { PAGE_H, PAGE_W, type Page, type Stroke, type TextBox } from './types'

/**
 * The template gallery: ready-made pages (planners, trackers, study and music sheets) built
 * from locked lines and editable text, so they stay crisp at any zoom and export cleanly.
 * Everything here is free and made for GutNotes.
 */
const W = PAGE_W
const H = PAGE_H
const M = 56
const INK = '#2f3a46'
const SOFT = '#c3ccd6'
const FAINT = '#dde3ea'
const ACCENT = '#1f6f62'

const txt = (x: number, y: number, w: number, t: string, size = 15, color = INK): TextBox => ({ id: newId(), x, y, w, text: t, size, color, font: 'sans' })
const ln = (x1: number, y1: number, x2: number, y2: number, color = FAINT, size = 1): Stroke => ({
  id: newId(), tool: 'pen', color, size, pressure: false, shape: true, locked: true, points: [[x1, y1, 0.5], [x2, y2, 0.5]],
})
const box = (x: number, y: number, w: number, h: number, color = SOFT, size = 1.2): Stroke => ({
  id: newId(), tool: 'pen', color, size, pressure: false, shape: true, locked: true,
  points: [[x, y, 0.5], [x + w, y, 0.5], [x + w, y + h, 0.5], [x, y + h, 0.5], [x, y, 0.5]],
})
const check = (x: number, y: number) => box(x, y, 14, 14, '#9aa5b1', 1.2)

type Parts = { strokes: Stroke[]; texts: TextBox[] }
const parts = (): Parts => ({ strokes: [], texts: [] })
const title = (p: Parts, t: string, sub?: string) => {
  p.texts.push(txt(M, 40, W - 2 * M, t, 28, ACCENT))
  if (sub) p.texts.push(txt(M, 84, W - 2 * M, sub, 13, '#8a94a0'))
  p.strokes.push(ln(M, 112, W - M, 112, ACCENT, 1.5))
}
const rule = (p: Parts, y0: number, y1: number, gap = 32, x0 = M, x1 = W - M) => {
  for (let y = y0; y <= y1; y += gap) p.strokes.push(ln(x0, y, x1, y))
}

export interface GalleryTemplate {
  id: string
  name: string
  category: 'Planning' | 'Study' | 'Work' | 'Creative' | 'Life'
  build: () => Parts & { w?: number; h?: number }
}

export const TEMPLATES: GalleryTemplate[] = [
  {
    id: 'daily', name: 'Daily planner', category: 'Planning',
    build: () => {
      const p = parts()
      title(p, 'Today', 'Date: ____________')
      const mid = W / 2 + 10
      p.texts.push(txt(M, 128, 200, 'Schedule', 16, ACCENT))
      for (let h = 6, y = 166; h <= 22; h++, y += 50) {
        p.texts.push(txt(M, y - 2, 50, `${String(h).padStart(2, '0')}:00`, 11, '#8a94a0'))
        p.strokes.push(ln(M + 48, y + 18, mid - 24, y + 18))
      }
      p.texts.push(txt(mid, 128, 200, 'Top priorities', 16, ACCENT))
      for (let i = 0; i < 3; i++) (p.strokes.push(check(mid, 172 + i * 40)), p.strokes.push(ln(mid + 24, 186 + i * 40, W - M, 186 + i * 40)))
      p.texts.push(txt(mid, 300, 200, 'To do', 16, ACCENT))
      for (let i = 0; i < 9; i++) (p.strokes.push(check(mid, 344 + i * 36)), p.strokes.push(ln(mid + 24, 358 + i * 36, W - M, 358 + i * 36)))
      p.texts.push(txt(mid, 680, 200, 'Notes', 16, ACCENT))
      rule(p, 740, H - 60, 32, mid, W - M)
      return p
    },
  },
  {
    id: 'weekly', name: 'Weekly planner', category: 'Planning',
    build: () => {
      const p = parts()
      title(p, 'This week', 'Week of: ____________')
      const days = Array.from({ length: 7 }, (_, d) => new Date(2024, 0, 1 + d).toLocaleString(undefined, { weekday: 'long' }))
      const cw = (W - 2 * M - 16) / 2
      const ch = 200
      ;[...days, 'Notes'].forEach((d, i) => {
        const x = M + (i % 2) * (cw + 16)
        const y = 130 + Math.floor(i / 2) * (ch + 16)
        p.strokes.push(box(x, y, cw, ch))
        p.texts.push(txt(x + 10, y + 8, cw - 20, d, 15, ACCENT))
        rule(p, y + 64, y + ch - 12, 30, x + 10, x + cw - 10)
      })
      return p
    },
  },
  {
    id: 'todo', name: 'To-do list', category: 'Planning',
    build: () => {
      const p = parts()
      title(p, 'To do')
      for (let y = 150; y < H - 60; y += 38) (p.strokes.push(check(M, y - 14)), p.strokes.push(ln(M + 26, y, W - M, y)))
      return p
    },
  },
  {
    id: 'habits', name: 'Habit tracker', category: 'Life',
    build: () => {
      const p = parts()
      title(p, 'Habit tracker', 'Month: ____________')
      const rows = 12
      const labelW = 170
      const cell = (W - 2 * M - labelW) / 31
      const top = 160
      const rh = 56
      for (let d = 1; d <= 31; d++) p.texts.push(txt(M + labelW + (d - 1) * cell, top - 26, cell + 4, String(d), 9, '#8a94a0'))
      for (let r = 0; r <= rows; r++) p.strokes.push(ln(M, top + r * rh, W - M, top + r * rh, SOFT))
      for (let d = 0; d <= 31; d++) p.strokes.push(ln(M + labelW + d * cell, top, M + labelW + d * cell, top + rows * rh, d % 7 === 0 ? SOFT : FAINT))
      p.strokes.push(ln(M, top, M, top + rows * rh, SOFT))
      return p
    },
  },
  {
    id: 'meeting', name: 'Meeting notes', category: 'Work',
    build: () => {
      const p = parts()
      title(p, 'Meeting')
      const field = (y: number, label: string) => (p.texts.push(txt(M, y - 22, 120, label, 13, '#8a94a0')), p.strokes.push(ln(M + 110, y, W - M, y)))
      field(150, 'Date')
      field(190, 'Attendees')
      field(230, 'Agenda')
      p.texts.push(txt(M, 262, 200, 'Notes', 16, ACCENT))
      rule(p, 320, 760, 32)
      p.texts.push(txt(M, 790, 200, 'Action items', 16, ACCENT))
      for (let y = 850; y < H - 50; y += 36) (p.strokes.push(check(M, y - 14)), p.strokes.push(ln(M + 26, y, W - 220, y)), p.strokes.push(ln(W - 200, y, W - M, y)))
      p.texts.push(txt(W - 200, 812, 144, 'Owner', 11, '#8a94a0'))
      return p
    },
  },
  {
    id: 'study', name: 'Study notes', category: 'Study',
    build: () => {
      const p = parts()
      title(p, 'Topic', 'Class: __________   Date: __________')
      const cue = 220
      p.strokes.push(ln(M + cue, 120, M + cue, H - 250, SOFT, 1.2))
      p.texts.push(txt(M, 124, cue - 10, 'Questions and key words', 12, ACCENT))
      rule(p, 160, H - 260, 32, M + cue + 12)
      p.strokes.push(box(M, H - 230, W - 2 * M, 180))
      p.texts.push(txt(M + 10, H - 222, 300, 'Summary', 15, ACCENT))
      return p
    },
  },
  {
    id: 'reading', name: 'Reading log', category: 'Study',
    build: () => {
      const p = parts()
      title(p, 'Reading log')
      const cols = [['Title', 250], ['Author', 170], ['Pages', 70], ['Rating', 90], ['Done', 102]] as const
      let x = M
      for (const [label, w] of cols) (p.texts.push(txt(x + 6, 128, w, label, 12, ACCENT)), (x += w))
      for (let y = 156; y < H - 50; y += 40) p.strokes.push(ln(M, y, W - M, y, SOFT))
      x = M
      for (const [, w] of cols) (p.strokes.push(ln(x, 156, x, H - 52, FAINT)), (x += w))
      p.strokes.push(ln(W - M, 156, W - M, H - 52, FAINT))
      return p
    },
  },
  {
    id: 'budget', name: 'Budget tracker', category: 'Life',
    build: () => {
      const p = parts()
      title(p, 'Budget', 'Month: ____________   Income: ____________')
      const cols = [['Date', 90], ['Item', 280], ['Category', 160], ['Amount', 152]] as const
      let x = M
      for (const [label, w] of cols) (p.texts.push(txt(x + 6, 128, w, label, 12, ACCENT)), (x += w))
      for (let y = 156; y < H - 100; y += 34) p.strokes.push(ln(M, y, W - M, y, FAINT))
      x = M
      for (const [, w] of cols) (p.strokes.push(ln(x, 156, x, H - 110, FAINT)), (x += w))
      p.strokes.push(box(W - M - 240, H - 90, 240, 44))
      p.texts.push(txt(W - M - 232, H - 80, 100, 'Total', 14, ACCENT))
      return p
    },
  },
  {
    id: 'music', name: 'Music staff', category: 'Creative',
    build: () => {
      const p = parts()
      for (let s = 0; s < 12; s++) {
        const y0 = 80 + s * 84
        for (let l = 0; l < 5; l++) p.strokes.push(ln(M, y0 + l * 9, W - M, y0 + l * 9, '#9aa5b1'))
      }
      return p
    },
  },
  {
    id: 'storyboard', name: 'Storyboard', category: 'Creative',
    build: () => {
      const p = parts()
      title(p, 'Storyboard', 'Scene: ____________')
      const fw = (W - 2 * M - 24) / 2
      const fh = fw * 9 / 16
      for (let i = 0; i < 6; i++) {
        const x = M + (i % 2) * (fw + 24)
        const y = 134 + Math.floor(i / 2) * (fh + 92)
        p.strokes.push(box(x, y, fw, fh, '#9aa5b1', 1.4))
        p.texts.push(txt(x, y + fh + 4, 40, String(i + 1), 11, '#8a94a0'))
        p.strokes.push(ln(x + 20, y + fh + 30, x + fw, y + fh + 30))
        p.strokes.push(ln(x, y + fh + 60, x + fw, y + fh + 60))
      }
      return p
    },
  },
  {
    id: 'handwriting', name: 'Handwriting practice', category: 'Study',
    build: () => {
      const p = parts()
      for (let y = 90; y < H - 60; y += 72) {
        p.strokes.push(ln(M, y, W - M, y, '#c7d0da'))
        const mid = { ...ln(M, y + 20, W - M, y + 20, '#dfe6ee'), points: [] as Stroke['points'] }
        // Dashed midline.
        for (let x = M; x < W - M; x += 14) p.strokes.push({ ...mid, id: newId(), points: [[x, y + 20, 0.5], [Math.min(x + 7, W - M), y + 20, 0.5]] })
        p.strokes.push(ln(M, y + 40, W - M, y + 40, '#e0857b'))
        p.strokes.push(ln(M, y + 56, W - M, y + 56, '#eef1f5'))
      }
      return p
    },
  },
  {
    id: 'graph', name: 'Graph with axes', category: 'Study',
    build: () => {
      const p = parts()
      const g = 20
      for (let x = M; x <= W - M; x += g) p.strokes.push(ln(x, M, x, H - M, (x - M) % (g * 5) ? '#eef1f5' : FAINT))
      for (let y = M; y <= H - M; y += g) p.strokes.push(ln(M, y, W - M, y, (y - M) % (g * 5) ? '#eef1f5' : FAINT))
      const cx = M + Math.round((W - 2 * M) / 2 / g) * g
      const cy = M + Math.round((H - 2 * M) / 2 / g) * g
      p.strokes.push(ln(M, cy, W - M, cy, '#6b7684', 1.6), ln(cx, M, cx, H - M, '#6b7684', 1.6))
      p.texts.push(txt(W - M - 14, cy + 4, 20, 'x', 13, '#6b7684'), txt(cx + 6, M, 20, 'y', 13, '#6b7684'))
      return p
    },
  },
]

export const CATEGORIES = ['All', 'Planning', 'Study', 'Work', 'Creative', 'Life'] as const

export function templatePage(tpl: GalleryTemplate, notebookId: string): Page {
  const { strokes, texts, w, h } = tpl.build()
  return { id: newId(), notebookId, template: 'blank', paperColor: 'white', strokes, texts, ...(w ? { w } : {}), ...(h ? { h } : {}) }
}

/** Free sticker packs, drawn from emoji so they work offline and in PDF exports. */
export const STICKER_PACKS: Record<string, string[]> = {
  Basics: ['⭐', '✅', '❗', '❓', '💡', '📌', '🔥', '❤️', '👍', '🎯', '📅', '⏰', '📝', '🧠', '🌱', '🎉', '➡️', '⚠️', '☕', '😊'],
  Study: ['📚', '✏️', '📐', '🧪', '🔬', '🧮', '🌍', '🎓', '📖', '🗂️', '🖍️', '📎', '🔖', '🧾', '💯', '🏆'],
  Mood: ['😀', '🙂', '😐', '😕', '😢', '😴', '😡', '🤩', '🥳', '😌', '🤔', '😅', '🥰', '😎', '🤯', '🫶'],
  Weather: ['☀️', '🌤️', '⛅', '☁️', '🌧️', '⛈️', '🌨️', '🌈', '🌙', '⭐', '❄️', '🌪️', '🌫️', '🌡️', '☔', '💨'],
  Food: ['🍎', '🥑', '🥗', '🍕', '🍔', '🍜', '🍣', '🍩', '🍰', '🍫', '🥤', '🍵', '🍳', '🥐', '🍌', '🍉'],
  Travel: ['✈️', '🚆', '🚗', '🚲', '🗺️', '🧳', '🏖️', '🏔️', '🏕️', '🗽', '🏯', '🎡', '📷', '🎫', '🛳️', '🌴'],
  Fitness: ['🏃', '🚴', '🏊', '🧘', '🏋️', '⚽', '🏀', '🎾', '🥾', '💪', '💧', '🛌', '🥦', '⌚', '📈', '🔥'],
}
