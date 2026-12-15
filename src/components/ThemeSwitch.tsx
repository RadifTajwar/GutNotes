import { useEffect, useState } from 'react'
import { getTheme, setTheme, type Theme } from '../lib/theme'
import { t as tr } from '../lib/i18n'
import { IconMonitor, IconMoon, IconSun } from './Icons'

const OPTIONS: { value: Theme; label: string; Icon: typeof IconSun }[] = [
  { value: 'light', label: 'Light', Icon: IconSun },
  { value: 'dark', label: 'Dark', Icon: IconMoon },
  { value: 'system', label: 'Match system', Icon: IconMonitor },
]

/** Top-bar button that switches between light, dark and the system appearance. */
export function ThemeSwitch() {
  const [theme, setLocal] = useState<Theme>(getTheme)
  const [open, setOpen] = useState(false)

  useEffect(() => {
    const sync = () => setLocal(getTheme())
    window.addEventListener('gutnotes:theme', sync)
    window.addEventListener('gutnotes:settings', sync) // changed on another device
    return () => {
      window.removeEventListener('gutnotes:theme', sync)
      window.removeEventListener('gutnotes:settings', sync)
    }
  }, [])

  useEffect(() => {
    if (!open) return
    const close = () => setOpen(false)
    const onKey = (e: KeyboardEvent) => e.key === 'Escape' && close()
    const t = setTimeout(() => window.addEventListener('pointerdown', close), 0)
    window.addEventListener('keydown', onKey)
    return () => {
      clearTimeout(t)
      window.removeEventListener('pointerdown', close)
      window.removeEventListener('keydown', onKey)
    }
  }, [open])

  const Current = OPTIONS.find((o) => o.value === theme)?.Icon ?? IconMonitor
  return (
    <div className="new-wrap theme-switch">
      <button
        className="icon-btn"
        aria-label={tr('Appearance')}
        title={tr('Appearance: light, dark or match system')}
        aria-haspopup="menu"
        aria-expanded={open}
        onClick={() => setOpen((v) => !v)}
      >
        <Current />
      </button>
      {open && (
        <div className="menu theme-menu" role="menu" onPointerDown={(e) => e.stopPropagation()}>
          {OPTIONS.map(({ value, label, Icon }) => (
            <button
              key={value}
              role="menuitemradio"
              aria-checked={theme === value}
              className={theme === value ? 'on' : ''}
              onClick={() => {
                setTheme(value)
                setOpen(false)
              }}
            >
              <Icon width={18} height={18} />
              <span>{tr(label)}</span>
              {theme === value && <span className="check">✓</span>}
            </button>
          ))}
        </div>
      )}
    </div>
  )
}
