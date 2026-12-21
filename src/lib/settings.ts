import { getSettings, onRemoteSettings, putSettings } from './db'
import { applyTheme } from './theme'

/**
 * Preferences that follow the account to every device. Per-device things
 * (zoom, sidebar, open tabs, unlocked notebooks) stay local.
 */
const SYNCED = [
  'gutnotes.tools',
  'gutnotes.stylusOnly',
  'gutnotes.theme',
  'gutnotes.sort',
  'gutnotes.view',
  'gutnotes.elements',
  'gutnotes.ocrLang',
  'gutnotes.fonts',
  'gutnotes.autoBackup',
  'gutnotes.lang',
  'gutnotes.signatures',
] as const
const ID = 'prefs'

function snapshot() {
  const out: Record<string, string> = {}
  for (const k of SYNCED) {
    const v = localStorage.getItem(k)
    if (v !== null) out[k] = v
  }
  return out
}

/** Queue the settings for upload if they changed since the last sync. */
export async function checkSettings() {
  const cur = snapshot()
  const last = await getSettings(ID)
  if (last && JSON.stringify(last) === JSON.stringify(cur)) return false
  // A new device with nothing set yet shouldn't wipe the account's settings.
  if (!last && !Object.keys(cur).length) return false
  await putSettings(ID, cur)
  return true
}

onRemoteSettings((id, data) => {
  if (id !== ID || !data) return
  for (const k of SYNCED) {
    const v = data[k]
    if (typeof v === 'string') localStorage.setItem(k, v)
  }
  applyTheme()
  window.dispatchEvent(new Event('gutnotes:settings'))
})
