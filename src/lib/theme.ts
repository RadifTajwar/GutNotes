export type Theme = 'system' | 'light' | 'dark'
const KEY = 'gutnotes.theme'
export const getTheme = (): Theme => (localStorage.getItem(KEY) as Theme) ?? 'system'
const media = window.matchMedia('(prefers-color-scheme: dark)')

export function applyTheme(t: Theme = getTheme()) {
  const dark = t === 'dark' || (t === 'system' && media.matches)
  document.documentElement.dataset.theme = dark ? 'dark' : 'light'
  document.querySelector('meta[name=theme-color]')?.setAttribute('content', dark ? '#17191d' : '#1f6f62')
}
export function setTheme(t: Theme) {
  localStorage.setItem(KEY, t)
  applyTheme(t)
}
/** Cycles System → Light → Dark. */
export const nextTheme = () => setTheme(({ system: 'light', light: 'dark', dark: 'system' } as const)[getTheme()])
export const themeLabel = () => ({ system: 'Appearance: match system', light: 'Appearance: light', dark: 'Appearance: dark' })[getTheme()]
media.addEventListener('change', () => applyTheme())
