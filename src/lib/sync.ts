import { useSyncExternalStore } from 'react'
import type { PullResponse } from '../../shared/sync'
import { api, ApiError } from './api'
import { checkSettings } from './settings'
import { startFileSync, uploadFiles } from './filesync'
import { maybeAutoBackup } from './cloudbackup'
import { checkInbox } from './emailin'
import { ackOutbox, applyRemote, collectOutbox, getMeta, onLocalChange, pendingCount, setMeta } from './db'

export type SyncStatus = { state: 'idle' | 'syncing' | 'offline' | 'error'; pending: number; lastSyncedAt: number | null; error?: string }

let status: SyncStatus = { state: 'idle', pending: 0, lastSyncedAt: null }
const subs = new Set<() => void>()
const setStatus = (s: Partial<SyncStatus>) => {
  status = { ...status, ...s }
  subs.forEach((f) => f())
}
export function useSyncStatus() {
  return useSyncExternalStore(
    (f) => {
      subs.add(f)
      return () => void subs.delete(f)
    },
    () => status,
  )
}

const MAX_ITEMS = 100
const MAX_BYTES = 2_000_000 // stays well under Vercel's 4.5 MB body limit

let running: Promise<void> | null = null
let again = false
let onUnauthorized: (() => void) | null = null

const pushedListeners = new Set<() => void>()
/** Fires after local changes reached the server (used to nudge live collaborators). */
export function onPushed(fn: () => void) {
  pushedListeners.add(fn)
  return () => void pushedListeners.delete(fn)
}
let pushedSomething = false

async function push() {
  for (;;) {
    const { batch, remaining } = await collectOutbox(MAX_ITEMS, MAX_BYTES)
    if (!batch.length) return
    await api('/sync/push', { method: 'POST', body: { items: batch.map((b) => b.item) } })
    pushedSomething = true
    await ackOutbox(batch.map((b) => b.entry))
    if (!remaining) return
  }
}

async function pull() {
  let cursor = (await getMeta<number>('cursor')) ?? 0
  for (;;) {
    const res = await api<PullResponse>(`/sync/pull?since=${cursor}`)
    await applyRemote(res.items)
    cursor = res.cursor
    await setMeta('cursor', cursor)
    if (!res.hasMore) return
  }
}

async function cycle() {
  setStatus({ state: 'syncing' })
  try {
    await push()
    await pull()
    // Settings are compared after pulling, so a new device takes the account's settings first.
    if (await checkSettings()) await push()
    if (await uploadFiles().catch(() => false)) {
      await push()
      again = true // more files may be waiting
    }
    if (pushedSomething) {
      pushedSomething = false
      pushedListeners.forEach((f) => f())
    }
    void maybeAutoBackup()
    void checkInbox()
    setStatus({ state: 'idle', lastSyncedAt: Date.now(), pending: await pendingCount(), error: undefined })
  } catch (e) {
    const err = e as ApiError
    if (err.status === 401) {
      onUnauthorized?.()
      return
    }
    setStatus({ state: err.status === 0 ? 'offline' : 'error', error: err.message, pending: await pendingCount() })
  }
}

/** Push local changes and pull remote ones. Overlapping calls are coalesced. */
export function syncNow(): Promise<void> {
  if (running) {
    again = true
    return running
  }
  running = (async () => {
    do {
      again = false
      await cycle()
    } while (again)
  })().finally(() => (running = null))
  return running
}

let cleanup: (() => void) | null = null

export function startSync(unauthorized: () => void) {
  stopSync()
  onUnauthorized = unauthorized
  let timer = 0
  const soon = () => {
    window.clearTimeout(timer)
    timer = window.setTimeout(syncNow, 1500)
  }
  const offLocal = onLocalChange(() => {
    pendingCount().then((pending) => setStatus({ pending }))
    soon()
  })
  // Sync when the app comes back to the foreground, and flush when it is hidden.
  const onVisibility = () => void syncNow()
  window.addEventListener('online', onVisibility)
  document.addEventListener('visibilitychange', onVisibility)
  const interval = window.setInterval(() => navigator.onLine && syncNow(), 30_000)
  const offFiles = startFileSync()
  syncNow()
  cleanup = () => {
    offLocal()
    offFiles()
    window.clearTimeout(timer)
    window.clearInterval(interval)
    window.removeEventListener('online', onVisibility)
    document.removeEventListener('visibilitychange', onVisibility)
  }
}

export function stopSync() {
  cleanup?.()
  cleanup = null
  onUnauthorized = null
}
