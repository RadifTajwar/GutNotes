import { useState } from 'react'
import { t as tr } from '../lib/i18n'
import { newId } from '../lib/id'
import type { Layer, Notebook } from '../lib/types'

/** Layers for the whole notebook: pick the one you write on, show or hide each, rename, reorder, delete. */
export function LayersPanel(props: {
  nb: Notebook
  active: string
  onActive: (id: string) => void
  onSave: (nb: Notebook) => void
  onDeleteLayer: (id: string) => void
  onExport: () => void
  onClose: () => void
}) {
  const { nb } = props
  const [confirm, setConfirm] = useState<string | null>(null)
  const layers = nb.layers ?? []
  // Top layer first, like most drawing apps; the base layer is always at the bottom.
  const rows: (Layer & { base?: boolean })[] = [...[...layers].reverse(), { id: '', name: nb.baseLayerName ?? 'Layer 1', hidden: nb.baseHidden, base: true }]
  const update = (id: string, patch: Partial<Layer>) => {
    if (!id) return props.onSave({ ...nb, ...(patch.name !== undefined ? { baseLayerName: patch.name } : {}), ...(patch.hidden !== undefined ? { baseHidden: patch.hidden } : {}) })
    props.onSave({ ...nb, layers: layers.map((l) => (l.id === id ? { ...l, ...patch } : l)) })
  }
  const move = (id: string, by: number) => {
    const i = layers.findIndex((l) => l.id === id)
    const j = i + by
    if (i < 0 || j < 0 || j >= layers.length) return
    const next = [...layers]
    ;[next[i], next[j]] = [next[j], next[i]]
    props.onSave({ ...nb, layers: next })
  }
  const add = () => {
    const l = { id: newId(), name: `Layer ${layers.length + 2}` }
    props.onSave({ ...nb, layers: [...layers, l] })
    props.onActive(l.id)
  }
  return (
    <div className="audio-panel layers-panel" onPointerDown={(e) => e.stopPropagation()}>
      <div className="ep-head">
        <b>{tr('Layers')}</b>
        <span className="spacer" />
        <button className="icon-btn" aria-label={tr('Close layers')} onClick={props.onClose}>×</button>
      </div>
      <p className="muted">{tr('New ink, text and pictures go on the layer you pick. Hidden layers can\'t be edited and are left out of exports.')}</p>
      <div className="layer-list">
        {rows.map((l) => (
          <div key={l.id || 'base'} className={`layer-row ${props.active === l.id ? 'on' : ''}`}>
            <input type="radio" name="active-layer" aria-label={`Write on ${l.name}`} checked={props.active === l.id} onChange={() => props.onActive(l.id)} />
            <button className="layer-eye" aria-label={l.hidden ? `Show ${l.name}` : `Hide ${l.name}`} title={l.hidden ? 'Show' : 'Hide'} onClick={() => update(l.id, { hidden: !l.hidden })}>
              {l.hidden ? '◌' : '●'}
            </button>
            <input className="layer-name" aria-label={tr('Layer name')} defaultValue={l.name} onBlur={(e) => e.target.value.trim() && e.target.value !== l.name && update(l.id, { name: e.target.value.trim() })} />
            {!l.base && (
              <>
                <button className="icon-btn small" aria-label={`Move ${l.name} up`} onClick={() => move(l.id, 1)}>↑</button>
                <button className="icon-btn small" aria-label={`Move ${l.name} down`} onClick={() => move(l.id, -1)}>↓</button>
                <button className="ep-del" aria-label={`Delete ${l.name}`} onClick={() => setConfirm(l.id)}>×</button>
              </>
            )}
          </div>
        ))}
      </div>
      {confirm !== null && (
        <div className="layer-confirm">
          {tr('Delete this layer and everything on it? You can undo it.')}
          <div className="row">
            <button className="btn small" onClick={() => setConfirm(null)}>{tr('Cancel')}</button>
            <button className="btn small danger" onClick={() => (props.onDeleteLayer(confirm), setConfirm(null))}>{tr('Delete')}</button>
          </div>
        </div>
      )}
      <div className="row">
        <button className="btn" onClick={add}>{tr('Add layer')}</button>
        <button className="btn" onClick={props.onExport}>{tr('Export visible layers as PDF')}</button>
      </div>
    </div>
  )
}
