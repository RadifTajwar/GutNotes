import * as pdfjs from 'pdfjs-dist'
import workerUrl from 'pdfjs-dist/build/pdf.worker.min.mjs?url'
import type { PDFDocumentProxy } from 'pdfjs-dist'
import { getFile } from './files'
import type { FormField } from './forms'
import type { Page } from './types'

pdfjs.GlobalWorkerOptions.workerSrc = workerUrl

/** PDF points are 1/72 inch; page units are 1/96 inch. */
export const PT_TO_UNITS = 96 / 72

const docs = new Map<string, Promise<PDFDocumentProxy>>()

export function openPdfData(data: ArrayBuffer) {
  return pdfjs.getDocument({ data: new Uint8Array(data) }).promise
}

/** Opens a stored PDF once and keeps it open. */
export function openPdf(fileId: string) {
  let p = docs.get(fileId)
  if (!p) {
    p = getFile(fileId).then(async (f) => {
      if (!f) throw new Error('PDF file is missing')
      return openPdfData(await f.data.arrayBuffer())
    })
    docs.set(fileId, p)
  }
  return p
}

export interface PdfPageInfo {
  w: number
  h: number
}

export async function pdfPageSizes(doc: PDFDocumentProxy): Promise<PdfPageInfo[]> {
  const out: PdfPageInfo[] = []
  for (let i = 1; i <= doc.numPages; i++) {
    const vp = (await doc.getPage(i)).getViewport({ scale: PT_TO_UNITS })
    out.push({ w: Math.round(vp.width), h: Math.round(vp.height) })
  }
  return out
}

// Rendered pages are cached per file, page and pixel scale.
const renders = new Map<string, Promise<HTMLCanvasElement>>()
const order: string[] = []

/** Renders a PDF page to a canvas at `scale` canvas pixels per page unit. */
export function renderPdfPage(fileId: string, index: number, scale: number) {
  const bucket = Math.max(0.25, Math.round(scale * 4) / 4)
  const key = `${fileId}:${index}:${bucket}`
  let p = renders.get(key)
  if (!p) {
    p = (async () => {
      const doc = await openPdf(fileId)
      const page = await doc.getPage(index + 1)
      const vp = page.getViewport({ scale: PT_TO_UNITS * bucket })
      const c = document.createElement('canvas')
      c.width = Math.ceil(vp.width)
      c.height = Math.ceil(vp.height)
      // Draw form fields' own appearance (filled values, ticked boxes) into the page.
      await page.render({ canvas: c, canvasContext: c.getContext('2d')!, viewport: vp, annotationMode: pdfjs.AnnotationMode.ENABLE }).promise
      return c
    })()
    renders.set(key, p)
    order.push(key)
    while (order.length > 24) renders.delete(order.shift()!)
  }
  return p
}

export interface PdfLink {
  x: number
  y: number
  w: number
  h: number
  url?: string
  pageIndex?: number
}

async function destToIndex(doc: PDFDocumentProxy, dest: unknown): Promise<number | undefined> {
  try {
    const explicit = typeof dest === 'string' ? await doc.getDestination(dest) : (dest as unknown[])
    if (!explicit) return undefined
    return await doc.getPageIndex(explicit[0] as never)
  } catch {
    return undefined
  }
}

/** Link annotations on a page, in page units. */
export async function pdfLinks(doc: PDFDocumentProxy, index: number): Promise<PdfLink[]> {
  const page = await doc.getPage(index + 1)
  const vp = page.getViewport({ scale: PT_TO_UNITS })
  const out: PdfLink[] = []
  for (const a of await page.getAnnotations()) {
    if (a.subtype !== 'Link') continue
    const [x1, y1] = vp.convertToViewportPoint(a.rect[0], a.rect[1])
    const [x2, y2] = vp.convertToViewportPoint(a.rect[2], a.rect[3])
    const box = { x: Math.min(x1, x2), y: Math.min(y1, y2), w: Math.abs(x2 - x1), h: Math.abs(y2 - y1) }
    if (a.url) out.push({ ...box, url: a.url })
    else if (a.dest) {
      const pageIndex = await destToIndex(doc, a.dest)
      if (pageIndex !== undefined) out.push({ ...box, pageIndex })
    }
  }
  return out
}

/** The PDF's table of contents, flattened. */
export async function pdfOutline(doc: PDFDocumentProxy): Promise<{ title: string; pageIndex: number }[]> {
  const out: { title: string; pageIndex: number }[] = []
  const walk = async (items: Awaited<ReturnType<PDFDocumentProxy['getOutline']>> | null, depth: number) => {
    for (const it of items ?? []) {
      const pageIndex = await destToIndex(doc, it.dest)
      if (pageIndex !== undefined) out.push({ title: `${'  '.repeat(depth)}${it.title}`, pageIndex })
      if (depth < 3) await walk(it.items, depth + 1)
    }
  }
  await walk(await doc.getOutline(), 0)
  return out
}

/** Fillable form fields on a page (text, tick boxes, radio buttons, lists), in page units. */
export async function pdfFormFields(doc: PDFDocumentProxy, index: number): Promise<FormField[]> {
  const page = await doc.getPage(index + 1)
  const vp = page.getViewport({ scale: PT_TO_UNITS })
  const out: FormField[] = []
  for (const a of (await page.getAnnotations()) as Record<string, any>[]) {
    if (a.subtype !== 'Widget' || a.hidden) continue
    const kind = a.fieldType === 'Tx' ? 'text' : a.fieldType === 'Ch' ? 'choice' : a.fieldType === 'Btn' ? (a.checkBox ? 'check' : a.radioButton ? 'radio' : null) : null
    if (!kind) continue
    const [x1, y1] = vp.convertToViewportPoint(a.rect[0], a.rect[1])
    const [x2, y2] = vp.convertToViewportPoint(a.rect[2], a.rect[3])
    const value = Array.isArray(a.fieldValue) ? a.fieldValue.join(', ') : typeof a.fieldValue === 'string' ? a.fieldValue : undefined
    out.push({
      id: String(a.id),
      name: String(a.fieldName ?? a.id),
      kind,
      x: Math.min(x1, x2),
      y: Math.min(y1, y2),
      w: Math.abs(x2 - x1),
      h: Math.abs(y2 - y1),
      ...(a.multiLine ? { multiline: true } : {}),
      ...(kind === 'choice' ? { options: (a.options ?? []).map((o: { displayValue?: string; exportValue?: string }) => String(o.displayValue ?? o.exportValue ?? '')) } : {}),
      ...(value && value !== 'Off' ? { value } : {}),
      ...(a.readOnly ? { readOnly: true } : {}),
    })
  }
  return out
}

const cache = new Map<string, Promise<FormField[]>>()
/** Form fields of one PDF page, loaded once. */
export function formFields(page: Page) {
  if (!page.pdf) return Promise.resolve([])
  const key = `${page.pdf.fileId}:${page.pdf.index}`
  let p = cache.get(key)
  if (!p) {
    p = openPdf(page.pdf.fileId)
      .then((doc) => pdfFormFields(doc, page.pdf!.index))
      .catch(() => [])
    cache.set(key, p)
  }
  return p
}

/** True when any page of the notebook is a PDF page with form fields. */
export async function hasFormFields(pages: Page[]) {
  for (const p of pages) if (p.pdf && (await formFields(p)).length) return true
  return false
}

