import { useEffect, useState } from 'react'
import { Modal } from '../components/Modal'
import { CATEGORIES, TEMPLATES, templatePage, type GalleryTemplate } from '../lib/gallery'
import { pageThumbnail } from '../lib/render'
import { t as tr } from '../lib/i18n'

/** Free templates: pick one to start a notebook, or to add a page. */
export function GalleryDialog(props: { mode: 'new' | 'insert'; onPick: (tpl: GalleryTemplate, count: number) => void; onClose: () => void }) {
  const [cat, setCat] = useState<(typeof CATEGORIES)[number]>('All')
  const [thumbs, setThumbs] = useState<Record<string, string>>({})
  const [count, setCount] = useState(1)
  useEffect(() => {
    let live = true
    void (async () => {
      for (const tpl of TEMPLATES) {
        const src = await pageThumbnail(templatePage(tpl, 'preview'), 180)
        if (!live) return
        setThumbs((m) => ({ ...m, [tpl.id]: src }))
      }
    })()
    return () => void (live = false)
  }, [])
  const shown = TEMPLATES.filter((x) => cat === 'All' || x.category === cat)
  return (
    <Modal title="Template gallery" onClose={props.onClose}>
      <div className="seg small gallery-cats">
        {CATEGORIES.map((c) => (
          <button key={c} className={cat === c ? 'on' : ''} onClick={() => setCat(c)}>
            {tr(c)}
          </button>
        ))}
      </div>
      {props.mode === 'new' && (
        <label className="row gallery-count">
          {tr('Pages')}
          <select className="mini-select" value={count} onChange={(e) => setCount(Number(e.target.value))}>
            {[1, 5, 7, 10, 31].map((n) => (
              <option key={n} value={n}>{n}</option>
            ))}
          </select>
        </label>
      )}
      <div className="gallery-grid">
        {shown.map((tpl) => (
          <button key={tpl.id} className="gallery-item" onClick={() => props.onPick(tpl, props.mode === 'new' ? count : 1)}>
            {thumbs[tpl.id] ? <img src={thumbs[tpl.id]} alt="" /> : <span className="gallery-ph" />}
            <span>{tr(tpl.name)}</span>
          </button>
        ))}
      </div>
    </Modal>
  )
}
