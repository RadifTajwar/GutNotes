import { useSyncExternalStore } from 'react'

/** Re-renders when a CSS media query starts or stops matching. */
export function useMedia(query: string) {
  return useSyncExternalStore(
    (f) => {
      const m = window.matchMedia(query)
      m.addEventListener('change', f)
      return () => m.removeEventListener('change', f)
    },
    () => window.matchMedia(query).matches,
    () => false,
  )
}

/** Breakpoints from docs/design-system.md. */
export const PHONE = '(max-width: 639px)'
export const COMPACT = '(max-width: 1023px)'
