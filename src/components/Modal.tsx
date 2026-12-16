import { createPortal } from 'react-dom'
import { Fragment, useEffect, type ReactNode } from 'react'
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

export interface MenuItem {
  label: string
  danger?: boolean
  onSelect: () => void
  /** Draws a divider above this item. */
  sep?: boolean
  icon?: ReactNode
  /** Shows the item as switched on. */
  on?: boolean
}

export function Menu(props: { items: MenuItem[]; onClose: () => void; className?: string }) {
  useEffect(() => {
    const close = () => props.onClose()
    const t = setTimeout(() => window.addEventListener('pointerdown', close), 0)
    return () => {
      clearTimeout(t)
      window.removeEventListener('pointerdown', close)
    }
  })
  return (
    <div className={`menu ${props.className ?? ''}`} role="menu" onPointerDown={(e) => e.stopPropagation()}>
      {props.items.map((it, i) => (
        <Fragment key={it.label}>
          {it.sep && i > 0 && <div className="menu-sep" role="separator" />}
          <button
            role="menuitem"
            className={`${it.danger ? 'danger' : ''} ${it.on ? 'on' : ''}`}
            onClick={() => {
              props.onClose()
              it.onSelect()
            }}
          >
            {it.icon}
            <span>{tr(it.label)}</span>
            {it.on && <span className="menu-check" aria-hidden>✓</span>}
          </button>
        </Fragment>
      ))}
    </div>
  )
}
