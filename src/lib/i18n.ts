import { useSyncExternalStore } from 'react'

/** Interface languages. Strings are keyed by their English text; missing ones fall back to English. */
export const LANGUAGES: { id: string; label: string; rtl?: boolean }[] = [
  { id: 'en', label: 'English' },
]

const KEY = 'gutnotes:lang'
let lang = localStorage.getItem(KEY) ?? 'en'
const listeners = new Set<() => void>()
const dicts: Record<string, Record<string, string>> = {}

export const getLang = () => lang
export function setLang(l: string) {
  lang = l
  localStorage.setItem(KEY, l)
  document.documentElement.lang = l
  document.documentElement.dir = LANGUAGES.find((x) => x.id === l)?.rtl ? 'rtl' : 'ltr'
  listeners.forEach((f) => f())
}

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
