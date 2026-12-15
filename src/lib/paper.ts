import { PAGE_H, PAGE_W, type PaperColor, type PaperOptions, type PaperTemplate } from './types'

export const PAPER_COLORS: Record<PaperColor, { bg: string; line: string; label: string }> = {
  white: { bg: '#ffffff', line: '#c9d3df', label: 'White' },
  cream: { bg: '#fbf6e9', line: '#dccfb0', label: 'Cream' },
  dark: { bg: '#23262d', line: '#3d434e', label: 'Dark' },
}

export const TEMPLATES: { id: PaperTemplate; label: string }[] = [
  { id: 'blank', label: 'Blank' },
  { id: 'lined', label: 'Lined' },
  { id: 'grid', label: 'Grid' },
  { id: 'dotted', label: 'Dotted' },
  { id: 'cornell', label: 'Cornell' },
]

const TOP = 96

/** Draws the paper background in page units; ctx must already be scaled. */
export function drawPaper(
  ctx: CanvasRenderingContext2D,
  template: PaperTemplate,
  color: PaperColor,
  W: number = PAGE_W,
  H: number = PAGE_H,
  opts: PaperOptions = {},
) {
  const c = { ...PAPER_COLORS[color], ...(opts.lineColor ? { line: opts.lineColor } : {}) }
  const LINE_GAP = opts.spacing ?? 32
  ctx.fillStyle = c.bg
  ctx.fillRect(0, 0, W, H)
  ctx.strokeStyle = c.line
  ctx.fillStyle = c.line
  ctx.lineWidth = 1

  switch (template) {
    case 'lined': {
      ctx.beginPath()
      for (let y = TOP; y < H - 24; y += LINE_GAP) {
        ctx.moveTo(0, y)
        ctx.lineTo(W, y)
      }
      ctx.stroke()
      ctx.strokeStyle = color === 'dark' ? '#7a4b55' : '#efb1b8'
      ctx.beginPath()
      ctx.moveTo(80, 0)
      ctx.lineTo(80, H)
      ctx.stroke()
      break
    }
    case 'grid': {
      const g = opts.spacing ?? 24
      ctx.beginPath()
      for (let x = g; x < W; x += g) {
        ctx.moveTo(x, 0)
        ctx.lineTo(x, H)
      }
      for (let y = g; y < H; y += g) {
        ctx.moveTo(0, y)
        ctx.lineTo(W, y)
      }
      ctx.globalAlpha = 0.7
      ctx.stroke()
      ctx.globalAlpha = 1
      break
    }
    case 'dotted': {
      const g = opts.spacing ?? 24
      for (let x = g; x < W; x += g) {
        for (let y = g; y < H; y += g) {
          ctx.beginPath()
          ctx.arc(x, y, 1.3, 0, Math.PI * 2)
          ctx.fill()
        }
      }
      break
    }
    case 'cornell': {
      ctx.beginPath()
      for (let y = TOP; y < H - 200; y += LINE_GAP) {
        ctx.moveTo(200, y)
        ctx.lineTo(W, y)
      }
      ctx.stroke()
      ctx.lineWidth = 2
      ctx.beginPath()
      ctx.moveTo(0, TOP - LINE_GAP)
      ctx.lineTo(W, TOP - LINE_GAP)
      ctx.moveTo(200, TOP - LINE_GAP)
      ctx.lineTo(200, H - 200)
      ctx.moveTo(0, H - 200)
      ctx.lineTo(W, H - 200)
      ctx.stroke()
      break
    }
    case 'blank':
      break
  }
}
