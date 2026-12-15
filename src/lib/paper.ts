import { PAGE_H, PAGE_W, type PaperColor, type PaperTemplate } from './types'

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

const LINE_GAP = 32
const TOP = 96

/** Draws the paper background in page units; ctx must already be scaled. */
export function drawPaper(ctx: CanvasRenderingContext2D, template: PaperTemplate, color: PaperColor) {
  const c = PAPER_COLORS[color]
  ctx.fillStyle = c.bg
  ctx.fillRect(0, 0, PAGE_W, PAGE_H)
  ctx.strokeStyle = c.line
  ctx.fillStyle = c.line
  ctx.lineWidth = 1

  switch (template) {
    case 'lined': {
      ctx.beginPath()
      for (let y = TOP; y < PAGE_H - 24; y += LINE_GAP) {
        ctx.moveTo(0, y)
        ctx.lineTo(PAGE_W, y)
      }
      ctx.stroke()
      ctx.strokeStyle = color === 'dark' ? '#7a4b55' : '#efb1b8'
      ctx.beginPath()
      ctx.moveTo(80, 0)
      ctx.lineTo(80, PAGE_H)
      ctx.stroke()
      break
    }
    case 'grid': {
      const g = 24
      ctx.beginPath()
      for (let x = g; x < PAGE_W; x += g) {
        ctx.moveTo(x, 0)
        ctx.lineTo(x, PAGE_H)
      }
      for (let y = g; y < PAGE_H; y += g) {
        ctx.moveTo(0, y)
        ctx.lineTo(PAGE_W, y)
      }
      ctx.globalAlpha = 0.7
      ctx.stroke()
      ctx.globalAlpha = 1
      break
    }
    case 'dotted': {
      const g = 24
      for (let x = g; x < PAGE_W; x += g) {
        for (let y = g; y < PAGE_H; y += g) {
          ctx.beginPath()
          ctx.arc(x, y, 1.3, 0, Math.PI * 2)
          ctx.fill()
        }
      }
      break
    }
    case 'cornell': {
      ctx.beginPath()
      for (let y = TOP; y < PAGE_H - 200; y += LINE_GAP) {
        ctx.moveTo(200, y)
        ctx.lineTo(PAGE_W, y)
      }
      ctx.stroke()
      ctx.lineWidth = 2
      ctx.beginPath()
      ctx.moveTo(0, TOP - LINE_GAP)
      ctx.lineTo(PAGE_W, TOP - LINE_GAP)
      ctx.moveTo(200, TOP - LINE_GAP)
      ctx.lineTo(200, PAGE_H - 200)
      ctx.moveTo(0, PAGE_H - 200)
      ctx.lineTo(PAGE_W, PAGE_H - 200)
      ctx.stroke()
      break
    }
    case 'blank':
      break
  }
}
