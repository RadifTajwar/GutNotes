import { useRef, useState } from 'react'
import { Modal } from './Modal'
import { t as tr } from '../lib/i18n'
import type { ImageItem } from '../lib/types'

type Crop = NonNullable<ImageItem['crop']>
const FULL: Crop = { x: 0, y: 0, w: 1, h: 1 }
const MIN = 0.05
const VIEW_W = 456
const VIEW_H = 340

/**
 * The image with its crop after a new crop is chosen. The visible part keeps
 * its size and place on the page; only the edges move.
 */
export function applyCrop(im: ImageItem, next: Crop): ImageItem {
  const old = im.crop ?? FULL
  const kx = im.w / old.w // page units per whole-image width
  const ky = im.h / old.h
  const w = next.w * kx
  const h = next.h * ky
  // Centre offset in the image's own (unrotated) frame, then turned with it.
  const ox = (next.x + next.w / 2 - (old.x + old.w / 2)) * kx
  const oy = (next.y + next.h / 2 - (old.y + old.h / 2)) * ky
  const a = ((im.rot ?? 0) * Math.PI) / 180
  const cx = im.x + im.w / 2 + ox * Math.cos(a) - oy * Math.sin(a)
  const cy = im.y + im.h / 2 + ox * Math.sin(a) + oy * Math.cos(a)
  const full = next.x <= 0.001 && next.y <= 0.001 && next.w >= 0.999 && next.h >= 0.999
  const { crop: _c, ...rest } = im
  return { ...rest, x: cx - w / 2, y: cy - h / 2, w, h, ...(full ? {} : { crop: next }) }
}

/** Drag the frame's corners or edges to crop; drag inside it to move it. */
export function CropDialog(props: { image: ImageItem; onApply: (crop: Crop) => void; onClose: () => void }) {
  const [crop, setCrop] = useState<Crop>(props.image.crop ?? FULL)
  const [ratio, setRatio] = useState(1)
  const drag = useRef<{ mode: string; x: number; y: number; start: Crop } | null>(null)
  const view = useRef<HTMLDivElement>(null)
  const vw = ratio >= VIEW_W / VIEW_H ? VIEW_W : VIEW_H * ratio
  const vh = ratio >= VIEW_W / VIEW_H ? VIEW_W / ratio : VIEW_H

  const down = (mode: string) => (e: React.PointerEvent) => {
    e.stopPropagation()
    ;(e.currentTarget as Element).setPointerCapture(e.pointerId)
    drag.current = { mode, x: e.clientX, y: e.clientY, start: crop }
  }
  const move = (e: React.PointerEvent) => {
    const d = drag.current
    if (!d) return
    const dx = (e.clientX - d.x) / vw
    const dy = (e.clientY - d.y) / vh
    let { x, y, w, h } = d.start
    if (d.mode === 'move') {
      x = Math.min(1 - w, Math.max(0, x + dx))
      y = Math.min(1 - h, Math.max(0, y + dy))
    } else {
      if (d.mode.includes('w')) {
        const nx = Math.min(x + w - MIN, Math.max(0, x + dx))
        w += x - nx
        x = nx
      }
      if (d.mode.includes('e')) w = Math.min(1 - x, Math.max(MIN, w + dx))
      if (d.mode.includes('n')) {
        const ny = Math.min(y + h - MIN, Math.max(0, y + dy))
        h += y - ny
        y = ny
      }
      if (d.mode.includes('s')) h = Math.min(1 - y, Math.max(MIN, h + dy))
    }
    setCrop({ x, y, w, h })
  }
  const up = () => (drag.current = null)

  return (
    <Modal
      title="Crop image"
      onClose={props.onClose}
      footer={
        <>
          <button className="btn" onClick={() => setCrop(FULL)}>
            {tr('Reset')}
          </button>
          <span className="spacer" />
          <button className="btn" onClick={props.onClose}>
            {tr('Cancel')}
          </button>
          <button className="btn primary" onClick={() => props.onApply(crop)}>
            {tr('Crop')}
          </button>
        </>
      }
    >
      <div className="crop-view" ref={view} style={{ width: vw, height: vh }} onPointerMove={move} onPointerUp={up} onPointerCancel={up}>
        <div className="crop-clip">
          <img
            src={props.image.src}
            alt=""
            draggable={false}
            onLoad={(e) => setRatio(e.currentTarget.naturalWidth / Math.max(1, e.currentTarget.naturalHeight))}
          />
          <div className="crop-shade" style={{ left: crop.x * vw, top: crop.y * vh, width: crop.w * vw, height: crop.h * vh }} />
        </div>
        <div
          className="crop-frame"
          data-testid="crop-frame"
          style={{ left: crop.x * vw, top: crop.y * vh, width: crop.w * vw, height: crop.h * vh }}
          onPointerDown={down('move')}
        >
          {['n', 's', 'e', 'w', 'nw', 'ne', 'sw', 'se'].map((h) => (
            <span key={h} className={`crop-handle ${h}`} data-crop={h} onPointerDown={down(h)} />
          ))}
        </div>
      </div>
    </Modal>
  )
}
