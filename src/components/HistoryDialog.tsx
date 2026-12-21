import { useEffect, useState } from 'react'
import { Modal } from './Modal'
import { t as tr } from '../lib/i18n'
import { contentSig, listVersions, type PageVersion } from '../lib/history'
import { pageToPng } from '../lib/export'
import type { Page } from '../lib/types'

function when(at: number) {
  const mins = Math.round((Date.now() - at) / 60_000)
  if (mins < 1) return tr('Just now')
  if (mins < 60) return `${mins} min ago`
  const d = new Date(at)
  const today = new Date().toDateString() === d.toDateString()
  const time = d.toLocaleTimeString(undefined, { hour: 'numeric', minute: '2-digit' })
  return today ? `${tr('Today')} ${time}` : `${d.toLocaleDateString(undefined, { month: 'short', day: 'numeric' })} ${time}`
}

const summary = (p: Page) => {
  const parts = [`${p.strokes.length} ${p.strokes.length === 1 ? 'stroke' : 'strokes'}`]
  if (p.texts?.length) parts.push(`${p.texts.length} text`)
  if (p.images?.length) parts.push(`${p.images.length} ${p.images.length === 1 ? 'picture' : 'pictures'}`)
  return parts.join(' · ')
}

/** Earlier versions of one page, with a preview and a button to bring one back. */
export function HistoryDialog(props: { page: Page; pageNumber: number; onRestore: (old: Page) => void; onClose: () => void }) {
  const [versions, setVersions] = useState<PageVersion[] | null>(null)
  const [pick, setPick] = useState<PageVersion | null>(null)
  const [preview, setPreview] = useState<string | null>(null)
  useEffect(() => {
    let alive = true
    listVersions(props.page.id)
      .then((v) => {
        // The newest version is often the page exactly as it is now; that's the "Current" row.
        const sig = contentSig(props.page)
        if (alive) setVersions(v.filter((x) => x.sig !== sig))
      })
      .catch(() => alive && setVersions([]))
    return () => void (alive = false)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [props.page.id])
  const shown = pick?.page ?? props.page
  useEffect(() => {
    let alive = true
    let url = ''
    pageToPng(shown, 0.6).then((b) => {
      url = URL.createObjectURL(b)
      if (alive) setPreview(url)
      else URL.revokeObjectURL(url)
    })
    return () => {
      alive = false
      if (url) URL.revokeObjectURL(url)
    }
  }, [shown])
  return (
    <Modal
      title={`Page ${props.pageNumber} history`}
      className="modal-wide history-dialog"
      onClose={props.onClose}
      footer={
        <>
          <button className="btn" onClick={props.onClose}>{tr('Close')}</button>
          <button className="btn primary" disabled={!pick} onClick={() => pick && props.onRestore(pick.page)}>
            {tr('Restore this version')}
          </button>
        </>
      }
    >
      <div className="history">
        <div className="history-list" role="listbox" aria-label={tr('Versions')}>
          <button role="option" aria-selected={!pick} className={!pick ? 'on' : ''} onClick={() => setPick(null)}>
            <strong>{tr('Current')}</strong>
            <span className="muted">{summary(props.page)}</span>
          </button>
          {versions?.map((v) => (
            <button key={v.key} role="option" aria-selected={pick?.key === v.key} className={pick?.key === v.key ? 'on' : ''} onClick={() => setPick(v)}>
              <strong>{when(v.at)}</strong>
              <span className="muted">{summary(v.page)}</span>
            </button>
          ))}
          {versions && !versions.length && <p className="muted history-empty">{tr('No earlier versions yet. GutNotes keeps a version every few minutes while you write, on this device.')}</p>}
        </div>
        <div className="history-preview">{preview ? <img src={preview} alt={tr('Preview of the selected version')} /> : <div className="muted">…</div>}</div>
      </div>
      <p className="muted history-note">{tr('Restoring can be undone. The page as it is now is kept in this list.')}</p>
    </Modal>
  )
}
