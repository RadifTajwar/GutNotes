import { useEffect, type ReactNode } from 'react'
import { t as tr } from '../lib/i18n'

export interface CreateItem {
  label: string
  hint?: string
  icon: ReactNode
  /** Tile accent colour (create tiles only). */
  tone?: string
  onSelect: () => void
}

/**
 * The library's "New" panel: big tiles for things you can make, then compact
 * rows for importing and for backups. A popover on tablets and desktops,
 * a bottom sheet on phones.
 */
export function CreateMenu(props: { create: CreateItem[]; imports: CreateItem[]; backups: CreateItem[]; onClose: () => void }) {
  const { onClose } = props
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => e.key === 'Escape' && onClose()
    const t = setTimeout(() => window.addEventListener('pointerdown', onClose), 0)
    window.addEventListener('keydown', onKey)
    return () => {
      clearTimeout(t)
      window.removeEventListener('pointerdown', onClose)
      window.removeEventListener('keydown', onKey)
    }
  }, [onClose])

  const pick = (it: CreateItem) => () => {
    onClose()
    it.onSelect()
  }

  return (
    <div className="menu create-menu" role="menu" aria-label={tr('Create')} onPointerDown={(e) => e.stopPropagation()}>
      <div className="cm-head">
        <span>{tr('Create')}</span>
      </div>
      <div className="cm-tiles">
        {props.create.map((it) => (
          <button key={it.label} role="menuitem" className="cm-tile" style={{ '--tone': it.tone } as React.CSSProperties} onClick={pick(it)}>
            <span className="cm-icon">{it.icon}</span>
            <span className="cm-text">
              <span className="cm-label">{tr(it.label)}</span>
              {it.hint && <span className="cm-hint">{tr(it.hint)}</span>}
            </span>
          </button>
        ))}
      </div>

      <div className="cm-section">{tr('Import')}</div>
      <div className="cm-chips">
        {props.imports.map((it) => (
          <button key={it.label} role="menuitem" className="cm-chip" onClick={pick(it)} title={it.hint ? tr(it.hint) : undefined}>
            {it.icon}
            <span>{tr(it.label)}</span>
          </button>
        ))}
      </div>

      <div className="cm-section">{tr('Backup')}</div>
      <div className="cm-rows">
        {props.backups.map((it) => (
          <button key={it.label} role="menuitem" className="cm-row" onClick={pick(it)}>
            {it.icon}
            <span className="cm-text">
              <span className="cm-label">{tr(it.label)}</span>
              {it.hint && <span className="cm-hint">{tr(it.hint)}</span>}
            </span>
          </button>
        ))}
      </div>
    </div>
  )
}
