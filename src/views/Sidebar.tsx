import { useEffect, useRef, useState } from 'react'
import { t as tr } from '../lib/i18n'
import { pageThumbnail } from '../lib/render'
import { pageH, pageW, type OutlineEntry, type Page } from '../lib/types'
import { Menu } from '../components/Modal'
import { IconMore, IconPlus } from '../components/Icons'

export type PageAction =
  | 'insertBefore' | 'insertAfter' | 'duplicate' | 'moveUp' | 'moveDown' | 'copyTo' | 'moveTo' | 'outline' | 'exportImage' | 'delete'

function Thumb({ page, width }: { page: Page; width: number }) {
  const [src, setSrc] = useState<string | null>(null)
  const ref = useRef<HTMLDivElement>(null)
  const [seen, setSeen] = useState(false)
  useEffect(() => {
    const io = new IntersectionObserver(([e]) => e.isIntersecting && setSeen(true), { rootMargin: '300px' })
    if (ref.current) io.observe(ref.current)
    return () => io.disconnect()
  }, [])
  useEffect(() => {
    if (!seen) return
    let alive = true
    // Wait a moment so fast edits don't re-render thumbnails on every stroke.
    const t = setTimeout(() => pageThumbnail(page, width).then((s) => alive && setSrc(s)), 250)
    return () => {
      alive = false
      clearTimeout(t)
    }
  }, [page, width, seen])
  return (
    <div ref={ref} className="thumb" style={{ aspectRatio: `${pageW(page)} / ${pageH(page)}` }}>
      {src && <img src={src} alt="" draggable={false} />}
    </div>
  )
}

export function Sidebar(props: {
  pages: Page[]
  current: number
  outline: OutlineEntry[]
  onSelect: (i: number) => void
  onMove: (from: number, to: number) => void
  onAction: (i: number, a: PageAction) => void
  onAddPage: () => void
  onOutlineGo: (e: OutlineEntry) => void
  onOutlineRename: (e: OutlineEntry) => void
  onOutlineDelete: (e: OutlineEntry) => void
}) {
  const [tab, setTab] = useState<'pages' | 'outline'>('pages')
  const [menu, setMenu] = useState<number | string | null>(null)
  const [drag, setDrag] = useState<{ from: number; over: number } | null>(null)
  const listRef = useRef<HTMLDivElement>(null)

  useEffect(() => {
    if (tab !== 'pages') return
    listRef.current?.querySelector(`[data-index="${props.current}"]`)?.scrollIntoView({ block: 'nearest' })
  }, [props.current, tab])

  return (
    <aside className="sidebar" onPointerDown={(e) => e.stopPropagation()}>
      <div className="seg small side-tabs">
        <button className={tab === 'pages' ? 'on' : ''} onClick={() => setTab('pages')}>
          {tr('Pages')}
        </button>
        <button className={tab === 'outline' ? 'on' : ''} onClick={() => setTab('outline')}>
          {tr('Outline')}
        </button>
      </div>
      {tab === 'pages' ? (
        <div className="thumbs" ref={listRef}>
          {props.pages.map((p, i) => (
            <div
              key={p.id}
              data-index={i}
              className={`thumb-item ${i === props.current ? 'on' : ''} ${drag?.over === i && drag.from !== i ? 'drop' : ''}`}
              draggable
              onDragStart={(e) => {
                e.dataTransfer.effectAllowed = 'move'
                setDrag({ from: i, over: i })
              }}
              onDragOver={(e) => {
                e.preventDefault()
                if (drag && drag.over !== i) setDrag({ ...drag, over: i })
              }}
              onDrop={(e) => {
                e.preventDefault()
                if (drag && drag.from !== i) props.onMove(drag.from, i)
                setDrag(null)
              }}
              onDragEnd={() => setDrag(null)}
              onClick={() => props.onSelect(i)}
            >
              <Thumb page={p} width={120} />
              <div className="thumb-meta">
                <span>{i + 1}</span>
                <div className="card-menu">
                  <button
                    className="icon-btn"
                    aria-label={`Page ${i + 1} options`}
                    onClick={(e) => {
                      e.stopPropagation()
                      setMenu(menu === i ? null : i)
                    }}
                  >
                    <IconMore width={18} height={18} />
                  </button>
                  {menu === i && (
                    <Menu
                      onClose={() => setMenu(null)}
                      items={[
                        { label: 'Insert page before', onSelect: () => props.onAction(i, 'insertBefore') },
                        { label: 'Insert page after', onSelect: () => props.onAction(i, 'insertAfter') },
                        { label: 'Duplicate', onSelect: () => props.onAction(i, 'duplicate') },
                        ...(i > 0 ? [{ label: 'Move up', onSelect: () => props.onAction(i, 'moveUp') }] : []),
                        ...(i < props.pages.length - 1 ? [{ label: 'Move down', onSelect: () => props.onAction(i, 'moveDown') }] : []),
                        { label: 'Add to outline', onSelect: () => props.onAction(i, 'outline') },
                        { label: 'Copy to notebook…', onSelect: () => props.onAction(i, 'copyTo') },
                        { label: 'Move to notebook…', onSelect: () => props.onAction(i, 'moveTo') },
                        { label: 'Save as image', onSelect: () => props.onAction(i, 'exportImage') },
                        ...(props.pages.length > 1 ? [{ label: 'Delete page', danger: true, onSelect: () => props.onAction(i, 'delete') }] : []),
                      ]}
                    />
                  )}
                </div>
              </div>
            </div>
          ))}
          <button className="add-page" onClick={props.onAddPage}>
            <IconPlus /> {tr('Add page')}</button>
        </div>
      ) : (
        <div className="outline">
          {props.outline.length === 0 && <p className="muted">{tr('No outline entries yet. Use “Add to outline” on a page to add one.')}</p>}
          {props.outline.map((o) => {
            const idx = props.pages.findIndex((p) => p.id === o.pageId)
            return (
              <div key={o.id} className="outline-row" onClick={() => props.onOutlineGo(o)}>
                <span className="outline-title">{o.title}</span>
                <span className="muted">{idx >= 0 ? idx + 1 : '–'}</span>
                <div className="card-menu">
                  <button
                    className="icon-btn"
                    aria-label={tr('Outline entry options')}
                    onClick={(e) => {
                      e.stopPropagation()
                      setMenu(menu === o.id ? null : o.id)
                    }}
                  >
                    <IconMore width={18} height={18} />
                  </button>
                  {menu === o.id && (
                    <Menu
                      onClose={() => setMenu(null)}
                      items={[
                        { label: 'Rename', onSelect: () => props.onOutlineRename(o) },
                        { label: 'Remove', danger: true, onSelect: () => props.onOutlineDelete(o) },
                      ]}
                    />
                  )}
                </div>
              </div>
            )
          })}
        </div>
      )}
    </aside>
  )
}
