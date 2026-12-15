import { api } from './api'
import { importAnyFile, importTextNotebook } from './importers'

/**
 * Email-in: files mailed to the account's private address wait on the
 * server; the first device online turns each one into a notebook.
 */
interface InboxItem {
  id: string
  filename: string
  contentType: string
  key: string | null
  text: string | null
  subject: string | null
  sender: string | null
}

let enabled: boolean | null = null
let running = false
let lastCheck = 0

export async function inboxAddress() {
  return api<{ enabled: boolean; address: string | null }>('/inbox/address')
}
export async function rotateInboxAddress() {
  return api<{ enabled: boolean; address: string | null }>('/inbox/address/rotate', { method: 'POST' })
}

/** Imports waiting emails. Returns how many notebooks were made. */
export async function checkInbox(force = false) {
  if (running || enabled === false || (!force && Date.now() - lastCheck < 60_000)) return 0
  running = true
  lastCheck = Date.now()
  let made = 0
  try {
    const r = await api<{ enabled: boolean; items: InboxItem[] }>('/inbox')
    enabled = r.enabled
    for (const it of r.items) {
      try {
        const title = (it.subject?.trim() || it.filename.replace(/\.[^.]+$/, '') || 'Emailed note').slice(0, 120)
        if (it.key) {
          const { url } = await api<{ url: string }>(`/files/url?key=${encodeURIComponent(it.key)}`)
          const res = await fetch(url)
          if (!res.ok) throw new Error(`Download failed (${res.status})`)
          const file = new File([await res.blob()], it.filename, { type: it.contentType })
          await importAnyFile(file, null)
        } else if (it.text) await importTextNotebook(title, it.text, null)
        await api(`/inbox/${it.id}/done`, { method: 'POST' })
        made++
      } catch (e) {
        // Unsupported or broken attachments are skipped so they don't block the rest.
        console.warn('Could not import emailed file', it.filename, e)
        await api(`/inbox/${it.id}/done`, { method: 'POST' }).catch(() => {})
      }
    }
  } catch {
    /* offline; try again later */
  } finally {
    running = false
  }
  return made
}
