import { useEffect, useRef } from 'react'
import { drawPaper } from '../lib/paper'
import { PAGE_H, PAGE_W, type PaperColor, type PaperTemplate } from '../lib/types'

export function PaperPreview(props: { template: PaperTemplate; color: PaperColor; width?: number }) {
  const ref = useRef<HTMLCanvasElement>(null)
  const w = props.width ?? 72
  const h = Math.round((w * PAGE_H) / PAGE_W)
  useEffect(() => {
    const c = ref.current
    if (!c) return
    const dpr = window.devicePixelRatio || 1
    c.width = w * dpr
    c.height = h * dpr
    const ctx = c.getContext('2d')!
    const s = (w * dpr) / PAGE_W
    ctx.setTransform(s, 0, 0, s, 0, 0)
    drawPaper(ctx, props.template, props.color)
  }, [props.template, props.color, w, h])
  return <canvas ref={ref} style={{ width: w, height: h }} className="paper-preview" />
}
