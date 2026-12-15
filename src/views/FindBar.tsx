import { useEffect, useRef } from 'react'
import { t as tr } from '../lib/i18n'
import type { Hit } from '../lib/search'

const SOURCE_LABEL: Record<Hit['source'], string> = {
  text: 'Typed text',
  pdf: 'PDF text',
  ink: 'Handwriting or image',
  title: 'Title',
}

/** The find-in-notebook bar shown under the editor header. */
export function FindBar(props: {
  query: string
  hits: (Hit & { pageIndex: number })[]
  index: number
  searching: boolean
  indexing: number
  onQuery: (q: string) => void
  onStep: (dir: 1 | -1) => void
  onClose: () => void
}) {
  const input = useRef<HTMLInputElement>(null)
  useEffect(() => {
    input.current?.focus()
    input.current?.select()
  }, [])
  const { hits, index } = props
  const hit = hits[index]
  return (
    <div className="find-bar" role="search">
      <input
        ref={input}
        className="text-input"
        placeholder={tr('Find in notebook')}
        aria-label={tr('Find in notebook')}
        value={props.query}
        onChange={(e) => props.onQuery(e.target.value)}
        onKeyDown={(e) => {
          if (e.key === 'Enter') props.onStep(e.shiftKey ? -1 : 1)
          else if (e.key === 'Escape') props.onClose()
        }}
      />
      <span className="find-count">
        {props.query.trim() ? (hits.length ? `${index + 1} of ${hits.length}` : props.searching ? 'Searching…' : 'No matches') : ''}
      </span>
      {hit && (
        <span className="find-where" title={hit.snippet}>
          Page {hit.pageIndex + 1} · {SOURCE_LABEL[hit.source]}
        </span>
      )}
      <button className="btn" aria-label={tr('Previous match')} disabled={!hits.length} onClick={() => props.onStep(-1)}>
        ↑
      </button>
      <button className="btn" aria-label={tr('Next match')} disabled={!hits.length} onClick={() => props.onStep(1)}>
        ↓
      </button>
      {props.indexing > 0 && <span className="find-note">Reading handwriting on {props.indexing} page{props.indexing > 1 ? 's' : ''}…</span>}
      <button className="btn" onClick={props.onClose}>
        {tr('Done')}
      </button>
    </div>
  )
}
