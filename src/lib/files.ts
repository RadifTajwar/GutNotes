import { openDB, type DBSchema, type IDBPDatabase } from 'idb'
import { newId } from './id'

/**
 * Binary files (imported PDFs, custom templates) live in their own small
 * database so the notebook store stays unchanged.
 */
export interface StoredFile {
  id: string
  type: string
  name: string
  data: Blob
  createdAt: number
}

interface FilesDB extends DBSchema {
  files: { key: string; value: StoredFile }
}

let dbp: Promise<IDBPDatabase<FilesDB>> | null = null
const fdb = () =>
  (dbp ??= openDB<FilesDB>('gutnotes-files', 1, {
    upgrade(d) {
      d.createObjectStore('files', { keyPath: 'id' })
    },
  }))

export async function saveFile(data: Blob, name: string, id = newId()) {
  const f: StoredFile = { id, type: data.type, name, data, createdAt: Date.now() }
  await (await fdb()).put('files', f)
  return f
}

type RemoteFetch = (id: string) => Promise<{ blob: Blob; name: string } | null>
const remotes: RemoteFetch[] = []
/** Where to download a file that isn't on this device yet (the cloud, a share link). */
export function addRemoteFiles(fn: RemoteFetch) {
  remotes.push(fn)
  return () => void remotes.splice(remotes.indexOf(fn), 1)
}

const cache = new Map<string, Promise<StoredFile | undefined>>()
export function getFile(id: string) {
  let p = cache.get(id)
  if (!p) {
    p = fdb().then(async (d) => {
      const local = await d.get('files', id)
      if (local) return local
      for (const r of [...remotes].reverse()) {
        const got = await r(id).catch(() => null)
        if (got) return saveFile(got.blob, got.name, id)
      }
      cache.delete(id) // try again later, e.g. once back online
      return undefined
    })
    cache.set(id, p)
  }
  return p
}

export async function listFiles() {
  return (await fdb()).getAll('files')
}

export async function deleteFile(id: string) {
  cache.delete(id)
  await (await fdb()).delete('files', id)
}
