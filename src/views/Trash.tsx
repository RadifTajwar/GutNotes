import { useCallback, useEffect, useState } from 'react'
import { t as tr } from '../lib/i18n'
import * as store from '../lib/db'
import type { Notebook } from '../lib/types'
import { Modal } from '../components/Modal'
import { pruneFiles } from '../lib/importers'
import { AppNav, openSection } from '../components/AppNav'
import { useAuth } from '../lib/auth'

const KEEP_DAYS = 30
const DAY = 86_400_000

/** Notebooks in the trash for longer than 30 days are deleted for good. */
export async function purgeOldTrash() {
  const old = (await store.listNotebooks()).filter((n) => n.trashedAt && Date.now() - n.trashedAt > KEEP_DAYS * DAY)
  for (const n of old) await store.deleteNotebook(n.id)
  if (old.length) await pruneFiles()
}

export function Trash() {
  const auth = useAuth()
  const [items, setItems] = useState<Notebook[]>([])
  const [confirm, setConfirm] = useState<Notebook | 'all' | null>(null)
  const load = useCallback(async () => {
    const all = await store.listNotebooks()
    const folders = new Set((await store.listFolders()).map((f) => f.id))
    setItems(
      all
        .filter((n) => n.trashedAt)
        .map((n) => (n.folderId && !folders.has(n.folderId) ? { ...n, folderId: null } : n))
        .sort((a, b) => b.trashedAt! - a.trashedAt!),
    )
  }, [])
  useEffect(() => {
    void purgeOldTrash().then(load)
    return store.onDbChange(load)
  }, [load])

  const restore = (n: Notebook) => store.updateNotebook({ ...n, trashedAt: undefined }, false)
  const destroy = async (list: Notebook[]) => {
    for (const n of list) await store.deleteNotebook(n.id)
    await pruneFiles()
  }

  return (
    <div className="app-shell">
    <AppNav active="trash" signedIn={auth.status === 'signedIn'} onSelect={openSection} />
    <div className="library app-main">
      <header className="lib-header">
        <h1 className="lib-title trash-title">{tr('Trash')}</h1>
        <div className="spacer" />
        {items.length > 0 && (
          <button className="btn danger" onClick={() => setConfirm('all')}>
            {tr('Empty trash')}
          </button>
        )}
      </header>
      {items.length > 0 && <p className="lib-note">{tr('Deleted notebooks stay here for {n} days, then they’re removed for good.', { n: KEEP_DAYS })}</p>}
      {items.length === 0 ? (
        <div className="empty">
          <p>The trash is empty. Deleted notebooks stay here for {KEEP_DAYS} days.</p>
        </div>
      ) : (
        <div className="trash-list">
          {items.map((n) => {
            const left = Math.max(0, Math.ceil(KEEP_DAYS - (Date.now() - n.trashedAt!) / DAY))
            return (
              <div key={n.id} className="trash-row">
                <span className="trash-cover" style={{ background: n.cover }} />
                <div className="trash-meta">
                  <b>{n.title}</b>
                  <span>
                    {n.pageIds.length} {n.pageIds.length === 1 ? 'page' : 'pages'} · deleted for good in {left} {left === 1 ? 'day' : 'days'}
                  </span>
                </div>
                <button className="btn" onClick={() => restore(n)}>
                  {tr('Restore')}
                </button>
                <button className="btn" onClick={() => setConfirm(n)}>
                  {tr('Delete forever')}
                </button>
              </div>
            )
          })}
        </div>
      )}
      {confirm && (
        <Modal
          title={confirm === 'all' ? 'Empty the trash?' : 'Delete forever?'}
          onClose={() => setConfirm(null)}
          footer={
            <>
              <button className="btn" onClick={() => setConfirm(null)}>
                {tr('Cancel')}
              </button>
              <button
                className="btn danger"
                onClick={async () => {
                  const list = confirm === 'all' ? items : [confirm]
                  setConfirm(null)
                  await destroy(list)
                }}
              >
                {tr('Delete forever')}
              </button>
            </>
          }
        >
          <p>
            {confirm === 'all' ? `All ${items.length} notebooks in the trash` : `“${confirm.title}”`} will be deleted permanently. This
            can't be undone.
          </p>
        </Modal>
      )}
    </div>
    </div>
  )
}
