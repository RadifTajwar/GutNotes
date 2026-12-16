import type { ReactNode } from 'react'
import { t as tr } from '../lib/i18n'
import { go } from '../lib/router'
import { IconBolt, IconShare, IconStar, IconTrash, Logo } from './Icons'

export type NavKey = 'all' | 'favorites' | 'quick' | 'shared' | 'teams' | 'trash'

const svg = { width: 20, height: 20, viewBox: '0 0 24 24', fill: 'none', stroke: 'currentColor', strokeWidth: 1.8, strokeLinecap: 'round' as const, strokeLinejoin: 'round' as const }
const IconBooks = () => (
  <svg {...svg}>
    <rect x="4" y="3.5" width="12" height="17" rx="2.5" />
    <path d="M8 3.5v17M19.5 6v13" />
  </svg>
)
const IconTeam = () => (
  <svg {...svg}>
    <circle cx="9" cy="8.5" r="3.2" />
    <path d="M3.5 19.5c.6-3.2 2.9-5 5.5-5s4.9 1.8 5.5 5" />
    <circle cx="17" cy="9.5" r="2.4" />
    <path d="M16 14.6c2.3-.3 4 1.2 4.5 4" />
  </svg>
)

const ITEMS: { key: NavKey; label: string; short: string; icon: ReactNode; signedIn?: boolean }[] = [
  { key: 'all', label: 'Library', short: 'Library', icon: <IconBooks /> },
  { key: 'favorites', label: 'Favorites', short: 'Favorites', icon: <IconStar width={20} height={20} /> },
  { key: 'quick', label: 'QuickNotes', short: 'Quick', icon: <IconBolt width={20} height={20} /> },
  { key: 'shared', label: 'Shared with me', short: 'Shared', icon: <IconShare width={20} height={20} />, signedIn: true },
  { key: 'teams', label: 'Teams', short: 'Teams', icon: <IconTeam />, signedIn: true },
  { key: 'trash', label: 'Trash', short: 'Trash', icon: <IconTrash width={20} height={20} /> },
]

const FILTER_KEY = 'gutnotes.libFilter'
/** The library section to open next, set when the nav is used from another screen (such as Trash). */
export const takePendingFilter = (): NavKey | null => {
  const v = sessionStorage.getItem(FILTER_KEY) as NavKey | null
  sessionStorage.removeItem(FILTER_KEY)
  return v
}
/** Opens a library section from a screen that isn't the library. */
export const openSection = (k: NavKey) => {
  if (k === 'trash') return go.trash()
  sessionStorage.setItem(FILTER_KEY, k)
  go.library()
}

/**
 * Library navigation: a sidebar on laptops and desktops, an icon rail on tablets,
 * and a bottom tab bar on phones (all from the same markup, see .app-nav in index.css).
 */
export function AppNav(props: { active: NavKey; onSelect: (k: NavKey) => void; signedIn: boolean; counts?: Partial<Record<NavKey, number>> }) {
  return (
    <nav className="app-nav" aria-label={tr('Sections')}>
      <div className="brand" onClick={() => props.onSelect('all')}>
        <Logo />
        <span className="brand-name">{tr('GutNotes')}</span>
      </div>
      {ITEMS.filter((it) => !it.signedIn || props.signedIn).map((it) => (
        <button
          key={it.key}
          className={`nav-item ${props.active === it.key ? 'on' : ''}`}
          aria-current={props.active === it.key ? 'page' : undefined}
          onClick={() => props.onSelect(it.key)}
        >
          {it.icon}
          <span className="nav-label">{tr(it.label)}</span>
          <span className="nav-short" aria-hidden>{tr(it.short)}</span>
          {!!props.counts?.[it.key] && <span className="nav-count">{props.counts[it.key]}</span>}
        </button>
      ))}
      <div className="nav-foot">
        <strong>{tr('Tip')}</strong>
        {tr('Press Ctrl/Cmd + F inside a notebook to search your handwriting.')}
      </div>
    </nav>
  )
}
