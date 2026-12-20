import { useEffect, useMemo, useRef, useState } from 'react'
import { Modal } from './Modal'
import { t as tr } from '../lib/i18n'
import { classifyAll, DEFAULT_VIEW, GRAPH_COLORS, GRAPH_EXAMPLES, graphSvg, zoomView, type GraphExpr, type GraphSpec } from '../lib/graph'

export const GRAPH_W = 480
export const GRAPH_H = 360

const HINTS = [
  'y = x^2 - 3',
  'x^2/9 - y^2/4 = 1',
  'r = 2sin(4θ)',
  '(cos t, sin 2t)',
  'a = 2  (use a in other lines)',
]

/**
 * Type one equation per line and see them plotted. Drag the graph to move around,
 * pinch or scroll (or use + and −) to zoom. The page shows the view you leave it at.
 */
export function GraphDialog(props: {
  initial?: GraphSpec
  /** Size of the graph on the page, so the preview has the same shape. */
  w?: number
  h?: number
  dark: boolean
  onInsert: (spec: GraphSpec) => void
  onClose: () => void
}) {
  const w = props.w ?? GRAPH_W
  const h = props.h ?? GRAPH_H
  const editing = !!props.initial
  const [exprs, setExprs] = useState<GraphExpr[]>(props.initial?.exprs ?? [{ src: '', color: GRAPH_COLORS[0] }])
  const [view, setView] = useState(props.initial?.view ?? DEFAULT_VIEW)
  const [grid, setGrid] = useState(props.initial?.grid !== false)
  const theme: GraphSpec['theme'] = props.dark ? 'dark' : 'light'
  const spec = useMemo<GraphSpec>(() => ({ exprs, view, theme, ...(grid ? {} : { grid: false }) }), [exprs, view, theme, grid])
  const checks = useMemo(() => classifyAll(exprs), [exprs])
  // graphSvg escapes every typed string, so the markup is safe to show.
  const svg = useMemo(() => graphSvg(spec, w, h), [spec, w, h])
  const area = useRef<HTMLDivElement>(null)
  const pointers = useRef(new Map<number, { x: number; y: number }>())
  const gesture = useRef<{ view: GraphSpec['view']; dist: number; mid: { x: number; y: number } } | null>(null)

  const setLine = (i: number, patch: Partial<GraphExpr>) => setExprs((xs) => xs.map((x, k) => (k === i ? { ...x, ...patch } : x)))
  const addLine = (src = '') =>
    setExprs((xs) => [...xs, { src, color: GRAPH_COLORS[xs.length % GRAPH_COLORS.length] }])
  const removeLine = (i: number) => setExprs((xs) => (xs.length > 1 ? xs.filter((_, k) => k !== i) : [{ src: '', color: GRAPH_COLORS[0] }]))
  const pickExample = (lines: string[]) => {
    setExprs(lines.map((src, i) => ({ src, color: GRAPH_COLORS[i % GRAPH_COLORS.length] })))
    setView(DEFAULT_VIEW)
  }

  // ---- pan and zoom ----
  const rect = () => area.current!.getBoundingClientRect()
  const startGesture = () => {
    const ps = [...pointers.current.values()]
    if (!ps.length) return (gesture.current = null)
    const mid = { x: ps.reduce((s, p) => s + p.x, 0) / ps.length, y: ps.reduce((s, p) => s + p.y, 0) / ps.length }
    const dist = ps.length > 1 ? Math.hypot(ps[0].x - ps[1].x, ps[0].y - ps[1].y) : 0
    gesture.current = { view, dist, mid }
  }
  const onDown = (e: React.PointerEvent) => {
    ;(e.currentTarget as Element).setPointerCapture(e.pointerId)
    pointers.current.set(e.pointerId, { x: e.clientX, y: e.clientY })
    startGesture()
  }
  const onMove = (e: React.PointerEvent) => {
    if (!pointers.current.has(e.pointerId)) return
    pointers.current.set(e.pointerId, { x: e.clientX, y: e.clientY })
    const g = gesture.current
    if (!g) return
    const r = rect()
    const ps = [...pointers.current.values()]
    const mid = { x: ps.reduce((s, p) => s + p.x, 0) / ps.length, y: ps.reduce((s, p) => s + p.y, 0) / ps.length }
    const unit = g.view.span / r.width // maths units per screen pixel
    let next = { ...g.view, cx: g.view.cx - (mid.x - g.mid.x) * unit, cy: g.view.cy + (mid.y - g.mid.y) * unit }
    if (ps.length > 1 && g.dist > 0) {
      const dist = Math.hypot(ps[0].x - ps[1].x, ps[0].y - ps[1].y)
      next = zoomView(next, g.dist / Math.max(1, dist), (mid.x - r.left) / r.width, (mid.y - r.top) / r.height, h / w)
    }
    setView(next)
  }
  const onUp = (e: React.PointerEvent) => {
    pointers.current.delete(e.pointerId)
    startGesture()
  }
  // A native listener, so scrolling over the graph zooms it instead of scrolling the dialog.
  useEffect(() => {
    const el = area.current
    if (!el) return
    const onWheel = (e: WheelEvent) => {
      e.preventDefault()
      const r = el.getBoundingClientRect()
      setView((v) => zoomView(v, Math.exp(e.deltaY * 0.0015), (e.clientX - r.left) / r.width, (e.clientY - r.top) / r.height, h / w))
    }
    el.addEventListener('wheel', onWheel, { passive: false })
    return () => el.removeEventListener('wheel', onWheel)
  }, [w, h])
  const zoom = (k: number) => setView((v) => zoomView(v, k, 0.5, 0.5, h / w))

  const hasCurve = checks.some((c) => c.curve && c.curve.kind !== 'empty' && c.curve.kind !== 'const')

  return (
    <Modal
      title={editing ? 'Edit graph' : 'Insert graph'}
      className="modal-wide graph-dialog"
      onClose={props.onClose}
      footer={
        <>
          <button className="btn" onClick={props.onClose}>
            {tr('Cancel')}
          </button>
          <button className="btn primary" disabled={!hasCurve} onClick={() => props.onInsert({ ...spec, exprs: exprs.filter((x) => x.src.trim()) })}>
            {editing ? tr('Save') : tr('Insert')}
          </button>
        </>
      }
    >
      <div className="graph-layout">
        <div className="graph-stage">
          <div
            ref={area}
            className={`graph-preview ${props.dark ? 'dark' : ''}`}
            data-testid="graph-preview"
            style={{ aspectRatio: `${w} / ${h}` }}
            onPointerDown={onDown}
            onPointerMove={onMove}
            onPointerUp={onUp}
            onPointerCancel={onUp}
            dangerouslySetInnerHTML={{ __html: svg }}
          />
          <div className="graph-tools">
            <button className="icon-btn" aria-label={tr('Zoom in')} title={tr('Zoom in')} onClick={() => zoom(1 / 1.5)}>
              +
            </button>
            <button className="icon-btn" aria-label={tr('Zoom out')} title={tr('Zoom out')} onClick={() => zoom(1.5)}>
              −
            </button>
            <button className="btn" onClick={() => setView(DEFAULT_VIEW)}>
              {tr('Reset view')}
            </button>
            <label className="graph-check">
              <input type="checkbox" checked={grid} onChange={(e) => setGrid(e.target.checked)} /> {tr('Grid')}
            </label>
          </div>
        </div>
        <div className="graph-side">
          <div className="graph-lines">
            {exprs.map((x, i) => (
              <div key={i} className="graph-line">
                <div className="graph-line-row">
                  <button
                    className="graph-dot"
                    style={{ background: x.color }}
                    aria-label={tr('Change colour')}
                    title={tr('Change colour')}
                    onClick={() => setLine(i, { color: GRAPH_COLORS[(GRAPH_COLORS.indexOf(x.color) + 1) % GRAPH_COLORS.length] })}
                  />
                  <input
                    className="text-input graph-input"
                    value={x.src}
                    aria-label={tr('Equation {n}', { n: i + 1 })}
                    placeholder={HINTS[i % HINTS.length]}
                    spellCheck={false}
                    autoCapitalize="off"
                    autoCorrect="off"
                    autoFocus={i === exprs.length - 1 && !editing}
                    onChange={(e) => setLine(i, { src: e.target.value })}
                    onKeyDown={(e) => e.key === 'Enter' && (e.preventDefault(), addLine())}
                  />
                  <button className="icon-btn" aria-label={tr('Remove')} title={tr('Remove')} onClick={() => removeLine(i)}>
                    ×
                  </button>
                </div>
                {checks[i]?.error && x.src.trim() && <p className="error-text graph-error">{checks[i].error}</p>}
              </div>
            ))}
          </div>
          <button className="btn" onClick={() => addLine()}>
            {tr('Add equation')}
          </button>
          <p className="muted graph-help">
            {tr('One equation per line: y = …, x = …, any curve with x and y such as x²/9 − y²/4 = 1, polar r = f(θ), or parametric (f(t), g(t)). Letters like a = 3 can be used in other lines.')}
          </p>
          <div className="math-examples">
            {GRAPH_EXAMPLES.map((ex) => (
              <button key={ex.label} className="chip" onClick={() => pickExample(ex.lines)}>
                {tr(ex.label)}
              </button>
            ))}
          </div>
        </div>
      </div>
    </Modal>
  )
}
