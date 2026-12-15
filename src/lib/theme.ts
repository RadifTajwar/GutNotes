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
  window.dispatchEvent(new Event('gutnotes:theme'))
}
/** Whether the page is showing the dark theme right now. */
export const isDark = () => document.documentElement.dataset.theme === 'dark'
media.addEventListener('change', () => {
  applyTheme()
  window.dispatchEvent(new Event('gutnotes:theme'))
})
