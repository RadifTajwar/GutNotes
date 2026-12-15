import { BlendMode, PDFDocument, PDFHexString, PDFName, PDFNull, PDFString, rgb, StandardFonts, type PDFFont, type PDFPage, type PDFRef } from 'pdf-lib'
import { getFile } from './files'
import { HIGHLIGHT_ALPHA, dashPattern, strokeSvgPath } from './ink'
import { drawBackground, loadBackground, renderPage } from './render'
import { displayText } from './geometry'
import { pageH, pageW, type OutlineEntry, type Page } from './types'

const PT = 0.75 // page units (1/96 in) to PDF points (1/72 in)

function hex(c: string) {
  const m = /^#?([0-9a-f]{6})([0-9a-f]{2})?$/i.exec(c.trim())
  if (!m) return { color: rgb(0, 0, 0), alpha: 1 }
  const n = parseInt(m[1], 16)
  return {
    color: rgb(((n >> 16) & 255) / 255, ((n >> 8) & 255) / 255, (n & 255) / 255),
    alpha: m[2] ? parseInt(m[2], 16) / 255 : 1,
  }
}

async function canvasBytes(c: HTMLCanvasElement, type: 'image/png' | 'image/jpeg') {
  const blob = await new Promise<Blob>((r) => c.toBlob((b) => r(b!), type, 0.9))
  return new Uint8Array(await blob.arrayBuffer())
}

function wrap(font: PDFFont, size: number, text: string, max: number) {
  const lines: string[] = []
  for (const para of text.split('\n')) {
    let line = ''
    for (const word of para.split(/(\s+)/)) {
      const test = line + word
      if (line && font.widthOfTextAtSize(test, size) > max) {
        lines.push(line.trimEnd())
        line = word.trimStart()
      } else line = test
    }
    lines.push(line)
  }
  return lines
}

async function drawPageContent(doc: PDFDocument, out: PDFPage, page: Page, fonts: Record<string, PDFFont>) {
  // Page units start at the top-left of the visible (crop) box.
  const box = out.getCropBox()
  const X0 = box.x
  const H = box.y + box.height
  // Rotated or cropped pictures and rotated text are drawn as a picture layer.
  const fancyImages = (page.images ?? []).filter((im) => im.rot || im.crop)
  const turnedTexts = (page.texts ?? []).filter((t) => t.rot)
  const layer = async (p: Page) => {
    const c = await renderPage(p, 2, { background: false })
    const img = await doc.embedPng(await canvasBytes(c, 'image/png'))
    out.drawImage(img, { x: X0, y: box.y, width: box.width, height: box.height })
  }
  if (fancyImages.length) await layer({ ...page, strokes: [], stickies: [], texts: [], images: fancyImages })
  for (const im of page.images ?? []) {
    if (im.rot || im.crop) continue
    const bytes = await fetch(im.src).then((r) => r.arrayBuffer())
    const img = im.src.startsWith('data:image/png') ? await doc.embedPng(bytes) : await doc.embedJpg(bytes)
    out.drawImage(img, { x: X0 + im.x * PT, y: H - (im.y + im.h) * PT, width: im.w * PT, height: im.h * PT })
  }
  for (const s of page.strokes) {
    const path = strokeSvgPath(s)
    if (!path) continue
    const { color, alpha } = hex(s.color)
    const hl = s.tool === 'highlighter'
    const common = { x: X0, y: H, scale: PT, blendMode: hl ? BlendMode.Multiply : undefined }
    if (s.shape || s.dash) {
      if (s.fill) {
        const f = hex(s.fill)
        out.drawSvgPath(path, { ...common, color: f.color, opacity: f.alpha })
      }
      out.drawSvgPath(path, { ...common, borderColor: color, borderWidth: s.size, borderOpacity: alpha, borderLineCap: 1, ...(dashPattern(s) ? { borderDashArray: dashPattern(s)! } : {}) })
    } else out.drawSvgPath(path, { ...common, color, opacity: hl ? HIGHLIGHT_ALPHA : alpha })
  }
  if (turnedTexts.length) await layer({ ...page, strokes: [], stickies: [], images: [], texts: turnedTexts })
  for (const t of page.texts ?? []) {
    if (t.rot) continue
    const font = fonts[t.font]
    const { color } = hex(t.color)
    const lh = t.size * 1.35
    try {
      wrap(font, t.size, displayText(t), t.w - 8).forEach((line, i) => {
        const lw = font.widthOfTextAtSize(line, t.size)
        const lx = t.align === 'center' ? t.x + (t.w - lw) / 2 : t.align === 'right' ? t.x + t.w - 5 - lw : t.x + 5
        out.drawText(line, {
          x: X0 + lx * PT,
          y: H - (t.y + 3 + i * lh + t.size * 0.95) * PT,
          size: t.size * PT,
          font,
          color,
        })
      })
    } catch {
      // Characters the built-in PDF fonts can't encode: draw the box as a picture.
      const c = await renderPage({ ...page, strokes: [], images: [], stickies: [], texts: [t] }, 2, { background: false })
      const img = await doc.embedPng(await canvasBytes(c, 'image/png'))
      out.drawImage(img, { x: X0, y: box.y, width: box.width, height: box.height })
    }
  }
  if (page.stickies?.length) {
    // Sticky notes are rotated paper; a picture keeps them looking the same.
    const c = await renderPage({ ...page, strokes: [], images: [], texts: [] }, 2, { background: false })
    const img = await doc.embedPng(await canvasBytes(c, 'image/png'))
    out.drawImage(img, { x: X0, y: box.y, width: box.width, height: box.height })
  }
}

/** Builds a PDF of the pages: ink, shapes and text stay vector, imported PDF pages keep their original content. */
/** Clickable areas: web links open the address, page links jump to that page in the PDF. */
function addLinks(doc: PDFDocument, out: PDFPage, page: Page, pageRefs: Map<string, PDFRef>) {
  const box = out.getCropBox()
  const X0 = box.x
  const H = box.y + box.height
  for (const l of page.links ?? []) {
    const rect = [X0 + l.x * PT, H - (l.y + l.h) * PT, X0 + (l.x + l.w) * PT, H - l.y * PT]
    const target = l.pageId ? pageRefs.get(l.pageId) : undefined
    if (!l.url && !target) continue
    const annot = doc.context.obj({
      Type: 'Annot',
      Subtype: 'Link',
      Rect: rect,
      Border: [0, 0, 0],
      ...(l.url
        ? { A: { Type: 'Action', S: 'URI', URI: PDFString.of(l.url) } }
        : { Dest: [target!, PDFName.of('XYZ'), PDFNull, PDFNull, PDFNull] }),
    })
    out.node.addAnnot(doc.context.register(annot))
  }
}

/** The notebook's outline as PDF bookmarks. */
function addOutline(doc: PDFDocument, outline: OutlineEntry[], pageRefs: Map<string, PDFRef>) {
  const entries = outline.filter((e) => pageRefs.has(e.pageId))
  if (!entries.length) return
  const rootRef = doc.context.nextRef()
  const refs = entries.map(() => doc.context.nextRef())
  entries.forEach((e, i) => {
    doc.context.assign(
      refs[i],
      doc.context.obj({
        Title: PDFHexString.fromText(e.title),
        Parent: rootRef,
        Dest: [pageRefs.get(e.pageId)!, PDFName.of('XYZ'), PDFNull, PDFNull, PDFNull],
        ...(i > 0 ? { Prev: refs[i - 1] } : {}),
        ...(i < refs.length - 1 ? { Next: refs[i + 1] } : {}),
      }),
    )
  })
  doc.context.assign(rootRef, doc.context.obj({ Type: 'Outlines', First: refs[0], Last: refs[refs.length - 1], Count: refs.length }))
  doc.catalog.set(PDFName.of('Outlines'), rootRef)
  doc.catalog.set(PDFName.of('PageMode'), PDFName.of('UseOutlines'))
}

export async function exportPdf(title: string, pages: Page[], opts: { outline?: OutlineEntry[] } = {}) {
  const doc = await PDFDocument.create()
  doc.setTitle(title)
  doc.setCreator('GutNotes')
  const fonts = {
    sans: await doc.embedFont(StandardFonts.Helvetica),
    serif: await doc.embedFont(StandardFonts.TimesRoman),
    mono: await doc.embedFont(StandardFonts.Courier),
    hand: await doc.embedFont(StandardFonts.HelveticaOblique),
  }
  const sources = new Map<string, PDFDocument>()
  const outPages: [Page, PDFPage][] = []
  for (const page of pages) {
    let out: PDFPage
    if (page.pdf) {
      let src = sources.get(page.pdf.fileId)
      if (!src) {
        const f = await getFile(page.pdf.fileId)
        src = await PDFDocument.load(await f!.data.arrayBuffer(), { ignoreEncryption: true })
        sources.set(page.pdf.fileId, src)
      }
      const [copied] = await doc.copyPages(src, [page.pdf.index])
      out = doc.addPage(copied)
    } else {
      out = doc.addPage([pageW(page) * PT, pageH(page) * PT])
      // Paper pattern or template as a background picture.
      const c = document.createElement('canvas')
      const k = 2
      c.width = pageW(page) * k
      c.height = pageH(page) * k
      const ctx = c.getContext('2d')!
      ctx.setTransform(k, 0, 0, k, 0, 0)
      drawBackground(ctx, page, await loadBackground(page, k))
      const bg = await doc.embedJpg(await canvasBytes(c, 'image/jpeg'))
      out.drawImage(bg, { x: 0, y: 0, width: out.getWidth(), height: out.getHeight() })
    }
    await drawPageContent(doc, out, page, fonts)
    outPages.push([page, out])
  }
  const pageRefs = new Map(outPages.map(([p, o]) => [p.id, o.ref]))
  for (const [page, out] of outPages) addLinks(doc, out, page, pageRefs)
  if (opts.outline?.length) addOutline(doc, opts.outline, pageRefs)
  return new Blob([(await doc.save()) as Uint8Array<ArrayBuffer>], { type: 'application/pdf' })
}

export async function pageToPng(page: Page, scale = 2) {
  const c = await renderPage(page, scale)
  return new Promise<Blob>((r) => c.toBlob((b) => r(b!), 'image/png'))
}

export function download(blob: Blob, name: string) {
  const a = document.createElement('a')
  a.href = URL.createObjectURL(blob)
  a.download = name
  document.body.appendChild(a)
  a.click()
  a.remove()
  setTimeout(() => URL.revokeObjectURL(a.href), 10_000)
}

export const safeName = (s: string) => s.replace(/[\\/:*?"<>|]+/g, ' ').trim() || 'GutNotes'

/** Prints pages by rendering them as pictures into a print-only container. */
export async function printPages(pages: Page[]) {
  const root = document.createElement('div')
  root.className = 'print-root'
  for (const p of pages) {
    const c = await renderPage(p, 2)
    const img = document.createElement('img')
    img.src = c.toDataURL('image/png')
    img.style.aspectRatio = `${pageW(p)} / ${pageH(p)}`
    root.appendChild(img)
  }
  document.body.appendChild(root)
  await Promise.all([...root.querySelectorAll('img')].map((i) => i.decode().catch(() => null)))
  window.print()
  root.remove()
}

