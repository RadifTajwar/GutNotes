import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import * as store from '../lib/db'
import { go } from '../lib/router'
import { PAGE_SIZES, type Folder, type Notebook, type PaperColor, type PaperTemplate } from '../lib/types'
import { PAPER_COLORS, TEMPLATES } from '../lib/paper'
import { Menu, Modal } from '../components/Modal'
import { PaperPreview } from '../components/PaperPreview'
import { IconFolder, IconMore, IconPlus, IconSearch, IconTrash, Logo } from '../components/Icons'
import { download } from '../lib/export'
import { searchAll, type NotebookResult } from '../lib/search'
import { getOcrLang, setOcrLang } from '../lib/ocr'
import { FIND_KEY, LanguageDialog } from './Editor'
import { exportBackup, importBackup, importImagesNotebook, importPdfNotebook, mergeNotebooks } from '../lib/importers'

export const COVERS = ['#1f6f62', '#2f4b7c', '#b4543a', '#d9a441', '#6b4f8a', '#3d7d3a', '#c45a7a', '#4a4f57']

type Dialog =
  | { kind: 'newNotebook' }
  | { kind: 'newFolder' }
  | { kind: 'rename'; target: { type: 'folder'; item: Folder } | { type: 'notebook'; item: Notebook } }
  | { kind: 'move'; item: Notebook | Folder; type: 'folder' | 'notebook' }
  | { kind: 'delete'; item: Notebook | Folder; type: 'folder' | 'notebook' }
  | { kind: 'merge'; item: Notebook }
  | { kind: 'message'; title: string; text: string }
  | { kind: 'language' }
  | null

function useLibraryData() {
  const [folders, setFolders] = useState<Folder[]>([])
  const [notebooks, setNotebooks] = useState<Notebook[]>([])
  const [loaded, setLoaded] = useState(false)
  const load = useCallback(async () => {
    const [f, n] = await Promise.all([store.listFolders(), store.listNotebooks()])
    setFolders(f)
    setNotebooks(n.filter((x) => !x.trashedAt))
    setLoaded(true)
  }, [])
  useEffect(() => {
    load()
    return store.onDbChange(load)
  }, [load])
  return { folders, notebooks, loaded }
}

export function Library({ folderId }: { folderId: string | null }) {
  const { folders, notebooks, loaded } = useLibraryData()
  const [query, setQuery] = useState('')
  const [dialog, setDialog] = useState<Dialog>(null)
  const [menuFor, setMenuFor] = useState<string | null>(null)
  const [newMenu, setNewMenu] = useState(false)
  const [busy, setBusy] = useState<string | null>(null)
  const fileInput = useRef<HTMLInputElement>(null)
  const pickKind = useRef<'pdf' | 'images' | 'backup'>('pdf')

  const pick = (kind: 'pdf' | 'images' | 'backup') => {
    pickKind.current = kind
    const el = fileInput.current!
    el.accept = kind === 'pdf' ? 'application/pdf,.pdf' : kind === 'images' ? 'image/*' : '.gutnotes,application/json'
    el.multiple = kind === 'images'
    el.click()
  }
  const onPicked = async (files: File[]) => {
    if (!files.length) return
    const kind = pickKind.current
    try {
      if (kind === 'pdf') {
        setBusy('Importing PDF…')
        const nb = await importPdfNotebook(files[0], folderId)
        go.notebook(nb.id)
      } else if (kind === 'images') {
        setBusy('Importing images…')
        const nb = await importImagesNotebook(files, folderId)
        go.notebook(nb.id)
      } else {
        setBusy('Restoring backup…')
        const n = await importBackup(files[0])
        setDialog({ kind: 'message', title: 'Backup restored', text: `Restored ${n} ${n === 1 ? 'notebook' : 'notebooks'}.` })
      }
    } catch (e) {
      setDialog({ kind: 'message', title: 'Import failed', text: e instanceof Error ? e.message : String(e) })
    } finally {
      setBusy(null)
    }
  }
  const backup = async () => {
    setBusy('Preparing backup…')
    try {
      download(await exportBackup(), `GutNotes backup ${new Date().toISOString().slice(0, 10)}.gutnotes`)
    } finally {
      setBusy(null)
    }
  }

  const folderById = useMemo(() => new Map(folders.map((f) => [f.id, f])), [folders])
  const current = folderId ? folderById.get(folderId) ?? null : null

  const crumbs: Folder[] = []
  for (let f = current; f; f = f.parentId ? folderById.get(f.parentId) ?? null : null) crumbs.unshift(f)

  const q = query.trim().toLowerCase()
  const shownFolders = q
    ? folders.filter((f) => f.name.toLowerCase().includes(q))
    : folders.filter((f) => f.parentId === folderId)
  const shownNotebooks = (q
    ? notebooks.filter((n) => n.title.toLowerCase().includes(q))
    : notebooks.filter((n) => n.folderId === folderId)
  ).sort((a, b) => b.updatedAt - a.updatedAt)

  // Content search: typed text, PDF text and recognised handwriting in every notebook.
  const [results, setResults] = useState<NotebookResult[] | null>(null)
  useEffect(() => {
    if (!q) {
      setResults(null)
      return
    }
    const signal = { cancelled: false }
    const timer = window.setTimeout(async () => {
      const r = await searchAll(q, signal)
      if (!signal.cancelled) setResults(r.filter((x) => x.hits.length))
    }, 250)
    return () => {
      signal.cancelled = true
      window.clearTimeout(timer)
    }
  }, [q, notebooks])
  const openHit = (nb: Notebook, pageId?: string) => {
    sessionStorage.setItem(FIND_KEY, query.trim())
    go.notebook(nb.id, pageId)
  }

  const empty = loaded && shownFolders.length === 0 && shownNotebooks.length === 0 && !results?.length

  return (
    <div className="library">
      <header className="lib-header">
        <div className="brand" onClick={() => go.library()}>
          <Logo />
          <span>GutNotes</span>
        </div>
        <label className="search">
          <IconSearch width={18} height={18} />
          <input placeholder="Search notebooks" value={query} onChange={(e) => setQuery(e.target.value)} />
        </label>
        <button className="icon-btn" aria-label="Trash" title="Trash" onClick={() => go.trash()}>
          <IconTrash />
        </button>
        <input ref={fileInput} type="file" hidden onChange={(e) => {
          const files = [...(e.target.files ?? [])]
          e.target.value = ''
          void onPicked(files)
        }} />
        <div className="new-wrap">
          <button className="btn primary" onClick={() => setNewMenu((v) => !v)}>
            <IconPlus width={18} height={18} /> New
          </button>
          {newMenu && (
            <Menu
              onClose={() => setNewMenu(false)}
              items={[
                { label: 'Notebook', onSelect: () => setDialog({ kind: 'newNotebook' }) },
                { label: 'Folder', onSelect: () => setDialog({ kind: 'newFolder' }) },
                { label: 'Import PDF…', onSelect: () => pick('pdf') },
                { label: 'Import images…', onSelect: () => pick('images') },
                { label: 'Back up everything', onSelect: backup },
                { label: 'Restore from backup…', onSelect: () => pick('backup') },
                { label: 'Handwriting recognition…', onSelect: () => setDialog({ kind: 'language' }) },
              ]}
            />
          )}
        </div>
      </header>

      <nav className="crumbs">
        <button onClick={() => go.library()} className={!current ? 'current' : ''}>
          Library
        </button>
        {crumbs.map((f) => (
          <span key={f.id}>
            <span className="sep">/</span>
            <button onClick={() => go.library(f.id)} className={f.id === folderId ? 'current' : ''}>
              {f.name}
            </button>
          </span>
        ))}
        {q && <span className="sep">· results for “{query.trim()}”</span>}
      </nav>

      {empty && (
        <div className="empty">
          <p>{q ? 'Nothing matches that search.' : 'No notebooks here yet.'}</p>
          {!q && (
            <button className="btn primary" onClick={() => setDialog({ kind: 'newNotebook' })}>
              Create a notebook
            </button>
          )}
        </div>
      )}

      <div className="grid">
        {shownFolders.map((f) => (
          <div key={f.id} className="card">
            <button className="folder-tile" onClick={() => go.library(f.id)}>
              <IconFolder width={64} height={64} strokeWidth={1.2} />
            </button>
            <div className="card-meta">
              <span className="card-title">{f.name}</span>
              <CardMenu
                open={menuFor === f.id}
                setOpen={(o) => setMenuFor(o ? f.id : null)}
                items={[
                  { label: 'Rename', onSelect: () => setDialog({ kind: 'rename', target: { type: 'folder', item: f } }) },
                  { label: 'Move to…', onSelect: () => setDialog({ kind: 'move', item: f, type: 'folder' }) },
                  { label: 'Delete', danger: true, onSelect: () => setDialog({ kind: 'delete', item: f, type: 'folder' }) },
                ]}
              />
            </div>
          </div>
        ))}
        {shownNotebooks.map((n) => (
          <div key={n.id} className="card">
            <button className="cover" style={{ background: n.cover }} onClick={() => go.notebook(n.id)}>
              <span className="cover-label">{n.title}</span>
            </button>
            <div className="card-meta">
              <div>
                <span className="card-title">{n.title}</span>
                <span className="card-sub">
                  {n.pageIds.length} {n.pageIds.length === 1 ? 'page' : 'pages'} · {formatDate(n.updatedAt)}
                </span>
              </div>
              <CardMenu
                open={menuFor === n.id}
                setOpen={(o) => setMenuFor(o ? n.id : null)}
                items={[
                  { label: 'Rename', onSelect: () => setDialog({ kind: 'rename', target: { type: 'notebook', item: n } }) },
                  { label: 'Duplicate', onSelect: () => store.duplicateNotebook(n.id) },
                  { label: 'Move to…', onSelect: () => setDialog({ kind: 'move', item: n, type: 'notebook' }) },
                  { label: 'Merge into…', onSelect: () => setDialog({ kind: 'merge', item: n }) },
                  { label: 'Move to trash', danger: true, onSelect: () => setDialog({ kind: 'delete', item: n, type: 'notebook' }) },
                ]}
              />
            </div>
          </div>
        ))}
      </div>

      {q && results && results.length > 0 && (
        <section className="search-results" aria-label="Matches inside notebooks">
          <h3>Inside notebooks</h3>
          {results.map((r) => (
            <div key={r.notebook.id} className="sr-notebook">
              <button className="sr-title" onClick={() => openHit(r.notebook)}>
                {r.notebook.title} <span className="muted">· {r.hits.length} {r.hits.length === 1 ? 'match' : 'matches'}</span>
              </button>
              {r.hits.slice(0, 5).map((h, i) => (
                <button key={i} className="sr-hit" onClick={() => openHit(r.notebook, h.pageId)}>
                  <span className="sr-page">
                    Page {h.pageIndex + 1}
                    {h.source === 'ink' ? ' · ink' : h.source === 'pdf' ? ' · PDF' : ''}
                  </span>
                  <span className="sr-snip">
                    <Highlight text={h.snippet} q={query.trim()} />
                  </span>
                </button>
              ))}
              {r.hits.length > 5 && (
                <button className="sr-hit muted" onClick={() => openHit(r.notebook, r.hits[5].pageId)}>
                  {r.hits.length - 5} more…
                </button>
              )}
            </div>
          ))}
        </section>
      )}

      {dialog?.kind === 'language' && (
        <LanguageDialog
          value={getOcrLang()}
          onClose={() => setDialog(null)}
          onPick={(l) => {
            setOcrLang(l)
            setDialog(null)
          }}
        />
      )}
      {dialog?.kind === 'newNotebook' && (
        <NewNotebookDialog
          onClose={() => setDialog(null)}
          onCreate={async ({ size, ...o }) => {
            const nb = await store.createNotebook({ ...o, folderId })
            if (size.w !== PAGE_SIZES[0].w || size.h !== PAGE_SIZES[0].h) {
              const pages = await store.getPages(nb)
              await store.putPages(pages.map((p) => ({ ...p, w: size.w, h: size.h })))
            }
            setDialog(null)
            go.notebook(nb.id)
          }}
        />
      )}
      {dialog?.kind === 'newFolder' && (
        <TextDialog
          title="New folder"
          initial=""
          action="Create"
          onClose={() => setDialog(null)}
          onSubmit={async (name) => {
            await store.createFolder(name, folderId)
            setDialog(null)
          }}
        />
      )}
      {dialog?.kind === 'rename' && (
        <TextDialog
          title="Rename"
          initial={dialog.target.type === 'folder' ? dialog.target.item.name : dialog.target.item.title}
          action="Save"
          onClose={() => setDialog(null)}
          onSubmit={async (name) => {
            const t = dialog.target
            if (t.type === 'folder') await store.updateFolder({ ...t.item, name })
            else await store.updateNotebook({ ...t.item, title: name })
            setDialog(null)
          }}
        />
      )}
      {dialog?.kind === 'move' && (
        <MoveDialog
          folders={folders}
          moving={dialog.type === 'folder' ? (dialog.item as Folder) : null}
          onClose={() => setDialog(null)}
          onMove={async (target) => {
            if (dialog.type === 'folder') await store.updateFolder({ ...(dialog.item as Folder), parentId: target })
            else await store.updateNotebook({ ...(dialog.item as Notebook), folderId: target }, false)
            setDialog(null)
          }}
        />
      )}
      {dialog?.kind === 'delete' && (
        <Modal
          title={dialog.type === 'folder' ? 'Delete folder?' : 'Move to trash?'}
          onClose={() => setDialog(null)}
          footer={
            <>
              <button className="btn" onClick={() => setDialog(null)}>
                Cancel
              </button>
              <button
                className="btn danger"
                onClick={async () => {
                  if (dialog.type === 'folder') await trashFolder(dialog.item.id, folders, notebooks)
                  else await store.updateNotebook({ ...(dialog.item as Notebook), trashedAt: Date.now() }, false)
                  setDialog(null)
                }}
              >
                {dialog.type === 'folder' ? 'Delete' : 'Move to trash'}
              </button>
            </>
          }
        >
          <p>
            {dialog.type === 'folder'
              ? `“${(dialog.item as Folder).name}” and its subfolders will be deleted. Notebooks inside move to the trash.`
              : `“${(dialog.item as Notebook).title}” moves to the trash. You can restore it from there for 30 days.`}
          </p>
        </Modal>
      )}
      {dialog?.kind === 'merge' && (
        <Modal title={`Merge “${dialog.item.title}” into…`} onClose={() => setDialog(null)}>
          <p style={{ marginBottom: 12 }}>Its pages are added to the end of the notebook you pick, and it is removed.</p>
          <div className="move-list">
            {notebooks
              .filter((n) => n.id !== dialog.item.id)
              .map((n) => (
                <button
                  key={n.id}
                  onClick={async () => {
                    setDialog(null)
                    setBusy('Merging…')
                    await mergeNotebooks(dialog.item, n)
                    setBusy(null)
                  }}
                >
                  <span className="dot" style={{ background: n.cover }} /> {n.title}
                </button>
              ))}
          </div>
        </Modal>
      )}
      {dialog?.kind === 'message' && (
        <Modal
          title={dialog.title}
          onClose={() => setDialog(null)}
          footer={<button className="btn primary" onClick={() => setDialog(null)}>OK</button>}
        >
          <p>{dialog.text}</p>
        </Modal>
      )}
      {busy && <div className="toast">{busy}</div>}
    </div>
  )
}

/** Deletes a folder tree; its notebooks go to the trash at the top level. */
async function trashFolder(id: string, folders: Folder[], notebooks: Notebook[]) {
  const doomed = new Set([id])
  let grew = true
  while (grew) {
    grew = false
    for (const f of folders)
      if (f.parentId && doomed.has(f.parentId) && !doomed.has(f.id)) {
        doomed.add(f.id)
        grew = true
      }
  }
  const now = Date.now()
  for (const nb of notebooks)
    if (nb.folderId && doomed.has(nb.folderId)) await store.updateNotebook({ ...nb, folderId: null, trashedAt: now }, false)
  await store.deleteFolder(id)
}

function CardMenu(props: {
  open: boolean
  setOpen: (o: boolean) => void
  items: { label: string; danger?: boolean; onSelect: () => void }[]
}) {
  return (
    <div className="card-menu">
      <button className="icon-btn" aria-label="More" onClick={() => props.setOpen(!props.open)}>
        <IconMore />
      </button>
      {props.open && <Menu items={props.items} onClose={() => props.setOpen(false)} />}
    </div>
  )
}

function formatDate(t: number) {
  const d = new Date(t)
  const now = new Date()
  if (d.toDateString() === now.toDateString())
    return d.toLocaleTimeString(undefined, { hour: 'numeric', minute: '2-digit' })
  return d.toLocaleDateString(undefined, { month: 'short', day: 'numeric' })
}

function TextDialog(props: {
  title: string
  initial: string
  action: string
  onClose: () => void
  onSubmit: (v: string) => void
}) {
  const [v, setV] = useState(props.initial)
  const ok = v.trim().length > 0
  return (
    <Modal
      title={props.title}
      onClose={props.onClose}
      footer={
        <>
          <button className="btn" onClick={props.onClose}>
            Cancel
          </button>
          <button className="btn primary" disabled={!ok} onClick={() => props.onSubmit(v.trim())}>
            {props.action}
          </button>
        </>
      }
    >
      <input
        className="text-input"
        autoFocus
        value={v}
        onChange={(e) => setV(e.target.value)}
        onKeyDown={(e) => e.key === 'Enter' && ok && props.onSubmit(v.trim())}
      />
    </Modal>
  )
}

function NewNotebookDialog(props: {
  onClose: () => void
  onCreate: (o: { title: string; cover: string; template: PaperTemplate; paperColor: PaperColor; size: { w: number; h: number } }) => void
}) {
  const [size, setSize] = useState('a4')
  const [landscape, setLandscape] = useState(false)
  const dims = () => {
    const s = PAGE_SIZES.find((x) => x.id === size)!
    return landscape === s.w > s.h || s.w === s.h ? { w: s.w, h: s.h } : { w: s.h, h: s.w }
  }
  const [title, setTitle] = useState('Untitled notebook')
  const [cover, setCover] = useState(COVERS[0])
  const [template, setTemplate] = useState<PaperTemplate>('lined')
  const [paperColor, setPaperColor] = useState<PaperColor>('white')
  const submit = () => title.trim() && props.onCreate({ title: title.trim(), cover, template, paperColor, size: dims() })
  return (
    <Modal
      title="New notebook"
      onClose={props.onClose}
      footer={
        <>
          <button className="btn" onClick={props.onClose}>
            Cancel
          </button>
          <button className="btn primary" disabled={!title.trim()} onClick={submit}>
            Create
          </button>
        </>
      }
    >
      <label className="field">
        <span>Title</span>
        <input
          className="text-input"
          autoFocus
          value={title}
          onFocus={(e) => e.target.select()}
          onChange={(e) => setTitle(e.target.value)}
          onKeyDown={(e) => e.key === 'Enter' && submit()}
        />
      </label>
      <div className="field">
        <span>Cover</span>
        <div className="swatches">
          {COVERS.map((c) => (
            <button
              key={c}
              aria-label={`Cover ${c}`}
              className={`swatch ${c === cover ? 'on' : ''}`}
              style={{ background: c }}
              onClick={() => setCover(c)}
            />
          ))}
        </div>
      </div>
      <div className="field">
        <span>Paper</span>
        <div className="paper-options">
          {TEMPLATES.map((t) => (
            <button
              key={t.id}
              className={`paper-option ${t.id === template ? 'on' : ''}`}
              onClick={() => setTemplate(t.id)}
            >
              <PaperPreview template={t.id} color={paperColor} width={64} />
              <span>{t.label}</span>
            </button>
          ))}
        </div>
      </div>
      <div className="field">
        <span>Paper color</span>
        <div className="seg">
          {(Object.keys(PAPER_COLORS) as PaperColor[]).map((c) => (
            <button key={c} className={c === paperColor ? 'on' : ''} onClick={() => setPaperColor(c)}>
              {PAPER_COLORS[c].label}
            </button>
          ))}
        </div>
      </div>
      <div className="field">
        <span>Page size</span>
        <div className="row">
          <select className="mini-select" value={size} onChange={(e) => setSize(e.target.value)}>
            {PAGE_SIZES.map((s) => (
              <option key={s.id} value={s.id}>{s.label}</option>
            ))}
          </select>
          <div className="seg small">
            <button className={!landscape ? 'on' : ''} onClick={() => setLandscape(false)}>Portrait</button>
            <button className={landscape ? 'on' : ''} onClick={() => setLandscape(true)}>Landscape</button>
          </div>
        </div>
      </div>
    </Modal>
  )
}

function MoveDialog(props: {
  folders: Folder[]
  moving: Folder | null
  onClose: () => void
  onMove: (target: string | null) => void
}) {
  // A folder can't move into itself or its descendants.
  const blocked = new Set<string>()
  if (props.moving) {
    blocked.add(props.moving.id)
    let grew = true
    while (grew) {
      grew = false
      for (const f of props.folders)
        if (f.parentId && blocked.has(f.parentId) && !blocked.has(f.id)) {
          blocked.add(f.id)
          grew = true
        }
    }
  }
  const byParent = new Map<string | null, Folder[]>()
  for (const f of props.folders) {
    const arr = byParent.get(f.parentId) ?? []
    arr.push(f)
    byParent.set(f.parentId, arr)
  }
  const rows: { f: Folder; depth: number }[] = []
  const walk = (pid: string | null, depth: number) => {
    for (const f of (byParent.get(pid) ?? []).sort((a, b) => a.name.localeCompare(b.name))) {
      if (blocked.has(f.id)) continue
      rows.push({ f, depth })
      walk(f.id, depth + 1)
    }
  }
  walk(null, 0)
  return (
    <Modal title="Move to" onClose={props.onClose}>
      <div className="move-list">
        <button onClick={() => props.onMove(null)}>Library (top level)</button>
        {rows.map(({ f, depth }) => (
          <button key={f.id} style={{ paddingLeft: 16 + depth * 18 }} onClick={() => props.onMove(f.id)}>
            <IconFolder width={16} height={16} /> {f.name}
          </button>
        ))}
      </div>
    </Modal>
  )
}

/** Marks every case-insensitive occurrence of q in text. */
function Highlight({ text, q }: { text: string; q: string }) {
  if (!q) return <>{text}</>
  const parts: React.ReactNode[] = []
  const lower = text.toLowerCase()
  const ql = q.toLowerCase()
  let at = 0
  for (let i = lower.indexOf(ql); i >= 0; i = lower.indexOf(ql, i + ql.length)) {
    parts.push(text.slice(at, i), <mark key={i}>{text.slice(i, i + q.length)}</mark>)
    at = i + q.length
  }
  parts.push(text.slice(at))
  return <>{parts}</>
}
