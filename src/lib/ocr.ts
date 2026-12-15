import type { Worker } from 'tesseract.js'
import { drawImageItem, drawStroke, loadImage } from './ink'
import { loadBackground } from './render'
import { pdfPageText } from './search'
import { pageH, pageW, type OcrResult, type Page, type Stroke, type TextLine } from './types'

export const OCR_LANGUAGES: { id: string; label: string }[] = [
  { id: 'off', label: 'Off' },
  { id: 'eng', label: 'English' },
  { id: 'ben', label: 'Bangla' },
  { id: 'hin', label: 'Hindi' },
  { id: 'ara', label: 'Arabic' },
  { id: 'spa', label: 'Spanish' },
  { id: 'fra', label: 'French' },
  { id: 'deu', label: 'German' },
  { id: 'por', label: 'Portuguese' },
  { id: 'ita', label: 'Italian' },
  { id: 'jpn', label: 'Japanese' },
  { id: 'chi_sim', label: 'Chinese (Simplified)' },
  { id: 'kor', label: 'Korean' },
]

const LANG_KEY = 'gutnotes.ocrLang'
export const getOcrLang = () => localStorage.getItem(LANG_KEY) ?? 'eng'
export const setOcrLang = (l: string) => localStorage.setItem(LANG_KEY, l)

let workerP: { lang: string; p: Promise<Worker> } | null = null
function worker(lang: string) {
  if (workerP?.lang !== lang) {
    const old = workerP
    workerP = {
      lang,
      p: import('tesseract.js').then(({ createWorker }) =>
        createWorker(lang, 1, {
          workerPath: '/ocr/worker.min.js',
          corePath: '/ocr/',
          // English ships with the app; other languages download once and are cached.
          ...(lang === 'eng' ? { langPath: '/ocr/lang' } : {}),
        }),
      ),
    }
    old?.p.then((w) => w.terminate()).catch(() => {})
  }
  return workerP.p
}

// One recognition at a time keeps the page responsive.
let queue: Promise<unknown> = Promise.resolve()
function serial<T>(fn: () => Promise<T>): Promise<T> {
  const next = queue.then(fn, fn)
  queue = next.catch(() => {})
  return next
}

const ink = (p: Page) => p.strokes.filter((s) => s.tool === 'pen')

/** Changes whenever the recognisable content of a page changes. */
export function ocrKey(page: Page) {
  return [...ink(page).map((s) => s.id), '|', ...(page.images ?? []).map((i) => i.id), '|', page.pdf ? `${page.pdf.fileId}:${page.pdf.index}` : ''].join(',')
}

export function needsOcr(page: Page, lang = getOcrLang()) {
  if (lang === 'off') return false
  if (!ink(page).length && !page.images?.length && !page.pdf) {
    return !!page.ocr?.lines.length // clear stale results
  }
  return page.ocr?.key !== ocrKey(page) || page.ocr.lang !== lang
}

const SCALE = 2

/**
 * The recogniser reads letters best when they're about 40px tall. Handwriting
 * can be any size, so pick a scale from the typical height of the strokes.
 */
function inkScale(strokes: Stroke[]) {
  const hs = strokes
    .map((s) => {
      let y0 = Infinity, y1 = -Infinity
      for (const p of s.points) {
        y0 = Math.min(y0, p[1])
        y1 = Math.max(y1, p[1])
      }
      return y1 - y0
    })
    .filter((h) => h > 6)
    .sort((a, b) => a - b)
  if (!hs.length) return SCALE
  return Math.min(2.5, Math.max(0.5, 40 / hs[hs.length >> 1]))
}

/** Dark ink on white reads best, whatever colour or width it was written in. */
const asInk = (s: Stroke, scale: number): Stroke => ({ ...s, color: '#000', fill: undefined, size: Math.max(s.size, 3 / scale) })

async function recognize(canvas: HTMLCanvasElement, lang: string, scale: number, ox = 0, oy = 0): Promise<TextLine[]> {
  const w = await worker(lang)
  const { data } = await w.recognize(canvas, {}, { blocks: true, text: false })
  const lines: TextLine[] = []
  for (const b of data.blocks ?? [])
    for (const para of b.paragraphs)
      for (const l of para.lines) {
        const t = l.text.trim()
        if (!t || l.confidence < 35) continue
        lines.push({
          t,
          x: ox + l.bbox.x0 / scale,
          y: oy + l.bbox.y0 / scale,
          w: (l.bbox.x1 - l.bbox.x0) / scale,
          h: (l.bbox.y1 - l.bbox.y0) / scale,
        })
      }
  return lines
}

/** Recognises handwriting and text in images (and scanned PDF pages) on a page. */
export function recognizePage(page: Page, lang = getOcrLang()): Promise<OcrResult> {
  return serial(async () => {
    const key = ocrKey(page)
    const strokes = ink(page)
    const scanned = page.pdf ? (await pdfPageText(page.pdf.fileId, page.pdf.index)).length === 0 : false
    if (!strokes.length && !page.images?.length && !scanned) return { key, lang, lines: [] }
    const scale = strokes.length ? inkScale(strokes) : SCALE
    const c = document.createElement('canvas')
    c.width = Math.round(pageW(page) * scale)
    c.height = Math.round(pageH(page) * scale)
    const ctx = c.getContext('2d')!
    ctx.setTransform(scale, 0, 0, scale, 0, 0)
    ctx.fillStyle = '#fff'
    ctx.fillRect(0, 0, pageW(page), pageH(page))
    if (scanned) {
      const bg = await loadBackground(page, scale)
      if (bg) ctx.drawImage(bg, 0, 0, pageW(page), pageH(page))
    }
    for (const im of page.images ?? []) {
      await loadImage(im.src).catch(() => null)
      drawImageItem(ctx, im)
    }
    for (const s of strokes) drawStroke(ctx, asInk(s, scale))
    return { key, lang, lines: await recognize(c, lang, scale) }
  })
}

/** Reads a set of strokes as text, for "convert to text". */
export function recognizeStrokes(strokes: Stroke[], lang = getOcrLang() === 'off' ? 'eng' : getOcrLang()) {
  return serial(async () => {
    let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity
    for (const s of strokes)
      for (const [x, y] of s.points) {
        x0 = Math.min(x0, x - s.size)
        y0 = Math.min(y0, y - s.size)
        x1 = Math.max(x1, x + s.size)
        y1 = Math.max(y1, y + s.size)
      }
    const pad = 20
    const scale = inkScale(strokes)
    const c = document.createElement('canvas')
    c.width = Math.round((x1 - x0 + pad * 2) * scale)
    c.height = Math.round((y1 - y0 + pad * 2) * scale)
    const ctx = c.getContext('2d')!
    ctx.fillStyle = '#fff'
    ctx.fillRect(0, 0, c.width, c.height)
    ctx.setTransform(scale, 0, 0, scale, (pad - x0) * scale, (pad - y0) * scale)
    for (const s of strokes) drawStroke(ctx, asInk(s, scale))
    const lines = await recognize(c, lang, scale, x0 - pad, y0 - pad)
    return { lines, box: { x: x0, y: y0, w: x1 - x0, h: y1 - y0 } }
  })
}
