import { openDB, type DBSchema, type IDBPDatabase } from 'idb'
import type { Folder, Notebook, Page, PaperColor, PaperTemplate } from './types'
import { newId } from './id'

interface GutNotesDB extends DBSchema {
  folders: { key: string; value: Folder }
  notebooks: { key: string; value: Notebook; indexes: { byFolder: string } }
  pages: { key: string; value: Page; indexes: { byNotebook: string } }
}

let dbPromise: Promise<IDBPDatabase<GutNotesDB>> | null = null

function db() {
  if (!dbPromise) {
    dbPromise = openDB<GutNotesDB>('gutnotes', 1, {
      upgrade(d) {
        d.createObjectStore('folders', { keyPath: 'id' })
        const nb = d.createObjectStore('notebooks', { keyPath: 'id' })
        nb.createIndex('byFolder', 'folderId')
        const pg = d.createObjectStore('pages', { keyPath: 'id' })
        pg.createIndex('byNotebook', 'notebookId')
      },
    })
  }
  return dbPromise
}

// ---------- change notifications (so views refresh after writes) ----------
const listeners = new Set<() => void>()
export function onDbChange(fn: () => void) {
  listeners.add(fn)
  return () => {
    listeners.delete(fn)
  }
}
const notify = () => listeners.forEach((fn) => fn())

// ---------- folders ----------
export async function listFolders() {
  return (await db()).getAll('folders')
}

export async function createFolder(name: string, parentId: string | null) {
  const folder: Folder = { id: newId(), name, parentId, createdAt: Date.now() }
  await (await db()).put('folders', folder)
  notify()
  return folder
}

export async function updateFolder(folder: Folder) {
  await (await db()).put('folders', folder)
  notify()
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
  const tx = d.transaction('folders', 'readwrite')
  for (const fid of doomed) tx.store.delete(fid)
  await tx.done
  notify()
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
}

export async function createNotebook(opts: NewNotebookOptions) {
  const now = Date.now()
  const nbId = newId()
  const page: Page = {
    id: newId(),
    notebookId: nbId,
    template: opts.template,
    paperColor: opts.paperColor,
    strokes: [],
  }
  const nb: Notebook = {
    id: nbId,
    title: opts.title,
    folderId: opts.folderId,
    cover: opts.cover,
    pageIds: [page.id],
    createdAt: now,
    updatedAt: now,
  }
  const d = await db()
  const tx = d.transaction(['notebooks', 'pages'], 'readwrite')
  tx.objectStore('notebooks').put(nb)
  tx.objectStore('pages').put(page)
  await tx.done
  notify()
  return nb
}

export async function updateNotebook(nb: Notebook, touch = true) {
  const next = touch ? { ...nb, updatedAt: Date.now() } : nb
  await (await db()).put('notebooks', next)
  notify()
  return next
}

export async function deleteNotebook(id: string, emit = true) {
  const d = await db()
  const pageKeys = await d.getAllKeysFromIndex('pages', 'byNotebook', id)
  const tx = d.transaction(['notebooks', 'pages'], 'readwrite')
  tx.objectStore('notebooks').delete(id)
  for (const k of pageKeys) tx.objectStore('pages').delete(k)
  await tx.done
  if (emit) notify()
}

export async function duplicateNotebook(id: string) {
  const d = await db()
  const nb = await d.get('notebooks', id)
  if (!nb) return
  const pages = await getPages(nb)
  const now = Date.now()
  const copyId = newId()
  const copies = pages.map((p) => ({ ...structuredClone(p), id: newId(), notebookId: copyId }))
  const copy: Notebook = {
    ...nb,
    id: copyId,
    title: `${nb.title} copy`,
    pageIds: copies.map((p) => p.id),
    createdAt: now,
    updatedAt: now,
  }
  const tx = d.transaction(['notebooks', 'pages'], 'readwrite')
  tx.objectStore('notebooks').put(copy)
  for (const p of copies) tx.objectStore('pages').put(p)
  await tx.done
  notify()
}

// ---------- pages ----------
export async function getPages(nb: Notebook) {
  const d = await db()
  const pages = await Promise.all(nb.pageIds.map((id) => d.get('pages', id)))
  return pages.filter((p): p is Page => !!p)
}

export async function putPages(pages: Page[]) {
  const d = await db()
  const tx = d.transaction('pages', 'readwrite')
  for (const p of pages) tx.store.put(p)
  await tx.done
}

export async function deletePage(id: string) {
  await (await db()).delete('pages', id)
}
