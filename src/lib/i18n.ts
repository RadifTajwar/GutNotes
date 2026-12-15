import { useSyncExternalStore } from 'react'
import { COLUMNS, ROWS } from './i18n-dict'

/** Interface languages. Strings are keyed by their English text; missing ones fall back to English. */
export const LANGUAGES: { id: string; label: string; rtl?: boolean }[] = [
  { id: 'en', label: 'English' },
  { id: 'es', label: 'Español' },
  { id: 'fr', label: 'Français' },
  { id: 'de', label: 'Deutsch' },
  { id: 'pt', label: 'Português' },
  { id: 'bn', label: 'বাংলা' },
  { id: 'hi', label: 'हिन्दी' },
  { id: 'ar', label: 'العربية', rtl: true },
]

const KEY = 'gutnotes.lang'
const dicts: Record<string, Record<string, string>> = {}
COLUMNS.forEach((code, i) => {
  const d: Record<string, string> = {}
  for (const [en, row] of Object.entries(ROWS)) d[en] = row[i]
  dicts[code] = d
})

function initial() {
  const saved = localStorage.getItem(KEY)
  if (saved && LANGUAGES.some((l) => l.id === saved)) return saved
  // First visit: follow the browser's language when we have it.
  const nav = (navigator.language || 'en').slice(0, 2)
  return LANGUAGES.some((l) => l.id === nav) ? nav : 'en'
}

let lang = initial()
const listeners = new Set<() => void>()

function apply() {
  document.documentElement.lang = lang
  document.documentElement.dir = LANGUAGES.find((x) => x.id === lang)?.rtl ? 'rtl' : 'ltr'
}
apply()

export const getLang = () => lang
export function setLang(l: string, save = true) {
  if (!LANGUAGES.some((x) => x.id === l)) return
  lang = l
  if (save) localStorage.setItem(KEY, l)
  apply()
  listeners.forEach((f) => f())
}
// The language follows the account: pick up a change synced from another device.
window.addEventListener('gutnotes:settings', () => {
  const l = localStorage.getItem(KEY)
  if (l && l !== lang) setLang(l, false)
})

export function t(s: string, vars?: Record<string, string | number>) {
  let out = dicts[lang]?.[s] ?? s
  if (vars) for (const [k, v] of Object.entries(vars)) out = out.replaceAll(`{${k}}`, String(v))
  return out
}

const subscribe = (f: () => void) => (listeners.add(f), () => void listeners.delete(f))
/** Re-renders the component when the language changes. */
export function useT() {
  useSyncExternalStore(subscribe, getLang)
  return t
}
