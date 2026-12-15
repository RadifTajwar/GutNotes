import { api } from './api'
import { getSettings, putSettings } from './db'
import { addRemoteFiles, listFiles } from './files'

/**
 * PDFs, templates, recordings and fonts are uploaded to cloud storage (R2)
 * so other devices and share links can open them. The map of local file id
 * to cloud key is itself a synced settings record ("files").
 */
const ID = 'files'
const MAX_FILE = 50 * 1024 * 1024
const PER_CYCLE = 5
const ALLOWED = new Set([
  'application/pdf', 'image/png', 'image/jpeg', 'image/webp', 'audio/webm', 'audio/ogg', 'audio/mp4',
  'font/ttf', 'font/otf', 'font/woff', 'font/woff2', 'application/json',
])
const contentType = (t: string) => {
  const base = t.split(';')[0].trim().toLowerCase()
  return ALLOWED.has(base) ? base : 'application/octet-stream'
}

let configured: boolean | null = null
const failed = new Set<string>()

export async function fileKeys() {
  return ((await getSettings(ID)) ?? {}) as Record<string, string>
}

/** Whether the server has cloud file storage set up. */
export async function storageConfigured() {
  if (configured === null) {
    const r = await api<{ configured: boolean }>('/files/status').catch(() => null)
    if (!r) return false // offline: ask again later
    configured = r.configured
  }
  return configured
}

/** Upload a few local files that aren't in the cloud yet. Returns true if any were. */
export async function uploadFiles() {
  if (!(await storageConfigured())) return false
  const keys = await fileKeys()
  const todo = (await listFiles()).filter((f) => !keys[f.id] && !failed.has(f.id) && f.data.size > 0).slice(0, PER_CYCLE)
  if (!todo.length) return false
  const added: Record<string, string> = {}
  for (const f of todo) {
    if (f.data.size > MAX_FILE) {
      failed.add(f.id)
      continue
    }
    try {
      const type = contentType(f.type || f.data.type)
      const { key, url } = await api<{ key: string; url: string }>('/files/upload-url', { method: 'POST', body: { contentType: type, size: f.data.size } })
      const res = await fetch(url, { method: 'PUT', body: f.data, headers: { 'Content-Type': type } })
      if (!res.ok) throw new Error(`Upload failed (${res.status})`)
      added[f.id] = key
    } catch (e) {
      console.warn('File upload failed', f.name, e)
      failed.add(f.id)
      if ((e as { status?: number }).status === 413) break // storage full
    }
  }
  if (!Object.keys(added).length) return false
  await putSettings(ID, { ...(await fileKeys()), ...added })
  return true
}

async function download(url: string) {
  const res = await fetch(url)
  if (!res.ok) throw new Error(`Download failed (${res.status})`)
  return res.blob()
}

/** Signed-in devices fetch missing files from the account's storage. */
export function startFileSync() {
  return addRemoteFiles(async (id) => {
    const key = (await fileKeys())[id]
    if (!key) return null
    const { url } = await api<{ url: string }>(`/files/url?key=${encodeURIComponent(key)}`)
    return { blob: await download(url), name: id }
  })
}

/** While viewing a share link, its files come through the link. */
export function shareFiles(token: string, keys: Record<string, string>) {
  return addRemoteFiles(async (id) => {
    const key = keys[id]
    if (!key) return null
    const { url } = await api<{ url: string }>(`/share/${encodeURIComponent(token)}/file?key=${encodeURIComponent(key)}`)
    return { blob: await download(url), name: id }
  })
}
