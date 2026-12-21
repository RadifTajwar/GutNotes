import { useEffect, useRef, useState } from 'react'
import { Modal } from './Modal'
import { t as tr } from '../lib/i18n'
import { drawStroke } from '../lib/ink'
import { loadSignatures, normalizeSignature, saveSignatures, signatureStrokes, type Signature } from '../lib/signature'
import type { Point, Stroke } from '../lib/types'

const PAD_W = 520
const PAD_H = 180
const INK = '#1d2a6b'

function Preview({ sig }: { sig: Signature }) {
  const ref = useRef<HTMLCanvasElement>(null)
  useEffect(() => {
    const c = ref.current
    if (!c) return
    const dpr = window.devicePixelRatio || 1
    const s = Math.min(160 / sig.w, 56 / Math.max(sig.h, 1))
    c.width = 170 * dpr
    c.height = 64 * dpr
    const ctx = c.getContext('2d')!
    ctx.setTransform(dpr * s, 0, 0, dpr * s, (5 * dpr), (4 * dpr))
    for (const st of signatureStrokes(sig, INK, () => '')) drawStroke(ctx, st)
  }, [sig])
  return <canvas ref={ref} style={{ width: 170, height: 64 }} />
}

/** Draw a signature once, keep it, and put it on any page (a PDF to sign, a form). */
export function SignatureDialog(props: { onInsert: (strokes: Stroke[]) => void; onClose: () => void }) {
  const [list, setList] = useState(loadSignatures)
  const [drawing, setDrawing] = useState(() => loadSignatures().length === 0)
  const lines = useRef<Point[][]>([])
  const [hasInk, setHasInk] = useState(false)
  const pad = useRef<HTMLCanvasElement>(null)
  const down = useRef(false)

  const paint = () => {
    const c = pad.current
    if (!c) return
    const dpr = window.devicePixelRatio || 1
    const k = c.width / PAD_W
    const ctx = c.getContext('2d')!
    ctx.setTransform(1, 0, 0, 1, 0, 0)
    ctx.clearRect(0, 0, c.width, c.height)
    ctx.setTransform(k, 0, 0, k, 0, 0)
    ctx.strokeStyle = '#c9c4b8'
    ctx.lineWidth = 1 / dpr
    ctx.beginPath()
    ctx.moveTo(24, PAD_H - 40)
    ctx.lineTo(PAD_W - 24, PAD_H - 40)
    ctx.stroke()
    for (const points of lines.current) if (points.length) drawStroke(ctx, { id: '', tool: 'pen', pen: 'ball', color: INK, size: 2.6, pressure: true, points })
  }
  useEffect(() => {
    const c = pad.current
    if (!c || !drawing) return
    const dpr = window.devicePixelRatio || 1
    c.width = c.clientWidth * dpr
    c.height = (c.clientWidth * PAD_H / PAD_W) * dpr
    paint()
  }, [drawing])

  const at = (e: React.PointerEvent<HTMLCanvasElement>): Point => {
    const r = e.currentTarget.getBoundingClientRect()
    const k = PAD_W / r.width
    const p = e.pointerType === 'pen' && e.pressure > 0 ? e.pressure : 0.5
    return [(e.clientX - r.left) * k, (e.clientY - r.top) * k, p]
  }
  const keep = () => {
    const sig = normalizeSignature(lines.current, crypto.randomUUID())
    if (!sig) return
    const next = [sig, ...list]
    saveSignatures(next)
    setList(next)
    lines.current = []
    setDrawing(false)
    props.onInsert(signatureStrokes(sig, INK, () => crypto.randomUUID()))
  }

  return (
    <Modal
      title="Signature"
      className="signature-dialog"
      onClose={props.onClose}
      footer={
        drawing ? (
          <>
            <button className="btn" onClick={() => ((lines.current = []), paint(), setHasInk(false))}>{tr('Clear')}</button>
            {list.length > 0 && <button className="btn" onClick={() => setDrawing(false)}>{tr('Cancel')}</button>}
            <button className="btn primary" disabled={!hasInk} onClick={keep}>{tr('Save and place')}</button>
          </>
        ) : (
          <>
            <button className="btn" onClick={props.onClose}>{tr('Close')}</button>
            <button className="btn" onClick={() => setDrawing(true)}>{tr('New signature')}</button>
          </>
        )
      }
    >
      {drawing ? (
        <>
          <canvas
            ref={pad}
            className="sign-pad"
            aria-label={tr('Sign here')}
            onPointerDown={(e) => {
              e.currentTarget.setPointerCapture(e.pointerId)
              down.current = true
              lines.current.push([at(e)])
              paint()
            }}
            onPointerMove={(e) => {
              if (!down.current) return
              for (const ev of e.nativeEvent.getCoalescedEvents?.() ?? [e.nativeEvent]) lines.current[lines.current.length - 1].push(at({ ...e, clientX: ev.clientX, clientY: ev.clientY, pressure: ev.pressure } as React.PointerEvent<HTMLCanvasElement>))
              paint()
            }}
            onPointerUp={() => {
              down.current = false
              setHasInk(true)
            }}
          />
          <p className="muted sign-note">{tr('Sign above the line with your finger, stylus or mouse. It is saved to your account so you can reuse it on any device.')}</p>
        </>
      ) : (
        <div className="sign-list">
          {list.map((s) => (
            <div key={s.id} className="sign-item">
              <button className="sign-pick" aria-label={tr('Place this signature')} onClick={() => props.onInsert(signatureStrokes(s, INK, () => crypto.randomUUID()))}>
                <Preview sig={s} />
              </button>
              <button
                className="icon-btn"
                aria-label={tr('Delete signature')}
                onClick={() => {
                  const next = list.filter((x) => x.id !== s.id)
                  saveSignatures(next)
                  setList(next)
                  if (!next.length) setDrawing(true)
                }}
              >
                ✕
              </button>
            </div>
          ))}
          <p className="muted sign-note">{tr('Tap a signature to place it on the page, then drag it where it goes.')}</p>
        </div>
      )}
    </Modal>
  )
}
