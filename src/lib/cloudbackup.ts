import { api } from './api'
import { storageConfigured } from './filesync'
import { exportBackup, restoreBackupCopies } from './importers'

/**
 * Automatic daily backups of the whole library to cloud storage. Sync keeps
 * devices in step; backups let you get back notebooks as they were days ago.
 */
const ENABLED = 'gutnotes.autoBackup'
const LAST = 'gutnotes.lastBackup'
const DAY = 24 * 60 * 60 * 1000

export interface CloudBackup {
  key: string
  size: number
  createdAt: string
}

export const autoBackupOn = () => localStorage.getItem(ENABLED) !== 'false'
export const setAutoBackup = (on: boolean) => localStorage.setItem(ENABLED, String(on))
export const lastBackupAt = () => Number(localStorage.getItem(LAST) ?? 0)

export async function backupNow() {
  const blob = await exportBackup()
  const { url } = await api<{ key: string; url: string }>('/files/backup-url', { method: 'POST', body: { size: blob.size } })
  const res = await fetch(url, { method: 'PUT', body: blob, headers: { 'Content-Type': 'application/json' } })
  if (!res.ok) throw new Error(`Backup upload failed (${res.status})`)
  localStorage.setItem(LAST, String(Date.now()))
}

let running = false
/** Called after each sync; backs up at most once a day. */
export async function maybeAutoBackup() {
  if (running || !autoBackupOn() || Date.now() - lastBackupAt() < DAY) return
  if (!(await storageConfigured())) return
  running = true
  try {
    await backupNow()
  } catch (e) {
    console.warn('Automatic backup failed', e)
  } finally {
    running = false
  }
}

export async function listBackups() {
  return (await api<{ backups: CloudBackup[] }>('/files/backups')).backups
}

/** Restores every notebook in a cloud backup as new copies. Returns how many. */
export async function restoreCloudBackup(key: string) {
  const { url } = await api<{ url: string }>(`/files/url?key=${encodeURIComponent(key)}`)
  const res = await fetch(url)
  if (!res.ok) throw new Error(`Download failed (${res.status})`)
  return restoreBackupCopies(await res.blob())
}
