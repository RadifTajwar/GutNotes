import { useEffect, useRef } from 'react'
import { displayText, textRect, type Box } from '../lib/geometry'
import { t as tr } from '../lib/i18n'
import type { TextBox } from '../lib/types'
import { FONT_CSS, fontCss } from '../lib/render'

export const FONTS: Record<string, { label: string; css: string }> = {
  sans: { label: 'Sans', css: FONT_CSS.sans },
  serif: { label: 'Serif', css: FONT_CSS.serif },
  mono: { label: 'Mono', css: FONT_CSS.mono },
  hand: { label: 'Hand', css: FONT_CSS.hand },
}

const URL_RE = /(https?:\/\/[^\s<>"']+|www\.[^\s<>"']+\.[^\s<>"']+)/g

/** Turns web addresses in text into links that open in a new tab. */
function linkify(text: string): React.ReactNode[] {
  return text.split(URL_RE).map((part, i) =>
    i % 2 === 1 ? (
      <a
        key={i}
        href={part.startsWith('http') ? part : `https://${part}`}
        target="_blank"
        rel="noopener noreferrer"
        className="text-link"
        onPointerDown={(e) => e.stopPropagation()}
      >
        {part}
      </a>
    ) : (
      part
    ),
  )
}

export function TextLayer(props: {
  texts: TextBox[]
  zoom: number
  interactive: boolean
  editingId: string | null
  hiddenIds?: Set<string>
  onStartEdit: (id: string) => void
  onChange: (id: string, text: string) => void
  onEndEdit: (id: string) => void
}) {
  return (
    <>
      {props.texts.map((t) => {
        const style: React.CSSProperties = {
          left: t.x * props.zoom,
          top: t.y * props.zoom,
          width: t.w * props.zoom,
          fontSize: t.size * props.zoom,
          color: t.color,
          fontFamily: fontCss(t.font),
          textAlign: t.align ?? 'left',
          pointerEvents: props.interactive ? 'auto' : 'none',
          visibility: props.hiddenIds?.has(t.id) ? 'hidden' : undefined,
          ...(t.rot
            ? {
                transform: `rotate(${t.rot}deg)`,
                transformOrigin: `${(t.w * props.zoom) / 2}px ${(textRect(t).h * props.zoom) / 2}px`,
              }
            : {}),
        }
        if (t.id === props.editingId)
          return (
            <AutoTextarea
              key={t.id}
              value={t.text}
              style={style}
              onChange={(v) => props.onChange(t.id, v)}
              onBlur={() => props.onEndEdit(t.id)}
            />
          )
        return (
          <div
            key={t.id}
            className="text-box"
            style={style}
            data-text-id={t.id}
            onPointerDown={(e) => {
              if (!props.interactive) return
              e.stopPropagation()
              e.preventDefault()
              props.onStartEdit(t.id)
            }}
          >
            {t.text ? linkify(displayText(t)) : '​'}
          </div>
        )
      })}
    </>
  )
}

function AutoTextarea(props: {
  value: string
  style: React.CSSProperties
  onChange: (v: string) => void
  onBlur: () => void
}) {
  const ref = useRef<HTMLTextAreaElement>(null)
  useEffect(() => {
    const el = ref.current
    if (!el) return
    el.focus({ preventScroll: true })
    el.setSelectionRange(el.value.length, el.value.length)
  }, [])
  useEffect(() => {
    const el = ref.current
    if (!el) return
    el.style.height = '0px'
    el.style.height = `${el.scrollHeight}px`
  })
  return (
    <textarea
      ref={ref}
      className="text-box editing"
      style={props.style}
      value={props.value}
      placeholder="Type here"
      onPointerDown={(e) => e.stopPropagation()}
      onChange={(e) => props.onChange(e.target.value)}
      onBlur={props.onBlur}
      onKeyDown={(e) => e.key === 'Escape' && (e.target as HTMLTextAreaElement).blur()}
    />
  )
}

export function SelectionFrame(props: {
  box: Box
  zoom: number
  colors: string[]
  onColor: (c: string) => void
  onAction: (a: 'copy' | 'cut' | 'duplicate' | 'delete' | 'front' | 'back') => void
  onLink: () => void
  /** Shown when the selection has handwriting that can become typed text. */
  onToText?: () => void
  onLock?: () => void
  onElement?: () => void
  onCard?: () => void
  onAi?: () => void
  /** Shown when the selection is a single picture. */
  onCrop?: () => void
  /** Shown when the selection is one equation or graph: open it for editing. */
  onEdit?: { label: string; run: () => void }
  /** Shown when the selection has handwriting: level it out. */
  onStraighten?: () => void
  /** Save the selected area as a picture. */
  onSnapshot?: () => void
}) {
  const { box, zoom } = props
  const pad = 6
  const style = {
    left: box.x * zoom - pad,
    top: box.y * zoom - pad,
    width: box.w * zoom + pad * 2,
    height: box.h * zoom + pad * 2,
  }
  return (
    <div className="selection" style={style} data-selection>
      {(['nw', 'ne', 'sw', 'se'] as const).map((h) => (
        <span key={h} className={`handle ${h}`} data-handle={h} />
      ))}
      <span className="handle rot" data-handle="rot" title={tr('Drag to rotate (hold Shift for 15° steps)')} aria-label={tr('Rotate')}>
        ↻
      </span>
      <div className="sel-bar" onPointerDown={(e) => e.stopPropagation()}>
        {props.colors.map((c) => (
          <button key={c} className="color" style={{ background: c }} aria-label={`Recolor ${c}`} onClick={() => props.onColor(c)} />
        ))}
        <span className="sel-sep" />
        {props.onEdit && <button className="sel-edit" onClick={props.onEdit.run}>{props.onEdit.label}</button>}
        <button onClick={() => props.onAction('copy')}>Copy</button>
        <button onClick={() => props.onAction('cut')}>Cut</button>
        <button onClick={() => props.onAction('duplicate')}>Duplicate</button>
        <button onClick={() => props.onAction('front')}>To front</button>
        <button onClick={() => props.onAction('back')}>To back</button>
        <button onClick={props.onLink}>Link</button>
        {props.onAi && <button className="ai-btn" onClick={props.onAi} title="Ask AI, convert math, rewrite">✦ AI</button>}
        {props.onToText && <button onClick={props.onToText}>To text</button>}
        {props.onCrop && <button onClick={props.onCrop}>{tr('Crop')}</button>}
        {props.onStraighten && <button onClick={props.onStraighten} title={tr('Level out slanted handwriting')}>{tr('Straighten')}</button>}
        {props.onSnapshot && <button onClick={props.onSnapshot} title={tr('Save this area as a picture')}>{tr('Screenshot')}</button>}
        {props.onElement && <button onClick={props.onElement} title="Save as a reusable element">Element</button>}
        {props.onCard && <button onClick={props.onCard} title="Make a flashcard from this">Flashcard</button>}
        {props.onLock && <button onClick={props.onLock} title="Lock so it can't be moved or erased">Lock</button>}
        <button className="danger" onClick={() => props.onAction('delete')}>
          Delete
        </button>
      </div>
    </div>
  )
}
