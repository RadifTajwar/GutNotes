import * as pdfjs from 'pdfjs-dist'
import * as store from './db'
import { openPdf, PT_TO_UNITS } from './pdf'
import { textBox } from './geometry'
import { isUnlocked } from './lock'
import { htmlToText } from './richtext'
import type { Notebook, Page, TextLine } from './types'

export type HitSource = 'text' | 'pdf' | 'ink' | 'title'

export interface Hit {
  source: HitSource
  pageId: string
  /** Box of the match in page units. */
  box: { x: number; y: number; w: number; h: number }
  snippet: string
}

// ---------- PDF text layer ----------
const pdfText = new Map<string, Promise<TextLine[]>>()

/** The text of a PDF page with positions in page units (empty for scanned pages). */
export function pdfPageText(fileId: string, index: number) {
  const key = `${fileId}:${index}`
  let p = pdfText.get(key)
  if (!p) {
    p = (async () => {
      const doc = await openPdf(fileId)
      const page = await doc.getPage(index + 1)
      const vp = page.getViewport({ scale: PT_TO_UNITS })
      const content = await page.getTextContent()
      const out: TextLine[] = []
      for (const it of content.items) {
        if (!('str' in it) || !it.str.trim()) continue
        const m = pdfjs.Util.transform(vp.transform, it.transform)
        const h = Math.hypot(m[2], m[3])
        out.push({ t: it.str, x: m[4], y: m[5] - h, w: it.width * PT_TO_UNITS, h: h * 1.15 })
      }
      return out
    })().catch(() => [])
    pdfText.set(key, p)
  }
  return p
}

/** Every searchable line on a page, with where it came from. */
export async function pageLines(page: Page): Promise<(TextLine & { source: HitSource })[]> {
  const lines: (TextLine & { source: HitSource })[] = []
  for (const t of page.texts ?? []) {
    const b = textBox(t)
    const rows = t.text.split('\n')
    const lh = b.h / Math.max(1, rows.length)
    rows.forEach((r, i) => r.trim() && lines.push({ source: 'text', t: r, x: b.x, y: b.y + i * lh, w: b.w, h: lh }))
  }
  for (const n of page.stickies ?? []) {
    const rows = n.text.split('\n')
    rows.forEach((r, i) => r.trim() && lines.push({ source: 'text', t: r, x: n.x + 12, y: n.y + 14 + i * 21, w: n.w - 24, h: 21 }))
  }
  if (page.pdf) for (const l of await pdfPageText(page.pdf.fileId, page.pdf.index)) lines.push({ ...l, source: 'pdf' })
  for (const l of page.ocr?.lines ?? []) lines.push({ ...l, source: 'ink' })
  return lines
}

const norm = (s: string) => s.toLowerCase().normalize('NFKD').replace(/[̀-ͯ]/g, '')

function snippetAround(text: string, at: number, len: number) {
  const start = Math.max(0, at - 30)
  const end = Math.min(text.length, at + len + 40)
  return (start > 0 ? '…' : '') + text.slice(start, end).trim() + (end < text.length ? '…' : '')
}

/** Finds a query on one page. Matches are boxed proportionally within their line. */
export async function searchPage(page: Page, query: string): Promise<Hit[]> {
  const q = norm(query.trim())
  if (!q) return []
  const hits: Hit[] = []
  for (const l of await pageLines(page)) {
    const t = norm(l.t)
    let i = t.indexOf(q)
    while (i >= 0) {
      const k = l.t.length || 1
      hits.push({
        source: l.source,
        pageId: page.id,
        box: { x: l.x + (l.w * i) / k, y: l.y, w: Math.max(8, (l.w * q.length) / k), h: l.h },
        snippet: snippetAround(l.t, i, q.length),
      })
      i = t.indexOf(q, i + q.length)
    }
  }
  return hits
}

export interface NotebookResult {
  notebook: Notebook
  titleMatch: boolean
  hits: (Hit & { pageIndex: number })[]
}

/** Searches titles, typed text, PDF text and recognised handwriting in every notebook. */
export async function searchAll(query: string, signal?: { cancelled: boolean }): Promise<NotebookResult[]> {
  const q = norm(query.trim())
  if (!q) return []
  const out: NotebookResult[] = []
  const notebooks = (await store.listNotebooks()).filter((n) => !n.trashedAt).sort((a, b) => b.updatedAt - a.updatedAt)
  for (const nb of notebooks) {
    if (signal?.cancelled) break
    if (nb.lock && !isUnlocked(nb.id)) continue // locked notebooks stay out of search
    const hits: NotebookResult['hits'] = []
    if (nb.kind === 'document') {
      const text = htmlToText(nb.doc?.html ?? '')
      const at = norm(text).indexOf(q)
      if (at >= 0) hits.push({ source: 'text', pageId: nb.pageIds[0] ?? '', box: { x: 0, y: 0, w: 0, h: 0 }, snippet: snippetAround(text, at, q.length), pageIndex: 0 })
      const titleMatch = norm(nb.title).includes(q)
      if (titleMatch || hits.length) out.push({ notebook: nb, titleMatch, hits })
      continue
    }
    const pages = await store.getPages(nb)
    for (let i = 0; i < pages.length; i++) for (const h of await searchPage(pages[i], query)) hits.push({ ...h, pageIndex: i })
    const titleMatch = norm(nb.title).includes(q)
    if (titleMatch || hits.length) out.push({ notebook: nb, titleMatch, hits })
  }
  return out
}
