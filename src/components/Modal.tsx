import { createPortal } from 'react-dom'
import { Fragment, useEffect, type ReactNode } from 'react'
import { t as tr } from '../lib/i18n'

export function Modal(props: { title: string; onClose: () => void; children: ReactNode; footer?: ReactNode; className?: string }) {
  const { onClose } = props
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => e.key === 'Escape' && onClose()
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [onClose])
  // Rendered at the end of the page so toolbars and panels with their own stacking can't clip it.
  return createPortal(
    <div className="modal-backdrop" onPointerDown={(e) => e.target === e.currentTarget && onClose()}>
      <div className={`modal ${props.className ?? ''}`} role="dialog" aria-modal="true" aria-label={tr(props.title)}>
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

/**
 * A dropdown menu. Pass `anchor` (the button that opened it) when the menu sits inside
 * something that clips or scrolls, such as the toolbar: it is then drawn at the end
 * of the page, lined up under (or above) that button.
 */
export function Menu(props: { items: MenuItem[]; onClose: () => void; className?: string; anchor?: HTMLElement | null }) {
  useEffect(() => {
    const close = () => props.onClose()
    const t = setTimeout(() => window.addEventListener('pointerdown', close), 0)
    return () => {
      clearTimeout(t)
      window.removeEventListener('pointerdown', close)
    }
  })
  const menu = (
    <div
      className={`menu ${props.className ?? ''} ${props.anchor ? 'anchored' : ''}`}
      role="menu"
      style={props.anchor ? anchorStyle(props.anchor) : undefined}
      onPointerDown={(e) => e.stopPropagation()}
    >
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
  return props.anchor ? createPortal(menu, document.body) : menu
}

function anchorStyle(el: HTMLElement) {
  const r = el.getBoundingClientRect()
  const style: Record<string, string> = {}
  // Open upwards when the button is in the lower half of the screen (toolbar at the bottom).
  if (r.top > window.innerHeight / 2) style['--a-bottom'] = `${window.innerHeight - r.top + 8}px`
  else style['--a-top'] = `${r.bottom + 8}px`
  // Line up with the button's right edge, or its left edge when it's near the left of the screen.
  if (r.right < 280) style['--a-left'] = `${Math.max(8, r.left)}px`
  else style['--a-right'] = `${Math.max(8, window.innerWidth - r.right)}px`
  return style as React.CSSProperties
}
