import { fontCss, wrapText } from './render'
import { newId } from './id'
import { PAGE_H, PAGE_W, type ImageItem, type Page, type TextBox } from './types'

/**
 * Word (.docx) and PowerPoint (.pptx) import. Everything runs in the
 * browser: the document's text becomes editable text boxes and its pictures
 * become images, laid out onto pages.
 */

const MARGIN = 64
const INK = '#1d1d1f'

interface Block {
  kind: 'text' | 'image'
  text?: string
  size?: number
  bold?: boolean
  src?: string
  gapBefore?: number
}

let measureCtx: CanvasRenderingContext2D | null = null
function textHeight(text: string, size: number, width: number) {
  measureCtx ??= document.createElement('canvas').getContext('2d')!
  measureCtx.font = `${size}px ${fontCss('sans')}`
  return wrapText(measureCtx, text, width - 8).length * size * 1.35 + 6
}

async function imageSize(src: string) {
  const img = new Image()
  img.src = src
  await img.decode()
  return { w: img.naturalWidth, h: img.naturalHeight }
}

const blank = (notebookId: string, w = PAGE_W, h = PAGE_H): Page => ({
  id: newId(), notebookId, template: 'blank', paperColor: 'white', strokes: [], texts: [], images: [], ...(w !== PAGE_W || h !== PAGE_H ? { w, h } : {}),
})

/** Flows blocks top to bottom onto A4 pages. */
async function flow(blocks: Block[], notebookId: string) {
  const pages: Page[] = [blank(notebookId)]
  const width = PAGE_W - MARGIN * 2
  let y = MARGIN
  const page = () => pages[pages.length - 1]
  const room = (h: number) => {
    if (y + h > PAGE_H - MARGIN && y > MARGIN) {
      pages.push(blank(notebookId))
      y = MARGIN
    }
  }
  for (const b of blocks) {
    y += b.gapBefore ?? 0
    if (b.kind === 'image' && b.src) {
      const s = await imageSize(b.src).catch(() => null)
      if (!s) continue
      const scale = Math.min(1, width / s.w, (PAGE_H - MARGIN * 2) / s.h)
      const im: ImageItem = { id: newId(), x: MARGIN, y: 0, w: Math.round(s.w * scale), h: Math.round(s.h * scale), src: b.src }
      room(im.h)
      im.y = y
      page().images!.push(im)
      y += im.h + 8
      continue
    }
    const size = b.size ?? 16
    // Long paragraphs are split by line so they can continue on the next page.
    measureCtx ??= document.createElement('canvas').getContext('2d')!
    measureCtx.font = `${size}px ${fontCss('sans')}`
    let lines = wrapText(measureCtx, b.text ?? '', width - 8)
    while (lines.length) {
      const lh = size * 1.35
      const fit = Math.max(1, Math.floor((PAGE_H - MARGIN - y - 6) / lh))
      if (fit < 2 && y > MARGIN && lines.length > 1) {
        pages.push(blank(notebookId))
        y = MARGIN
        continue
      }
      const part = lines.slice(0, fit)
      lines = lines.slice(fit)
      const t: TextBox = { id: newId(), x: MARGIN, y, w: width, text: part.join('\n'), color: INK, size, font: 'sans' }
      page().texts!.push(t)
      y += textHeight(t.text, size, width)
      if (lines.length) {
        pages.push(blank(notebookId))
        y = MARGIN
      }
    }
  }
  return pages
}

const HEADING: Record<string, number> = { H1: 30, H2: 24, H3: 20, H4: 18, H5: 16, H6: 16 }

/** Word document → pages. */
export async function docxToPages(file: Blob, notebookId: string) {
  const mammoth = await import('mammoth')
  const { value: html } = await mammoth.convertToHtml(
    { arrayBuffer: await file.arrayBuffer() },
    { convertImage: mammoth.images.imgElement(async (img) => ({ src: `data:${img.contentType};base64,${await img.readAsBase64String()}` })) },
  )
  const doc = new DOMParser().parseFromString(`<body>${html}</body>`, 'text/html')
  const blocks: Block[] = []
  const walk = (el: Element, depth = 0) => {
    for (const child of Array.from(el.children)) {
      const tag = child.tagName
      if (tag === 'UL' || tag === 'OL') {
        Array.from(child.children).forEach((li, i) => {
          const own = Array.from(li.childNodes).filter((n) => !(n instanceof Element && (n.tagName === 'UL' || n.tagName === 'OL')))
          const text = own.map((n) => n.textContent ?? '').join('').trim()
          if (text) blocks.push({ kind: 'text', text: `${'    '.repeat(depth)}${tag === 'OL' ? `${i + 1}.` : '•'} ${text}`, size: 16 })
          for (const img of Array.from(li.querySelectorAll(':scope > img'))) blocks.push({ kind: 'image', src: (img as HTMLImageElement).src })
          walk(li, depth + 1)
        })
        continue
      }
      if (tag === 'TABLE') {
        for (const row of Array.from(child.querySelectorAll('tr'))) {
          const cells = Array.from(row.children).map((c) => (c.textContent ?? '').trim())
          blocks.push({ kind: 'text', text: cells.join('   |   '), size: 14 })
        }
        blocks.push({ kind: 'text', text: '', size: 8 })
        continue
      }
      for (const img of Array.from(child.querySelectorAll('img'))) blocks.push({ kind: 'image', src: img.getAttribute('src') ?? '' })
      const text = (child.textContent ?? '').trim()
      if (!text) continue
      const size = HEADING[tag] ?? 16
      blocks.push({ kind: 'text', text, size, gapBefore: HEADING[tag] ? 10 : 2 })
    }
  }
  walk(doc.body)
  if (!blocks.length) throw new Error('No text or pictures found in this document.')
  return flow(blocks, notebookId)
}

const SLIDE_W = 1123
const SLIDE_H = 632

/** PowerPoint deck → one landscape page per slide, with its text and pictures. */
export async function pptxToPages(file: Blob, notebookId: string) {
  const { default: JSZip } = await import('jszip')
  const zip = await JSZip.loadAsync(await file.arrayBuffer())
  const xml = async (path: string) => {
    const f = zip.file(path)
    return f ? new DOMParser().parseFromString(await f.async('text'), 'application/xml') : null
  }
  const pres = await xml('ppt/presentation.xml')
  const sz = pres?.getElementsByTagName('p:sldSz')[0]
  const emuW = Number(sz?.getAttribute('cx') ?? 12192000)
  const emuH = Number(sz?.getAttribute('cy') ?? 6858000)
  const pageH = Math.round((SLIDE_W * emuH) / emuW) || SLIDE_H
  const k = SLIDE_W / emuW

  // Slide order comes from the presentation's relationship list.
  const rels = await xml('ppt/_rels/presentation.xml.rels')
  const relTarget = new Map(Array.from(rels?.getElementsByTagName('Relationship') ?? []).map((r) => [r.getAttribute('Id'), r.getAttribute('Target')]))
  const ids = Array.from(pres?.getElementsByTagName('p:sldId') ?? []).map((s) => s.getAttribute('r:id'))
  const slidePaths = ids.map((id) => `ppt/${relTarget.get(id)}`.replace('ppt//', 'ppt/')).filter((p) => zip.file(p))
  if (!slidePaths.length) throw new Error('No slides found in this presentation.')

  const pages: Page[] = []
  for (const path of slidePaths) {
    const page = blank(notebookId, SLIDE_W, pageH)
    const doc = await xml(path)
    if (!doc) continue
    const srels = await xml(path.replace('slides/', 'slides/_rels/') + '.rels')
    const media = new Map(Array.from(srels?.getElementsByTagName('Relationship') ?? []).map((r) => [r.getAttribute('Id'), r.getAttribute('Target')]))
    const off = (el: Element) => {
      const o = el.getElementsByTagName('a:off')[0]
      const e = el.getElementsByTagName('a:ext')[0]
      return o && e
        ? { x: Number(o.getAttribute('x')) * k, y: Number(o.getAttribute('y')) * k, w: Number(e.getAttribute('cx')) * k, h: Number(e.getAttribute('cy')) * k }
        : null
    }
    let fallbackY = 40
    for (const sp of Array.from(doc.getElementsByTagName('p:sp'))) {
      const paras = Array.from(sp.getElementsByTagName('a:p'))
        .map((p) => Array.from(p.getElementsByTagName('a:t')).map((t) => t.textContent ?? '').join(''))
        .filter((t) => t.trim())
      if (!paras.length) continue
      const ph = sp.getElementsByTagName('p:ph')[0]?.getAttribute('type') ?? ''
      const title = ph === 'title' || ph === 'ctrTitle'
      const firstSize = sp.getElementsByTagName('a:rPr')[0]?.getAttribute('sz')
      const size = firstSize ? Math.max(12, Math.min(48, Math.round((Number(firstSize) / 100) * 1.33 * (SLIDE_W / 960)))) : title ? 36 : 20
      const box = off(sp) ?? { x: 40, y: fallbackY, w: SLIDE_W - 80, h: 0 }
      const text = title ? paras.join(' ') : paras.map((p) => (paras.length > 1 ? `• ${p}` : p)).join('\n')
      page.texts!.push({ id: newId(), x: Math.round(box.x), y: Math.round(box.y), w: Math.round(Math.max(120, box.w)), text, color: INK, size, font: 'sans' })
      fallbackY = box.y + Math.max(box.h, textHeight(text, size, box.w)) + 12
    }
    for (const pic of Array.from(doc.getElementsByTagName('p:pic'))) {
      const rid = pic.getElementsByTagName('a:blip')[0]?.getAttribute('r:embed')
      const target = rid && media.get(rid)
      const box = off(pic)
      if (!target || !box) continue
      const mediaPath = new URL(target, `https://x/${path}`).pathname.slice(1)
      const f = zip.file(mediaPath)
      const ext = mediaPath.split('.').pop()?.toLowerCase()
      const type = ext === 'png' ? 'image/png' : ext === 'gif' ? 'image/gif' : ext === 'svg' ? 'image/svg+xml' : 'image/jpeg'
      if (!f || !['png', 'jpg', 'jpeg', 'gif', 'svg'].includes(ext ?? '')) continue
      page.images!.push({ id: newId(), x: Math.round(box.x), y: Math.round(box.y), w: Math.round(box.w), h: Math.round(box.h), src: `data:${type};base64,${await f.async('base64')}` })
    }
    pages.push(page)
  }
  return pages
}

/** Plain text (e.g. an email body) → pages, with the subject as a heading. */
export async function textToPages(title: string, text: string, notebookId: string) {
  const blocks: Block[] = [{ kind: 'text', text: title, size: 26 }]
  for (const para of text.replace(/\r/g, '').split(/\n{2,}/)) if (para.trim()) blocks.push({ kind: 'text', text: para.trim(), size: 16, gapBefore: 6 })
  return flow(blocks, notebookId)
}
