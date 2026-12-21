import { openDB, type DBSchema, type IDBPDatabase, type IDBPTransaction, type StoreNames } from 'idb'
import { BOARD_H, BOARD_W, type Folder, type Notebook, type Page, type PaperColor, type PaperTemplate } from './types'
import { newId } from './id'
import { mergeItems, type ItemKind, type SyncItem } from '../../shared/sync'
import { recordVersions, wipeHistory } from './history'

/** A record changed locally that the server hasn't confirmed yet. */
export interface OutboxEntry {
  key: string // `${kind}:${id}`
  kind: ItemKind
  id: string
  /** When the change happened (ms). Also the last-writer-wins clock. */
  rev: number
}

interface GutNotesDB extends DBSchema {
  folders: { key: string; value: Folder }
  notebooks: { key: string; value: Notebook; indexes: { byFolder: string } }
  pages: { key: string; value: Page; indexes: { byNotebook: string } }
  outbox: { key: string; value: OutboxEntry }
  meta: { key: string; value: unknown }
}

type Store = 'folders' | 'notebooks' | 'pages'
const STORE: Record<Exclude<ItemKind, 'settings'>, Store> = { folder: 'folders', notebook: 'notebooks', page: 'pages' }
/** Synced preferences live in the meta store under this prefix. */
const settingsKey = (id: string) => `settings:${id}`
const KIND: Record<Store, ItemKind> = { folders: 'folder', notebooks: 'notebook', pages: 'page' }

let dbPromise: Promise<IDBPDatabase<GutNotesDB>> | null = null

function db() {
  if (!dbPromise) {
    dbPromise = openDB<GutNotesDB>('gutnotes', 2, {
      async upgrade(d, oldVersion, _v, tx) {
        if (oldVersion < 1) {
          d.createObjectStore('folders', { keyPath: 'id' })
          const nb = d.createObjectStore('notebooks', { keyPath: 'id' })
          nb.createIndex('byFolder', 'folderId')
          const pg = d.createObjectStore('pages', { keyPath: 'id' })
          pg.createIndex('byNotebook', 'notebookId')
        }
        if (oldVersion < 2) {
          d.createObjectStore('outbox', { keyPath: 'key' })
          d.createObjectStore('meta')
          // Notes made before accounts existed get uploaded at first sign-in.
          const now = Date.now()
          for (const s of ['folders', 'notebooks', 'pages'] as const) {
            for (const id of await tx.objectStore(s).getAllKeys()) {
              await tx.objectStore('outbox').put({ key: `${KIND[s]}:${id}`, kind: KIND[s], id, rev: now })
            }
          }
        }
      },
    })
  }
  return dbPromise
}

// ---------- change notifications ----------
const listeners = new Set<() => void>()
/** Fires after any write, local or synced, so views refresh. */
export function onDbChange(fn: () => void) {
  listeners.add(fn)
  return () => void listeners.delete(fn)
}
const notify = () => listeners.forEach((fn) => fn())

const localListeners = new Set<() => void>()
/** Fires only after local edits, so the sync engine knows to push. */
export function onLocalChange(fn: () => void) {
  localListeners.add(fn)
  return () => void localListeners.delete(fn)
}
const notifyLocal = () => {
  notify()
  localListeners.forEach((fn) => fn())
}

type RW<S extends StoreNames<GutNotesDB>[]> = IDBPTransaction<GutNotesDB, S, 'readwrite'>
let lastRev = 0
/** Strictly increasing clock so two edits in the same millisecond still order. */
const nextRev = () => (lastRev = Math.max(Date.now(), lastRev + 1))

function track(tx: RW<StoreNames<GutNotesDB>[]>, kind: ItemKind, id: string) {
  tx.objectStore('outbox').put({ key: `${kind}:${id}`, kind, id, rev: nextRev() })
}

// ---------- folders ----------
export async function listFolders() {
  return (await db()).getAll('folders')
}

export async function createFolder(name: string, parentId: string | null) {
  const folder: Folder = { id: newId(), name, parentId, createdAt: Date.now() }
  await updateFolder(folder)
  return folder
}

export async function updateFolder(folder: Folder) {
  const tx = (await db()).transaction(['folders', 'outbox'], 'readwrite')
  tx.objectStore('folders').put(folder)
  track(tx, 'folder', folder.id)
  await tx.done
  notifyLocal()
}

/** Deletes a folder together with everything inside it. */
export async function deleteFolder(id: string) {
  const d = await db()
  const folders = await d.getAll('folders')
  const notebooks = await d.getAll('notebooks')
  const doomed = new Set<string>([id])
  let grew = true
  while (grew) {
    grew = false
    for (const f of folders) {
      if (f.parentId && doomed.has(f.parentId) && !doomed.has(f.id)) {
        doomed.add(f.id)
        grew = true
      }
    }
  }
  for (const nb of notebooks) {
    if (nb.folderId && doomed.has(nb.folderId)) await deleteNotebook(nb.id, false)
  }
  const tx = d.transaction(['folders', 'outbox'], 'readwrite')
  for (const fid of doomed) {
    tx.objectStore('folders').delete(fid)
    track(tx, 'folder', fid)
  }
  await tx.done
  notifyLocal()
}

// ---------- notebooks ----------
export async function listNotebooks() {
  return (await db()).getAll('notebooks')
}

export async function getNotebook(id: string) {
  return (await db()).get('notebooks', id)
}

export interface NewNotebookOptions {
  title: string
  folderId: string | null
  cover: string
  template: PaperTemplate
  paperColor: PaperColor
  kind?: Notebook['kind']
}

export async function createNotebook(opts: NewNotebookOptions) {
  const now = Date.now()
  const nbId = newId()
  const page: Page = {
    id: newId(),
    notebookId: nbId,
    template: opts.kind === 'whiteboard' ? 'dotted' : opts.template,
    paperColor: opts.paperColor,
    strokes: [],
    ...(opts.kind === 'whiteboard' ? { w: BOARD_W, h: BOARD_H } : {}),
  }
  const nb: Notebook = {
    id: nbId,
    title: opts.title,
    folderId: opts.folderId,
    cover: opts.cover,
    pageIds: [page.id],
    createdAt: now,
    updatedAt: now,
    ...(opts.kind ? { kind: opts.kind } : {}),
    ...(opts.kind === 'document' ? { doc: { html: '' } } : {}),
  }
  const d = await db()
  const tx = d.transaction(['notebooks', 'pages', 'outbox'], 'readwrite')
  tx.objectStore('notebooks').put(nb)
  tx.objectStore('pages').put(page)
  track(tx, 'notebook', nb.id)
  track(tx, 'page', page.id)
  await tx.done
  notifyLocal()
  return nb
}

export async function updateNotebook(nb: Notebook, touch = true) {
  const next = touch ? { ...nb, updatedAt: Date.now() } : nb
  const tx = (await db()).transaction(['notebooks', 'outbox'], 'readwrite')
  tx.objectStore('notebooks').put(next)
  track(tx, 'notebook', next.id)
  await tx.done
  notifyLocal()
  return next
}

export async function deleteNotebook(id: string, emit = true) {
  const d = await db()
  const pageKeys = await d.getAllKeysFromIndex('pages', 'byNotebook', id)
  const tx = d.transaction(['notebooks', 'pages', 'outbox'], 'readwrite')
  tx.objectStore('notebooks').delete(id)
  track(tx, 'notebook', id)
  for (const k of pageKeys) {
    tx.objectStore('pages').delete(k)
    track(tx, 'page', k)
  }
  await tx.done
  if (emit) notifyLocal()
}

export async function duplicateNotebook(id: string) {
  const d = await db()
  const nb = await d.get('notebooks', id)
  if (!nb) return
  const pages = await getPages(nb)
  const now = Date.now()
  const copyId = newId()
  const copies = pages.map((p) => ({
    ...structuredClone(p),
    id: newId(),
    notebookId: copyId,
    strokes: p.strokes.map((s) => ({ ...structuredClone(s), id: newId() })),
    removedStrokeIds: [],
  }))
  const copy: Notebook = {
    ...nb,
    id: copyId,
    title: `${nb.title} copy`,
    pageIds: copies.map((p) => p.id),
    createdAt: now,
    updatedAt: now,
  }
  const tx = d.transaction(['notebooks', 'pages', 'outbox'], 'readwrite')
  tx.objectStore('notebooks').put(copy)
  track(tx, 'notebook', copy.id)
  for (const p of copies) {
    tx.objectStore('pages').put(p)
    track(tx, 'page', p.id)
  }
  await tx.done
  notifyLocal()
}

// ---------- pages ----------
export async function getPages(nb: Notebook) {
  const d = await db()
  const pages = await Promise.all(nb.pageIds.map((id) => d.get('pages', id)))
  return pages.filter((p): p is Page => !!p)
}

/**
 * Saves pages. `seen` (page id → stroke ids) is the set of strokes the caller
 * has ever had on screen for that page. When given, a stored stroke the caller
 * never saw (it arrived from sync or a collaborator after the caller's copy was
 * taken) is kept instead of being treated as erased. Returns the pages as saved.
 */
export async function putPages(pages: Page[], seen?: Map<string, Set<string>>) {
  const d = await db()
  const tx = d.transaction(['pages', 'outbox'], 'readwrite')
  const saved: Page[] = []
  const before = new Map<string, Page>()
  for (const p of pages) {
    // Remember which strokes were erased, so sync can tell "erased here"
    // from "drawn on another device".
    const prev = await tx.objectStore('pages').get(p.id)
    if (prev) before.set(p.id, prev)
    const ids = new Set(p.strokes.map((s) => s.id))
    const known = seen?.get(p.id)
    const removed = new Set([...(prev?.removedStrokeIds ?? []), ...(p.removedStrokeIds ?? [])])
    const kept: Page['strokes'] = []
    for (const s of prev?.strokes ?? []) {
      if (ids.has(s.id)) continue
      if (seen && !known?.has(s.id) && !removed.has(s.id)) kept.push(s)
      else removed.add(s.id)
    }
    for (const id of ids) removed.delete(id)
    const out = { ...p, strokes: kept.length ? [...p.strokes, ...kept] : p.strokes, removedStrokeIds: [...removed] }
    tx.objectStore('pages').put(out)
    saved.push(out)
    track(tx, 'page', p.id)
  }
  await tx.done
  localListeners.forEach((fn) => fn())
  void recordVersions(saved, before)
  return saved
}

export async function deletePage(id: string) {
  const tx = (await db()).transaction(['pages', 'outbox'], 'readwrite')
  tx.objectStore('pages').delete(id)
  track(tx, 'page', id)
  await tx.done
  localListeners.forEach((fn) => fn())
}

// ---------- sync support ----------

/** Pending local changes, oldest first, packed as SyncItems up to ~maxBytes. */
export async function collectOutbox(maxItems: number, maxBytes: number) {
  const d = await db()
  const entries = (await d.getAll('outbox')).sort((a, b) => a.rev - b.rev)
  const batch: { entry: OutboxEntry; item: SyncItem }[] = []
  let bytes = 0
  for (const entry of entries) {
    const data = (
      entry.kind === 'settings' ? await d.get('meta', settingsKey(entry.id)) : await d.get(STORE[entry.kind], entry.id)
    ) as Record<string, unknown> | undefined
    const item: SyncItem = { kind: entry.kind, id: entry.id, data: data ?? null, updatedAt: entry.rev, deleted: !data }
    const size = JSON.stringify(item).length
    if (batch.length && (batch.length >= maxItems || bytes + size > maxBytes)) break
    batch.push({ entry, item })
    bytes += size
  }
  return { batch, remaining: entries.length - batch.length }
}

/** Drop outbox entries the server accepted, unless they were edited again meanwhile. */
export async function ackOutbox(entries: OutboxEntry[]) {
  const tx = (await db()).transaction('outbox', 'readwrite')
  for (const e of entries) {
    const cur = await tx.store.get(e.key)
    if (cur && cur.rev === e.rev) await tx.store.delete(e.key)
  }
  await tx.done
}

/** Write records that came from the server, merging with unsynced local edits. */
export async function applyRemote(items: SyncItem[]) {
  if (!items.length) return
  const tx = (await db()).transaction(['folders', 'notebooks', 'pages', 'outbox', 'meta'], 'readwrite')
  const settings: SyncItem[] = []
  for (const remote of items) {
    if (remote.kind === 'settings') {
      // Last writer wins; a newer unsynced local change is kept and pushed later.
      const pending = await tx.objectStore('outbox').get(`settings:${remote.id}`)
      let result = remote
      if (pending) {
        const local = (await tx.objectStore('meta').get(settingsKey(remote.id))) as Record<string, unknown> | undefined
        result = mergeItems({ kind: 'settings', id: remote.id, data: local ?? null, updatedAt: pending.rev, deleted: false }, remote)
      }
      if (result.data) await tx.objectStore('meta').put(result.data, settingsKey(remote.id))
      settings.push(remote)
      continue
    }
    const store = tx.objectStore(STORE[remote.kind])
    const pending = await tx.objectStore('outbox').get(`${remote.kind}:${remote.id}`)
    let result = remote
    if (pending) {
      const local = (await store.get(remote.id)) as Record<string, unknown> | undefined
      result = mergeItems({ kind: remote.kind, id: remote.id, data: local ?? null, updatedAt: pending.rev, deleted: !local }, remote)
    }
    if (result.deleted || !result.data) await store.delete(remote.id)
    else await store.put(result.data as never)
  }
  await tx.done
  const synced = items.filter((i) => i.kind === 'page' && !i.deleted).map((i) => i.id)
  if (synced.length) void Promise.all(synced.map((id) => getPage(id))).then((ps) => recordVersions(ps.filter((p): p is Page => !!p)))
  for (const r of settings) settingsHandler?.(r.id, (await getSettings(r.id)) ?? null)
  notify()
  remoteListeners.forEach((fn) => fn(items))
}

const remoteListeners = new Set<(items: SyncItem[]) => void>()
/** Fires after records from the server (other devices, collaborators) were written locally. */
export function onRemoteChange(fn: (items: SyncItem[]) => void) {
  remoteListeners.add(fn)
  return () => void remoteListeners.delete(fn)
}
export async function getPage(id: string) {
  return (await db()).get('pages', id)
}

let settingsHandler: ((id: string, data: Record<string, unknown> | null) => void) | null = null
/** Called when synced settings arrive from another device. */
export function onRemoteSettings(fn: typeof settingsHandler) {
  settingsHandler = fn
}
export async function getSettings(id: string) {
  return (await (await db()).get('meta', settingsKey(id))) as Record<string, unknown> | undefined
}
/** Save synced settings locally and queue them for upload. */
export async function putSettings(id: string, data: Record<string, unknown>) {
  const tx = (await db()).transaction(['meta', 'outbox'], 'readwrite')
  tx.objectStore('meta').put(data, settingsKey(id))
  track(tx, 'settings', id)
  await tx.done
}

export async function getMeta<T>(key: string) {
  return (await (await db()).get('meta', key)) as T | undefined
}
export async function setMeta(key: string, value: unknown) {
  await (await db()).put('meta', value, key)
}
export async function pendingCount() {
  return (await db()).count('outbox')
}

/** Remove every local notebook (used at sign-out and when another account signs in). */
export async function wipeLocal() {
  const names = ['folders', 'notebooks', 'pages', 'outbox', 'meta'] as const
  const tx = (await db()).transaction([...names], 'readwrite')
  await Promise.all(names.map((n) => tx.objectStore(n).clear()))
  await tx.done
  await wipeHistory()
  notify()
}
