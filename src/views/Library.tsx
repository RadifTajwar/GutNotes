import { useCallback, useEffect, useMemo, useRef, useState, type CSSProperties } from 'react'
import { GalleryDialog } from './Gallery'
import { TeamsView } from './Teams'
import { templatePage, type GalleryTemplate } from '../lib/gallery'
import { getLang, LANGUAGES, setLang, t as tr } from '../lib/i18n'
import * as store from '../lib/db'
import { go } from '../lib/router'
import { PAGE_SIZES, type Folder, type Notebook, type PaperColor, type PaperTemplate } from '../lib/types'
import { PAPER_COLORS, TEMPLATES } from '../lib/paper'
import { Menu, Modal, type MenuItem } from '../components/Modal'
import { CreateMenu } from '../components/CreateMenu'
import { MiCalendar, MiCloud, MiCopy, MiDoc, MiDownload, MiFolder, MiGlobe, MiHistory, MiImage, MiLock, MiMerge, MiMove, MiNotebook, MiPalette, MiPdf, MiRename, MiScan, MiSlides, MiTag, MiTemplate, MiTrash, MiUnlock, MiUpload, MiWhiteboard } from '../components/MenuIcons'
import { PaperPreview } from '../components/PaperPreview'
import { IconBolt, IconFolder, IconGrid, IconList, IconLock, IconMore, IconPlus, IconSearch, IconStar, Logo } from '../components/Icons'
import { checkLock, makeLock, markUnlocked } from '../lib/lock'
import { PasswordDialog } from '../components/PasswordDialog'
import { download } from '../lib/export'
import { createPlanner } from '../lib/planner'
import { ThemeSwitch } from '../components/ThemeSwitch'
import { searchAll, type NotebookResult } from '../lib/search'
import { allTags, parseTags, tagMatches } from '../lib/tags'
import { getOcrLang, setOcrLang } from '../lib/ocr'
import { FIND_KEY, LanguageDialog } from './Editor'
import { exportBackup, importAnyFile, importBackup, importImagesNotebook, importOfficeNotebook, importPdfNotebook, mergeNotebooks } from '../lib/importers'
import { AccountMenu } from '../components/AccountMenu'
import { AppNav, takePendingFilter } from '../components/AppNav'
import { useAuth } from '../lib/auth'
import { api } from '../lib/api'
import { CloudBackupsDialog } from '../components/CloudBackups'
import { dropboxEnabled, googleDriveEnabled, pickFromDropbox, pickFromGoogleDrive } from '../lib/clouddrive'

/** Cover colours: deep, slightly muted tones that read well in light and dark mode. */
export const COVERS = [
  '#1f6f62', // forest
  '#26406b', // navy
  '#3b7ea1', // lake
  '#b4543a', // terracotta
  '#e07a5f', // coral
  '#c9962c', // mustard
  '#4f7a3a', // moss
  '#5e4a86', // plum
  '#b85878', // rose
  '#9c8566', // sand
  '#3d424a', // slate
  '#1e1f22', // black
]
const SECTION_TITLES = { all: 'Library', favorites: 'Favorites', quick: 'QuickNotes', shared: 'Shared with me', teams: 'Teams' } as const
const coverStyle = (c?: string) => ({ '--c': c ?? COVERS[0] }) as CSSProperties

type Dialog =
  | { kind: 'newNotebook' }
  | { kind: 'newFolder' }
  | { kind: 'rename'; target: { type: 'folder'; item: Folder } | { type: 'notebook'; item: Notebook } }
  | { kind: 'move'; item: Notebook | Folder; type: 'folder' | 'notebook' }
  | { kind: 'delete'; item: Notebook | Folder; type: 'folder' | 'notebook' }
  | { kind: 'merge'; item: Notebook }
  | { kind: 'message'; title: string; text: string }
  | { kind: 'language' }
  | { kind: 'moveMany'; ids: string[] }
  | { kind: 'cover'; item: Notebook }
  | { kind: 'folderStyle'; item: Folder }
  | { kind: 'lock'; item: Notebook }
  | { kind: 'unlock'; item: Notebook }
  | { kind: 'tags'; ids: string[] }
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
  const closeNew = useCallback(() => setNewMenu(false), [])
  const [busy, setBusy] = useState<string | null>(null)
  const [sort, setSort] = useState<SortKey>(() => (localStorage.getItem('gutnotes.sort') as SortKey) ?? 'edited')
  const [view, setView] = useState<'grid' | 'list'>(() => (localStorage.getItem('gutnotes.view') as 'grid' | 'list') ?? 'grid')
  const [filter, setFilter] = useState<'all' | 'favorites' | 'quick' | 'shared' | 'teams'>(() => {
    if (sessionStorage.getItem('gutnotes.showTeams')) return (sessionStorage.removeItem('gutnotes.showTeams'), 'teams')
    const pending = takePendingFilter()
    return pending && pending !== 'trash' ? pending : 'all'
  })
  const [tag, setTag] = useState<string | null>(null)
  const [cloudOpen, setCloudOpen] = useState(false)
  const [langOpen, setLangOpen] = useState(false)
  const [galleryOpen, setGalleryOpen] = useState(false)
  const fromTemplate = async (tpl: GalleryTemplate, count: number) => {
    setGalleryOpen(false)
    const nb = await store.createNotebook({ title: tpl.name, folderId, cover: '#1f6f62', template: 'blank', paperColor: 'white' })
    const pages = Array.from({ length: count }, () => templatePage(tpl, nb.id))
    const [first] = await store.getPages(nb)
    await store.putPages(pages)
    await store.updateNotebook({ ...nb, pageIds: pages.map((p) => p.id) })
    if (first) await store.deletePage(first.id)
    go.notebook(nb.id)
  }
  const [sharedWithMe, setSharedWithMe] = useState<{ token: string; title: string; ownerName: string }[] | null>(null)
  const [selecting, setSelecting] = useState(false)
  const [selected, setSelected] = useState<Set<string>>(new Set())
  useEffect(() => localStorage.setItem('gutnotes.sort', sort), [sort])
  useEffect(() => localStorage.setItem('gutnotes.view', view), [view])
  const toggleSel = (id: string) =>
    setSelected((s) => {
      const n = new Set(s)
      if (n.has(id)) n.delete(id)
      else n.add(id)
      return n
    })
  const endSelect = () => {
    setSelecting(false)
    setSelected(new Set())
  }
  const quickNote = async () => {
    const d = new Date()
    const nb = await store.createNotebook({
      title: `Quick note ${d.toLocaleDateString(undefined, { month: 'short', day: 'numeric' })} ${d.toLocaleTimeString(undefined, { hour: 'numeric', minute: '2-digit' })}`,
      cover: '#d9a441',
      template: 'lined',
      paperColor: 'white',
      folderId: null,
    })
    await store.updateNotebook({ ...nb, quick: true })
    go.notebook(nb.id)
  }
  const openNotebook = (n: Notebook) => {
    if (selecting) toggleSel(n.id)
    else go.notebook(n.id)
  }
  const fileInput = useRef<HTMLInputElement>(null)
  const pickKind = useRef<'pdf' | 'images' | 'backup' | 'office'>('pdf')

  const newKind = async (kind: 'whiteboard' | 'document') => {
    const nb = await store.createNotebook({
      title: kind === 'whiteboard' ? 'Whiteboard' : 'Untitled document',
      folderId,
      cover: kind === 'whiteboard' ? '#3d5a80' : '#6b7280',
      template: 'blank',
      paperColor: 'white',
      kind,
    })
    go.notebook(nb.id)
  }
  const pick = (kind: 'pdf' | 'images' | 'backup' | 'office') => {
    pickKind.current = kind
    const el = fileInput.current!
    el.accept =
      kind === 'pdf' ? 'application/pdf,.pdf' : kind === 'images' ? 'image/*' : kind === 'office' ? '.docx,.pptx' : '.gutnotes,application/json'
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
      } else if (kind === 'office') {
        setBusy('Importing document…')
        const nb = await importOfficeNotebook(files[0], folderId)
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
  const importFromCloud = async (pickFile: () => Promise<File | null>) => {
    try {
      const f = await pickFile()
      if (!f) return
      setBusy(`Importing ${f.name}…`)
      const nb = await importAnyFile(f, folderId)
      if (nb) go.notebook(nb.id)
      else setDialog({ kind: 'message', title: 'Backup restored', text: 'Your backup was restored.' })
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
  const auth = useAuth()

  const folderById = useMemo(() => new Map(folders.map((f) => [f.id, f])), [folders])
  const current = folderId ? folderById.get(folderId) ?? null : null

  const crumbs: Folder[] = []
  for (let f = current; f; f = f.parentId ? folderById.get(f.parentId) ?? null : null) crumbs.unshift(f)

  const q = query.trim().toLowerCase()
  const shownFolders = (filter !== 'all' || (tag && !q)
    ? []
    : q
      ? folders.filter((f) => f.name.toLowerCase().includes(q))
      : folders.filter((f) => f.parentId === folderId)
  ).sort((a, b) => (sort === 'name' ? a.name.localeCompare(b.name) : sort === 'created' ? b.createdAt - a.createdAt : 0))
  const tagList = useMemo(() => allTags(notebooks), [notebooks])
  const activeTag = tag && tagList.some((t) => t.tag === tag) ? tag : null
  const shownNotebooks = (q
    ? notebooks.filter((n) => n.title.toLowerCase().includes(q) || tagMatches(n.tags, q))
    : activeTag && (filter === 'all' || filter === 'favorites')
      ? notebooks.filter((n) => n.tags?.includes(activeTag) && (filter === 'all' || n.favorite))
    : filter === 'favorites'
      ? notebooks.filter((n) => n.favorite)
      : filter === 'quick'
        ? notebooks.filter((n) => n.quick)
        : filter === 'shared' || filter === 'teams'
          ? []
        : notebooks.filter((n) => n.folderId === folderId && !n.quick)
  ).sort(SORTERS[sort])
  const quickCount = notebooks.filter((n) => n.quick).length
  const plannerYear = new Date().getFullYear() + (new Date().getMonth() >= 10 ? 1 : 0)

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

  useEffect(() => {
    if (filter !== 'shared') return
    setSharedWithMe(null)
    api<{ withMe: { token: string; title: string; ownerName: string }[] }>('/share/mine')
      .then((r) => setSharedWithMe(r.withMe))
      .catch(() => setSharedWithMe([]))
  }, [filter])
  const empty = filter !== 'shared' && filter !== 'teams' && loaded && shownFolders.length === 0 && shownNotebooks.length === 0 && !results?.length

  return (
    <div className="app-shell">
      <AppNav
        active={filter}
        signedIn={auth.status === 'signedIn'}
        counts={{ quick: quickCount }}
        onSelect={(k) => {
          if (k === 'trash') return go.trash()
          setFilter(k)
          if (folderId && k !== 'all') go.library()
          if (k === 'all' && folderId) go.library()
        }}
      />
    <div className="library app-main">
      <header className="lib-header">
        <div className="brand" onClick={() => go.library()}>
          <Logo />
          <span>{tr('GutNotes')}</span>
        </div>
        <label className="search">
          <IconSearch width={18} height={18} />
          <input type="search" placeholder={tr('Search notebooks and handwriting')} aria-label={tr('Search notebooks')} value={query} onChange={(e) => setQuery(e.target.value)} />
        </label>
        <button className="btn quick-btn" onClick={() => void quickNote()} title={tr('Start a QuickNote you can file later')} aria-label={tr('Quick note')}>
          <IconBolt width={18} height={18} /> <span className="btn-label">{tr('Quick note')}</span></button>
        <ThemeSwitch />
        <input ref={fileInput} type="file" hidden onChange={(e) => {
          const files = [...(e.target.files ?? [])]
          e.target.value = ''
          void onPicked(files)
        }} />
        <div className="new-wrap">
          <button className="btn primary new-btn" aria-label={tr('New')} aria-haspopup="menu" aria-expanded={newMenu} onClick={() => setNewMenu((v) => !v)}>
            <IconPlus width={18} height={18} /> <span className="btn-label">{tr('New')}</span></button>
          {newMenu && (
            <CreateMenu
              onClose={closeNew}
              create={[
                { label: 'Notebook', hint: 'Lined, grid or blank', tone: '#0f7a69', icon: <MiNotebook width={22} height={22} />, onSelect: () => setDialog({ kind: 'newNotebook' }) },
                { label: 'Whiteboard', hint: 'Endless canvas', tone: '#3b5bab', icon: <MiWhiteboard width={22} height={22} />, onSelect: () => void newKind('whiteboard') },
                { label: 'Document', hint: 'Typed text and lists', tone: '#c2553d', icon: <MiDoc width={22} height={22} />, onSelect: () => void newKind('document') },
                { label: 'From a template', hint: 'Planners, to-dos and more', tone: '#6b4c9a', icon: <MiTemplate width={22} height={22} />, onSelect: () => setGalleryOpen(true) },
                {
                  label: `${plannerYear} planner`,
                  hint: 'Year, month and week',
                  tone: '#b8861b',
                  icon: <MiCalendar width={22} height={22} />,
                  onSelect: async () => {
                    setBusy('Building planner…')
                    try {
                      const nb = await createPlanner(plannerYear, folderId)
                      go.notebook(nb.id)
                    } finally {
                      setBusy(null)
                    }
                  },
                },
                { label: 'Folder', hint: 'Group your notebooks', tone: '#5b6470', icon: <MiFolder width={22} height={22} />, onSelect: () => setDialog({ kind: 'newFolder' }) },
              ]}
              imports={[
                { label: 'PDF', hint: 'Write on a PDF', icon: <MiPdf />, onSelect: () => pick('pdf') },
                { label: 'Images', hint: 'One page per image', icon: <MiImage />, onSelect: () => pick('images') },
                { label: 'Word or PowerPoint', hint: '.docx or .pptx', icon: <MiSlides />, onSelect: () => pick('office') },
                ...(googleDriveEnabled ? [{ label: 'Google Drive', icon: <MiCloud />, onSelect: () => void importFromCloud(pickFromGoogleDrive) }] : []),
                ...(dropboxEnabled ? [{ label: 'Dropbox', icon: <MiCloud />, onSelect: () => void importFromCloud(pickFromDropbox) }] : []),
              ]}
              backups={[
                { label: 'Back up everything', hint: 'Save a .gutnotes file', icon: <MiDownload />, onSelect: backup },
                { label: 'Restore from file', hint: 'Open a .gutnotes backup', icon: <MiUpload />, onSelect: () => pick('backup') },
                ...(auth.status === 'signedIn' ? [{ label: 'Cloud backups', hint: 'Daily, newest 7 kept', icon: <MiHistory />, onSelect: () => setCloudOpen(true) }] : []),
              ]}
            />
          )}
        </div>
        {auth.status === 'signedIn' && (
          <AccountMenu
            user={auth.user}
            settings={[
              { label: 'Handwriting recognition…', icon: <MiScan />, onSelect: () => setDialog({ kind: 'language' }) },
              { label: 'Language…', icon: <MiGlobe />, onSelect: () => setLangOpen(true) },
            ]}
          />
        )}
      </header>

      <div className="lib-bar">
      <nav className="crumbs" aria-label={tr('Folders')}>
        <button onClick={() => (setFilter('all'), go.library())} className={!current ? 'current' : ''}>
          {tr(SECTION_TITLES[filter])}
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

      {!(filter === 'teams' && !q) && (
      <div className="lib-tools">
        <label className="sort">
          <span className="muted">{tr('Sort')}</span>
          <select className="mini-select" aria-label={tr('Sort by')} value={sort} onChange={(e) => setSort(e.target.value as SortKey)}>
            <option value="edited">{tr('Date edited')}</option>
            <option value="created">{tr('Date created')}</option>
            <option value="name">{tr('Name')}</option>
            <option value="pages">{tr('Page count')}</option>
          </select>
        </label>
        <div className="seg small">
          <button className={view === 'grid' ? 'on' : ''} aria-label={tr('Grid view')} onClick={() => setView('grid')}><IconGrid width={16} height={16} /></button>
          <button className={view === 'list' ? 'on' : ''} aria-label={tr('List view')} onClick={() => setView('list')}><IconList width={16} height={16} /></button>
        </div>
        <button className={`btn ${selecting ? 'primary' : ''}`} onClick={() => (selecting ? endSelect() : setSelecting(true))}>
          {tr(selecting ? 'Done' : 'Select')}
        </button>
      </div>
      )}
      {tagList.length > 0 && !q && (filter === 'all' || filter === 'favorites') && (
        <div className="tag-row" role="group" aria-label={tr('Filter by tag')}>
          <MiTag width={16} height={16} aria-hidden />
          {tagList.map(({ tag: t, count }) => (
            <button key={t} className={`chip ${activeTag === t ? 'on' : ''}`} aria-pressed={activeTag === t} onClick={() => setTag(activeTag === t ? null : t)}>
              #{t} <span className="muted">{count}</span>
            </button>
          ))}
          {activeTag && <button className="chip clear" onClick={() => setTag(null)}>{tr('Clear')}</button>}
        </div>
      )}
      </div>
      {selecting && (
        <div className="select-bar">
          <span>{selected.size} selected</span>
          <button className="btn" onClick={() => setSelected(new Set(shownNotebooks.map((n) => n.id)))}>{tr('Select all')}</button>
          <div className="spacer" />
          <button
            className="btn"
            disabled={!selected.size}
            onClick={async () => {
              const all = notebooks.filter((n) => selected.has(n.id))
              const fav = !all.every((n) => n.favorite)
              for (const n of all) await store.updateNotebook({ ...n, favorite: fav }, false)
            }}
          >
            {tr('Favorite')}
          </button>
          <button className="btn" disabled={!selected.size} onClick={() => setDialog({ kind: 'moveMany', ids: [...selected] })}>{tr('Move to…')}</button>
          <button className="btn" disabled={!selected.size} onClick={() => setDialog({ kind: 'tags', ids: [...selected] })}>{tr('Tags…')}</button>
          <button
            className="btn"
            disabled={!selected.size}
            onClick={async () => {
              setBusy('Exporting…')
              try {
                download(await exportBackup(selected), `GutNotes ${selected.size} notebooks.gutnotes`)
              } finally {
                setBusy(null)
              }
            }}
          >
            {tr('Export')}
          </button>
          <button
            className="btn danger"
            disabled={!selected.size}
            onClick={async () => {
              const now = Date.now()
              for (const n of notebooks) if (selected.has(n.id)) await store.updateNotebook({ ...n, trashedAt: now }, false)
              endSelect()
            }}
          >
            {tr('Move to trash')}
          </button>
        </div>
      )}

      {empty && (
        <div className="empty">
          <p>{tr(q ? 'Nothing matches that search.' : filter === 'favorites' ? 'Star a notebook to see it here.' : filter === 'quick' ? 'No QuickNotes. Tap “Quick note” to jot something down.' : 'No notebooks here yet.')}</p>
          {!q && filter === 'all' && (
            <button className="btn primary" onClick={() => setDialog({ kind: 'newNotebook' })}>
              {tr('Create a notebook')}
            </button>
          )}
        </div>
      )}

      {filter === 'teams' && !q && <TeamsView notebooks={notebooks} />}
      {filter === 'shared' && !q && (
        <div className="shared-list">
          {sharedWithMe === null ? (
            <p className="muted">{tr('Loading…')}</p>
          ) : !sharedWithMe.length ? (
            <div className="empty">
              <p>{tr('Notebooks people share with you appear here after you open their link.')}</p>
            </div>
          ) : (
            sharedWithMe.map((s) => (
              <div key={s.token} className="shared-row">
                <button className="shared-open" onClick={() => go.shared(s.token)}>
                  <strong>{s.title}</strong>
                  <span className="muted">from {s.ownerName}</span>
                </button>
                <button
                  className="btn small"
                  onClick={async () => {
                    await api(`/share/${s.token}/visit`, { method: 'DELETE' }).catch(() => {})
                    setSharedWithMe((l) => l?.filter((x) => x.token !== s.token) ?? null)
                  }}
                >
                  {tr('Remove')}
                </button>
              </div>
            ))
          )}
        </div>
      )}

      <div className={view === 'list' ? 'list' : 'grid'}>
        {shownFolders.map((f) => (
          <div key={f.id} className="card">
            <button
              className="folder-tile"
              style={f.color ? { background: `color-mix(in srgb, ${f.color} 18%, white)`, color: f.color } : undefined}
              onClick={() => !selecting && go.library(f.id)}
            >
              <IconFolder width={view === 'list' ? 26 : 64} height={view === 'list' ? 26 : 64} strokeWidth={1.2} />
              {f.icon && <span className="folder-emoji">{f.icon}</span>}
            </button>
            <div className="card-meta">
              <span className="card-title">{f.name}</span>
              <CardMenu
                open={menuFor === f.id}
                setOpen={(o) => setMenuFor(o ? f.id : null)}
                items={[
                  { label: 'Rename', icon: <MiRename />, onSelect: () => setDialog({ kind: 'rename', target: { type: 'folder', item: f } }) },
                  { label: 'Move to…', icon: <MiMove />, onSelect: () => setDialog({ kind: 'move', item: f, type: 'folder' }) },
                  { label: 'Colour and icon…', icon: <MiPalette />, onSelect: () => setDialog({ kind: 'folderStyle', item: f }) },
                  { label: 'Delete', danger: true, sep: true, icon: <MiTrash />, onSelect: () => setDialog({ kind: 'delete', item: f, type: 'folder' }) },
                ]}
              />
            </div>
          </div>
        ))}
        {shownNotebooks.map((n) => (
          <div key={n.id} className={`card ${selected.has(n.id) ? 'selected' : ''}`}>
            <button
              className={`cover ${n.coverImage ? 'has-image' : ''}`}
              style={n.coverImage ? { backgroundImage: `url(${n.coverImage})` } : coverStyle(n.cover)}
              onClick={() => openNotebook(n)}
              aria-pressed={selecting ? selected.has(n.id) : undefined}
            >
              {!n.coverImage && view === 'grid' && (
                <span className="cover-label">
                  <span className="cover-title">{n.title}</span>
                </span>
              )}
              {n.kind && <span className="cover-kind">{tr(n.kind === 'whiteboard' ? 'Whiteboard' : 'Doc')}</span>}
              {n.lock && <span className="cover-badge" title={tr('Locked')}><IconLock width={14} height={14} /></span>}
              {selecting && <span className={`check ${selected.has(n.id) ? 'on' : ''}`} aria-hidden>✓</span>}
            </button>
            <div className="card-meta">
              <div>
                <span className="card-title">{n.title}</span>
                <span className="card-sub">
                  {n.pageIds.length} {n.pageIds.length === 1 ? 'page' : 'pages'} · {formatDate(n.updatedAt)}
                </span>
                {!!n.tags?.length && (
                  <span className="card-tags">
                    {n.tags.map((t) => (
                      <button key={t} className="card-tag" onClick={() => (setQuery(''), setTag(t))}>#{t}</button>
                    ))}
                  </span>
                )}
              </div>
              <button
                className={`star ${n.favorite ? 'on' : ''}`}
                aria-label={n.favorite ? 'Remove from favorites' : 'Add to favorites'}
                aria-pressed={!!n.favorite}
                onClick={() => store.updateNotebook({ ...n, favorite: !n.favorite }, false)}
              >
                <IconStar width={16} height={16} />
              </button>
              <CardMenu
                open={menuFor === n.id}
                setOpen={(o) => setMenuFor(o ? n.id : null)}
                items={[
                  { label: 'Rename', icon: <MiRename />, onSelect: () => setDialog({ kind: 'rename', target: { type: 'notebook', item: n } }) },
                  { label: 'Duplicate', icon: <MiCopy />, onSelect: () => store.duplicateNotebook(n.id) },
                  { label: n.quick ? 'File into folder…' : 'Move to…', icon: <MiMove />, onSelect: () => setDialog({ kind: 'moveMany', ids: [n.id] }) },
                  { label: 'Merge into…', icon: <MiMerge />, onSelect: () => setDialog({ kind: 'merge', item: n }) },
                  { label: 'Tags…', icon: <MiTag />, onSelect: () => setDialog({ kind: 'tags', ids: [n.id] }) },
                  { label: 'Change cover…', icon: <MiPalette />, onSelect: () => setDialog({ kind: 'cover', item: n }) },
                  n.lock
                    ? { label: 'Remove password…', icon: <MiUnlock />, onSelect: () => setDialog({ kind: 'unlock', item: n }) }
                    : { label: 'Lock with password…', icon: <MiLock />, onSelect: () => setDialog({ kind: 'lock', item: n }) },
                  { label: 'Move to trash', danger: true, sep: true, icon: <MiTrash />, onSelect: () => setDialog({ kind: 'delete', item: n, type: 'notebook' }) },
                ]}
              />
            </div>
          </div>
        ))}
      </div>

      {q && results && results.length > 0 && (
        <section className="search-results" aria-label={tr('Matches inside notebooks')}>
          <h3>{tr('Inside notebooks')}</h3>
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

      {dialog?.kind === 'moveMany' && (
        <MoveDialog
          folders={folders}
          moving={null}
          onClose={() => setDialog(null)}
          onMove={async (target) => {
            for (const n of notebooks) if (dialog.ids.includes(n.id)) await store.updateNotebook({ ...n, folderId: target, quick: false }, false)
            setDialog(null)
            endSelect()
          }}
        />
      )}
      {dialog?.kind === 'cover' && <CoverDialog nb={dialog.item} onClose={() => setDialog(null)} />}
      {dialog?.kind === 'folderStyle' && <FolderStyleDialog folder={dialog.item} onClose={() => setDialog(null)} />}
      {dialog?.kind === 'lock' && (
        <PasswordDialog
          title={`Lock “${dialog.item.title}”`}
          confirm
          note="You'll need this password to open the notebook. It can't be recovered, so keep it somewhere safe. The lock hides the pages in GutNotes; it doesn't encrypt them on this device."
          action="Lock"
          onClose={() => setDialog(null)}
          onSubmit={async (pw) => {
            await store.updateNotebook({ ...dialog.item, lock: await makeLock(pw) }, false)
            markUnlocked(dialog.item.id, false)
            setDialog(null)
            return true
          }}
        />
      )}
      {dialog?.kind === 'unlock' && (
        <PasswordDialog
          title={`Remove the password from “${dialog.item.title}”`}
          action="Remove"
          onClose={() => setDialog(null)}
          onSubmit={async (pw) => {
            if (!dialog.item.lock || !(await checkLock(dialog.item.lock, pw))) return false
            const { lock: _lock, ...rest } = dialog.item
            await store.updateNotebook(rest, false)
            setDialog(null)
            return true
          }}
        />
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
      {galleryOpen && <GalleryDialog mode="new" onPick={(tpl, n) => void fromTemplate(tpl, n)} onClose={() => setGalleryOpen(false)} />}
      {langOpen && (
        <Modal title="Language" onClose={() => setLangOpen(false)}>
          <div className="lang-list">
            {LANGUAGES.map((l) => (
              <button key={l.id} className={`chip ${getLang() === l.id ? 'on' : ''}`} lang={l.id} onClick={() => (setLang(l.id), setLangOpen(false))}>
                {l.label}
              </button>
            ))}
          </div>
        </Modal>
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
          title={tr('New folder')}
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
          title={tr('Rename')}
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
                {tr('Cancel')}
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
          <p style={{ marginBottom: 12 }}>{tr('Its pages are added to the end of the notebook you pick, and it is removed.')}</p>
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
          footer={<button className="btn primary" onClick={() => setDialog(null)}>{tr('OK')}</button>}
        >
          <p>{dialog.text}</p>
        </Modal>
      )}
      {dialog?.kind === 'tags' && (
        <TagsDialog
          items={notebooks.filter((n) => dialog.ids.includes(n.id))}
          known={tagList.map((t) => t.tag)}
          onClose={() => setDialog(null)}
        />
      )}
      {cloudOpen && <CloudBackupsDialog onClose={() => setCloudOpen(false)} />}
      {busy && <div className="toast">{busy}</div>}
    </div>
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

/**
 * Add or remove tags on one or more notebooks. With several notebooks, a tag
 * only some of them have shows as partly on; tapping it adds it to all.
 */
function TagsDialog({ items, known, onClose }: { items: Notebook[]; known: string[]; onClose: () => void }) {
  const [on, setOn] = useState(() => {
    const m = new Map<string, number>()
    for (const n of items) for (const t of n.tags ?? []) m.set(t, (m.get(t) ?? 0) + 1)
    return m
  })
  const [extra, setExtra] = useState<string[]>([])
  const [text, setText] = useState('')
  const all = [...new Set([...known, ...extra, ...on.keys()])]
  const state = (t: string) => ((on.get(t) ?? 0) >= items.length ? 'on' : on.get(t) ? 'some' : 'off')
  const toggle = (t: string) =>
    setOn((m) => {
      const n = new Map(m)
      if (state(t) === 'on') n.delete(t)
      else n.set(t, items.length)
      return n
    })
  const add = () => {
    const tags = parseTags(text)
    if (!tags.length) return
    setExtra((x) => [...x, ...tags])
    setOn((m) => {
      const n = new Map(m)
      for (const t of tags) n.set(t, items.length)
      return n
    })
    setText('')
  }
  const save = async () => {
    for (const nb of items) {
      const tags = all.filter((t) => state(t) === 'on' || (state(t) === 'some' && nb.tags?.includes(t)))
      const same = tags.length === (nb.tags?.length ?? 0) && tags.every((t) => nb.tags?.includes(t))
      if (same) continue
      const { tags: _old, ...rest } = nb
      await store.updateNotebook(tags.length ? { ...rest, tags } : rest, false)
    }
    onClose()
  }
  return (
    <Modal
      title={items.length === 1 ? `Tags for “${items[0].title}”` : `Tags for ${items.length} notebooks`}
      onClose={onClose}
      footer={
        <>
          <button className="btn" onClick={onClose}>{tr('Cancel')}</button>
          <button className="btn primary" onClick={() => void save()}>{tr('Save')}</button>
        </>
      }
    >
      <div className="tag-add">
        <input
          className="text-input"
          autoFocus
          placeholder={tr('New tag, e.g. biology')}
          aria-label={tr('New tag')}
          value={text}
          onChange={(e) => setText(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === 'Enter' || e.key === ',') {
              e.preventDefault()
              add()
            }
          }}
        />
        <button className="btn" disabled={!parseTags(text).length} onClick={add}>{tr('Add')}</button>
      </div>
      {all.length ? (
        <div className="tag-pick">
          {all.map((t) => (
            <button key={t} className={`chip ${state(t) === 'on' ? 'on' : ''} ${state(t) === 'some' ? 'some' : ''}`} aria-pressed={state(t) === 'some' ? 'mixed' : state(t) === 'on'} onClick={() => toggle(t)}>
              #{t}
            </button>
          ))}
        </div>
      ) : (
        <p className="muted">{tr('Tags group notebooks across folders. Type one above and press Enter.')}</p>
      )}
    </Modal>
  )
}

function CardMenu(props: {
  open: boolean
  setOpen: (o: boolean) => void
  items: MenuItem[]
}) {
  return (
    <div className="card-menu">
      <button className="icon-btn" aria-label={tr('More')} onClick={() => props.setOpen(!props.open)}>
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
            {tr('Cancel')}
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
      title={tr('New notebook')}
      onClose={props.onClose}
      footer={
        <>
          <button className="btn" onClick={props.onClose}>
            {tr('Cancel')}
          </button>
          <button className="btn primary" disabled={!title.trim()} onClick={submit}>
            {tr('Create')}
          </button>
        </>
      }
    >
      <label className="field">
        <span>{tr('Title')}</span>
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
        <span>{tr('Cover')}</span>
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
        <span>{tr('Paper')}</span>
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
        <span>{tr('Paper color')}</span>
        <div className="seg">
          {(Object.keys(PAPER_COLORS) as PaperColor[]).map((c) => (
            <button key={c} className={c === paperColor ? 'on' : ''} onClick={() => setPaperColor(c)}>
              {PAPER_COLORS[c].label}
            </button>
          ))}
        </div>
      </div>
      <div className="field">
        <span>{tr('Page size')}</span>
        <div className="row">
          <select className="mini-select" value={size} onChange={(e) => setSize(e.target.value)}>
            {PAGE_SIZES.map((s) => (
              <option key={s.id} value={s.id}>{s.label}</option>
            ))}
          </select>
          <div className="seg small">
            <button className={!landscape ? 'on' : ''} onClick={() => setLandscape(false)}>{tr('Portrait')}</button>
            <button className={landscape ? 'on' : ''} onClick={() => setLandscape(true)}>{tr('Landscape')}</button>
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
    <Modal title={tr('Move to')} onClose={props.onClose}>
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

type SortKey = 'edited' | 'created' | 'name' | 'pages'
const SORTERS: Record<SortKey, (a: Notebook, b: Notebook) => number> = {
  edited: (a, b) => b.updatedAt - a.updatedAt,
  created: (a, b) => b.createdAt - a.createdAt,
  name: (a, b) => a.title.localeCompare(b.title, undefined, { numeric: true }),
  pages: (a, b) => b.pageIds.length - a.pageIds.length,
}

/** Shrinks an uploaded image to a cover-sized data URL. */
async function coverFromFile(file: File) {
  const bmp = await createImageBitmap(file)
  const W = 360
  const H = 480
  const c = document.createElement('canvas')
  c.width = W
  c.height = H
  const ctx = c.getContext('2d')!
  const s = Math.max(W / bmp.width, H / bmp.height)
  ctx.drawImage(bmp, (W - bmp.width * s) / 2, (H - bmp.height * s) / 2, bmp.width * s, bmp.height * s)
  return c.toDataURL('image/jpeg', 0.85)
}

function CoverDialog({ nb, onClose }: { nb: Notebook; onClose: () => void }) {
  const [cover, setCover] = useState(nb.cover)
  const [image, setImage] = useState(nb.coverImage)
  const input = useRef<HTMLInputElement>(null)
  return (
    <Modal
      title={tr('Cover')}
      onClose={onClose}
      footer={
        <>
          <button className="btn" onClick={onClose}>
            {tr('Cancel')}
          </button>
          <button
            className="btn primary"
            onClick={async () => {
              await store.updateNotebook({ ...nb, cover, coverImage: image }, false)
              onClose()
            }}
          >
            {tr('Save')}
          </button>
        </>
      }
    >
      <div className="cover-pick">
        <div className={`cover preview ${image ? 'has-image' : ''}`} style={image ? { backgroundImage: `url(${image})` } : coverStyle(cover)}>
          {!image && <span className="cover-label"><span className="cover-title">{nb.title}</span></span>}
        </div>
        <div>
          <div className="field">
            <span>{tr('Colour')}</span>
            <div className="swatches">
              {COVERS.map((c) => (
                <button key={c} aria-label={`Cover ${c}`} className={`swatch ${c === cover && !image ? 'on' : ''}`} style={{ background: c }} onClick={() => (setCover(c), setImage(undefined))} />
              ))}
              <input type="color" aria-label={tr('Any colour')} value={cover} onChange={(e) => (setCover(e.target.value), setImage(undefined))} />
            </div>
          </div>
          <div className="field">
            <span>{tr('Image')}</span>
            <div className="row">
              <button className="btn" onClick={() => input.current?.click()}>{tr('Upload image…')}</button>
              {image && <button className="btn" onClick={() => setImage(undefined)}>{tr('Remove')}</button>}
            </div>
            <input
              ref={input}
              type="file"
              accept="image/*"
              hidden
              onChange={async (e) => {
                const f = e.target.files?.[0]
                e.target.value = ''
                if (f) setImage(await coverFromFile(f))
              }}
            />
          </div>
        </div>
      </div>
    </Modal>
  )
}

const FOLDER_ICONS = ['', '📚', '🧪', '📐', '💼', '🎨', '🎵', '🌍', '💡', '📝', '⭐', '❤️']

function FolderStyleDialog({ folder, onClose }: { folder: Folder; onClose: () => void }) {
  const [color, setColor] = useState(folder.color ?? '#1f6f62')
  const [icon, setIcon] = useState(folder.icon ?? '')
  return (
    <Modal
      title={`“${folder.name}”`}
      onClose={onClose}
      footer={
        <>
          <button className="btn" onClick={onClose}>
            {tr('Cancel')}
          </button>
          <button
            className="btn primary"
            onClick={async () => {
              await store.updateFolder({ ...folder, color, icon: icon || undefined })
              onClose()
            }}
          >
            {tr('Save')}
          </button>
        </>
      }
    >
      <div className="field">
        <span>{tr('Colour')}</span>
        <div className="swatches">
          {COVERS.map((c) => (
            <button key={c} aria-label={`Colour ${c}`} className={`swatch ${c === color ? 'on' : ''}`} style={{ background: c }} onClick={() => setColor(c)} />
          ))}
          <input type="color" aria-label={tr('Any colour')} value={color} onChange={(e) => setColor(e.target.value)} />
          <input className="text-input hex" aria-label={tr('Hex colour')} value={color} onChange={(e) => /^#[0-9a-f]{0,6}$/i.test(e.target.value) && setColor(e.target.value)} />
        </div>
      </div>
      <div className="field">
        <span>{tr('Icon')}</span>
        <div className="swatches">
          {FOLDER_ICONS.map((i) => (
            <button key={i || 'none'} className={`emoji-btn ${i === icon ? 'on' : ''}`} onClick={() => setIcon(i)} aria-label={i ? `Icon ${i}` : 'No icon'}>
              {i || '∅'}
            </button>
          ))}
          <input className="text-input hex" aria-label={tr('Any emoji')} placeholder={tr('Emoji')} maxLength={4} value={icon} onChange={(e) => setIcon(e.target.value)} />
        </div>
      </div>
    </Modal>
  )
}
