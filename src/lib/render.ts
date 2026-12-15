import { displayText, textRect } from './geometry'
import { getFile } from './files'
import { drawImageItem, drawStroke, loadImage } from './ink'
import { drawPaper } from './paper'
import { renderPdfPage } from './pdf'
import { pageH, pageW, type Page, type StickyNote, type TextBox } from './types'

export const FONT_CSS: Record<'sans' | 'serif' | 'mono' | 'hand', string> = {
  sans: 'ui-rounded, system-ui, -apple-system, "Segoe UI", sans-serif',
  serif: 'Georgia, "Times New Roman", serif',
  mono: 'ui-monospace, Menlo, Consolas, monospace',
  hand: '"Bradley Hand", "Segoe Print", "Comic Sans MS", cursive',
}

/** CSS font-family for a text box font, including fonts the user added. */
export function fontCss(f: TextBox['font']) {
  if (f.startsWith('custom:')) return `"gn-${f.slice(7)}", ${FONT_CSS.sans}`
  return FONT_CSS[f as keyof typeof FONT_CSS] ?? FONT_CSS.sans
}

const bgImages = new Map<string, Promise<HTMLImageElement | null>>()
function templateImage(fileId: string) {
  let p = bgImages.get(fileId)
  if (!p) {
    p = getFile(fileId).then(async (f) => {
      if (!f) return null
      const img = new Image()
      img.src = URL.createObjectURL(f.data)
      await img.decode()
      return img
    })
    bgImages.set(fileId, p)
  }
  return p
}

/** The page's PDF page or custom template, rendered for `scale` pixels per unit, if it has one. */
export async function loadBackground(page: Page, scale: number): Promise<CanvasImageSource | null> {
  try {
    if (page.pdf) return await renderPdfPage(page.pdf.fileId, page.pdf.index, scale)
    if (page.bgFileId) return await templateImage(page.bgFileId)
  } catch (e) {
    console.warn('Could not load page background', e)
  }
  return null
}

export function drawBackground(ctx: CanvasRenderingContext2D, page: Page, bg: CanvasImageSource | null) {
  const w = pageW(page)
  const h = pageH(page)
  if (page.pdf || page.bgFileId) {
    ctx.fillStyle = '#fff'
    ctx.fillRect(0, 0, w, h)
    if (bg) ctx.drawImage(bg, 0, 0, w, h)
  } else drawPaper(ctx, page.template, page.paperColor, w, h, page.paperOpts)
}

export function wrapText(ctx: CanvasRenderingContext2D, text: string, maxWidth: number) {
  const lines: string[] = []
  for (const para of text.split('\n')) {
    let line = ''
    for (const word of para.split(/(\s+)/)) {
      const test = line + word
      if (line && ctx.measureText(test).width > maxWidth) {
        lines.push(line.trimEnd())
        line = word.trimStart()
      } else line = test
    }
    lines.push(line)
  }
  return lines
}

export function drawTexts(ctx: CanvasRenderingContext2D, texts: TextBox[]) {
  for (const t of texts) {
    ctx.save()
    if (t.rot) {
      const r = textRect(t)
      ctx.translate(r.x + r.w / 2, r.y + r.h / 2)
      ctx.rotate((t.rot * Math.PI) / 180)
      ctx.translate(-(r.x + r.w / 2), -(r.y + r.h / 2))
    }
    ctx.fillStyle = t.color
    ctx.font = `${t.size}px ${fontCss(t.font)}`
    ctx.textBaseline = 'top'
    const lh = t.size * 1.35
    ctx.textAlign = t.align ?? 'left'
    const ax = t.align === 'center' ? t.x + t.w / 2 : t.align === 'right' ? t.x + t.w - 5 : t.x + 5
    wrapText(ctx, displayText(t), t.w - 8).forEach((line, i) => ctx.fillText(line, ax, t.y + 3 + (lh - t.size) / 2 + i * lh))
    ctx.restore()
  }
}

export function drawStickies(ctx: CanvasRenderingContext2D, notes: StickyNote[]) {
  for (const n of notes) {
    ctx.save()
    ctx.translate(n.x + n.w / 2, n.y + n.h / 2)
    ctx.rotate((n.rotation * Math.PI) / 180)
    ctx.translate(-n.w / 2, -n.h / 2)
    ctx.shadowColor = 'rgba(0,0,0,0.18)'
    ctx.shadowBlur = 8
    ctx.shadowOffsetY = 3
    ctx.fillStyle = n.color
    ctx.fillRect(0, 0, n.w, n.h)
    ctx.shadowColor = 'transparent'
    ctx.fillStyle = '#2a2a2a'
    ctx.font = `16px ${FONT_CSS.sans}`
    ctx.textBaseline = 'top'
    wrapText(ctx, n.text, n.w - 24).forEach((line, i) => ctx.fillText(line, 12, 14 + i * 21))
    ctx.restore()
  }
}

/** Draws everything on a page, including text, into a new canvas. */
export async function renderPage(page: Page, scale: number, opts: { background?: boolean } = {}) {
  const w = pageW(page)
  const h = pageH(page)
  const c = document.createElement('canvas')
  c.width = Math.max(1, Math.round(w * scale))
  c.height = Math.max(1, Math.round(h * scale))
  const ctx = c.getContext('2d')!
  ctx.setTransform(scale, 0, 0, scale, 0, 0)
  if (opts.background !== false) drawBackground(ctx, page, await loadBackground(page, scale))
  for (const im of page.images ?? []) {
    await loadImage(im.src).catch(() => null)
    drawImageItem(ctx, im)
  }
  const dark = page.paperColor === 'dark' && !page.pdf && !page.bgFileId
  for (const s of page.strokes) drawStroke(ctx, s, false, dark)
  drawTexts(ctx, page.texts ?? [])
  drawStickies(ctx, page.stickies ?? [])
  return c
}

// Small thumbnails for the page sidebar, cached per page version.
const thumbs = new WeakMap<Page, Promise<string>>()
export function pageThumbnail(page: Page, width = 140) {
  let p = thumbs.get(page)
  if (!p) {
    p = renderPage(page, (width * (window.devicePixelRatio || 1)) / pageW(page)).then((c) => c.toDataURL('image/jpeg', 0.8))
    thumbs.set(page, p)
  }
  return p
}
