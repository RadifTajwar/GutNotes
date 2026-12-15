import { api } from './api'
import { storageConfigured } from './filesync'

/**
 * Open files from, and save PDFs back to, Google Drive and Dropbox.
 * Each needs a free developer key set at build time; without one its menu
 * items stay hidden.
 *   VITE_GOOGLE_CLIENT_ID, VITE_GOOGLE_API_KEY  (Google Cloud console, Drive API + Picker API)
 *   VITE_DROPBOX_APP_KEY                        (Dropbox App Console, Chooser/Saver domain)
 */
const env = import.meta.env as Record<string, string | undefined>
const GOOGLE_CLIENT_ID = env.VITE_GOOGLE_CLIENT_ID
const GOOGLE_API_KEY = env.VITE_GOOGLE_API_KEY
const DROPBOX_KEY = env.VITE_DROPBOX_APP_KEY

export const googleDriveEnabled = !!(GOOGLE_CLIENT_ID && GOOGLE_API_KEY)
export const dropboxEnabled = !!DROPBOX_KEY

export const IMPORTABLE = ['.pdf', '.docx', '.pptx', '.png', '.jpg', '.jpeg', '.webp', '.gutnotes']
const MIME: Record<string, string> = {
  pdf: 'application/pdf',
  docx: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
  pptx: 'application/vnd.openxmlformats-officedocument.presentationml.presentation',
  png: 'image/png',
  jpg: 'image/jpeg',
  jpeg: 'image/jpeg',
  webp: 'image/webp',
  gutnotes: 'application/json',
}
const typeOf = (name: string) => MIME[name.split('.').pop()?.toLowerCase() ?? ''] ?? 'application/octet-stream'

const scripts = new Map<string, Promise<void>>()
function loadScript(src: string, attrs: Record<string, string> = {}) {
  let p = scripts.get(src)
  if (!p) {
    p = new Promise<void>((resolve, reject) => {
      const s = document.createElement('script')
      s.src = src
      s.async = true
      for (const [k, v] of Object.entries(attrs)) s.setAttribute(k, v)
      s.onload = () => resolve()
      s.onerror = () => (scripts.delete(src), reject(new Error(`Could not load ${new URL(src).host}. Are you online?`)))
      document.head.appendChild(s)
    })
    scripts.set(src, p)
  }
  return p
}

// ---------------- Google Drive ----------------

/* eslint-disable @typescript-eslint/no-explicit-any */
type G = any
const g = () => (window as unknown as { google: G; gapi: G })

let token: { value: string; expires: number } | null = null
async function googleToken(): Promise<string> {
  if (token && token.expires > Date.now() + 60_000) return token.value
  await loadScript('https://accounts.google.com/gsi/client')
  return new Promise((resolve, reject) => {
    const client = g().google.accounts.oauth2.initTokenClient({
      client_id: GOOGLE_CLIENT_ID,
      // Only files the user picks or GutNotes creates; never the whole Drive.
      scope: 'https://www.googleapis.com/auth/drive.file',
      callback: (r: { access_token?: string; expires_in?: number; error?: string }) => {
        if (!r.access_token) return reject(new Error(r.error ?? 'Google sign-in was cancelled.'))
        token = { value: r.access_token, expires: Date.now() + (r.expires_in ?? 3600) * 1000 }
        resolve(r.access_token)
      },
      error_callback: () => reject(new Error('Google sign-in was cancelled.')),
    })
    client.requestAccessToken({ prompt: token ? '' : 'consent' })
  })
}

/** Lets the user pick a file in Google Drive and downloads it. Null if cancelled. */
export async function pickFromGoogleDrive(): Promise<File | null> {
  const access = await googleToken()
  await loadScript('https://apis.google.com/js/api.js')
  await new Promise<void>((r) => g().gapi.load('picker', () => r()))
  const picker = g().google.picker
  const picked = await new Promise<{ id: string; name: string; mimeType: string } | null>((resolve) => {
    const view = new picker.DocsView(picker.ViewId.DOCS)
      .setIncludeFolders(true)
      .setMimeTypes(Object.values(MIME).join(','))
    new picker.PickerBuilder()
      .addView(view)
      .setOAuthToken(access)
      .setDeveloperKey(GOOGLE_API_KEY)
      .setCallback((d: G) => {
        if (d.action === picker.Action.PICKED) resolve(d.docs[0])
        else if (d.action === picker.Action.CANCEL) resolve(null)
      })
      .build()
      .setVisible(true)
  })
  if (!picked) return null
  const res = await fetch(`https://www.googleapis.com/drive/v3/files/${encodeURIComponent(picked.id)}?alt=media`, {
    headers: { Authorization: `Bearer ${access}` },
  })
  if (!res.ok) throw new Error(`Google Drive download failed (${res.status})`)
  return new File([await res.blob()], picked.name, { type: picked.mimeType || typeOf(picked.name) })
}

/** Uploads a file (e.g. an exported PDF) to the user's Google Drive. */
export async function saveToGoogleDrive(blob: Blob, name: string) {
  const access = await googleToken()
  const meta = new Blob([JSON.stringify({ name, mimeType: blob.type || typeOf(name) })], { type: 'application/json' })
  const form = new FormData()
  form.append('metadata', meta)
  form.append('file', blob, name)
  const res = await fetch('https://www.googleapis.com/upload/drive/v3/files?uploadType=multipart&fields=id,webViewLink', {
    method: 'POST',
    headers: { Authorization: `Bearer ${access}` },
    body: form,
  })
  if (!res.ok) throw new Error(`Saving to Google Drive failed (${res.status})`)
  return (await res.json()) as { id: string; webViewLink?: string }
}

// ---------------- Dropbox ----------------

const dropbox = async () => {
  await loadScript('https://www.dropbox.com/static/api/2/dropins.js', { id: 'dropboxjs', 'data-app-key': DROPBOX_KEY! })
  return (window as unknown as { Dropbox: G }).Dropbox
}

/** Opens the Dropbox Chooser and downloads the picked file. Null if cancelled. */
export async function pickFromDropbox(): Promise<File | null> {
  const Dropbox = await dropbox()
  const picked = await new Promise<{ link: string; name: string } | null>((resolve) =>
    Dropbox.choose({ linkType: 'direct', multiselect: false, extensions: IMPORTABLE, success: (f: { link: string; name: string }[]) => resolve(f[0]), cancel: () => resolve(null) }),
  )
  if (!picked) return null
  const res = await fetch(picked.link)
  if (!res.ok) throw new Error(`Dropbox download failed (${res.status})`)
  return new File([await res.blob()], picked.name, { type: typeOf(picked.name) })
}

/**
 * The Dropbox Saver copies from a web address, so the PDF is first put in
 * GutNotes cloud storage behind a link that expires within the hour.
 */
export async function saveToDropbox(blob: Blob, name: string) {
  if (!(await storageConfigured())) throw new Error('Saving to Dropbox needs GutNotes cloud storage, which is not set up on this server.')
  const type = 'application/pdf'
  const { key, url } = await api<{ key: string; url: string }>('/files/upload-url', { method: 'POST', body: { contentType: type, size: blob.size } })
  const put = await fetch(url, { method: 'PUT', body: blob, headers: { 'Content-Type': type } })
  if (!put.ok) throw new Error(`Upload failed (${put.status})`)
  const { url: link } = await api<{ url: string }>(`/files/url?key=${encodeURIComponent(key)}`)
  const Dropbox = await dropbox()
  await new Promise<void>((resolve, reject) =>
    Dropbox.save(link, name, { success: () => resolve(), cancel: () => reject(new Error('Cancelled.')), error: (m: string) => reject(new Error(m)) }),
  )
}
