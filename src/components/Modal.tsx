import { createPortal } from 'react-dom'
import { useEffect, type ReactNode } from 'react'
import { t as tr } from '../lib/i18n'

export function Modal(props: { title: string; onClose: () => void; children: ReactNode; footer?: ReactNode }) {
  const { onClose } = props
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => e.key === 'Escape' && onClose()
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [onClose])
  // Rendered at the end of the page so toolbars and panels with their own stacking can't clip it.
  return createPortal(
    <div className="modal-backdrop" onPointerDown={(e) => e.target === e.currentTarget && onClose()}>
      <div className="modal" role="dialog" aria-modal="true" aria-label={tr(props.title)}>
        <h2>{tr(props.title)}</h2>
        <div className="modal-body">{props.children}</div>
        {props.footer && <div className="modal-footer">{props.footer}</div>}
      </div>
    </div>,
    document.body,
  )
}

export function Menu(props: { items: { label: string; danger?: boolean; onSelect: () => void }[]; onClose: () => void }) {
  useEffect(() => {
    const close = () => props.onClose()
    const t = setTimeout(() => window.addEventListener('pointerdown', close), 0)
    return () => {
      clearTimeout(t)
      window.removeEventListener('pointerdown', close)
    }
  })
  return (
    <div className="menu" role="menu" onPointerDown={(e) => e.stopPropagation()}>
      {props.items.map((it) => (
        <button
          key={it.label}
          role="menuitem"
          className={it.danger ? 'danger' : ''}
          onClick={() => {
            props.onClose()
            it.onSelect()
          }}
        >
          {tr(it.label)}
        </button>
      ))}
    </div>
  )
}
