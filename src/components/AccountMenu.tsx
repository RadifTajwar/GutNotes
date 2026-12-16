import { useEffect, useState } from 'react'
import { t as tr } from '../lib/i18n'
import { deleteAccount, signOut, type User } from '../lib/auth'
import { syncNow, useSyncStatus } from '../lib/sync'
import { Modal, type MenuItem } from './Modal'
import { MiMail, MiPlug, MiSignOut, MiSync, MiUserX } from './MenuIcons'
import { EmailInDialog } from './EmailInDialog'
import { AssistantDialog } from './AssistantDialog'

function ago(t: number | null) {
  if (!t) return 'not yet'
  const s = Math.round((Date.now() - t) / 1000)
  if (s < 10) return 'just now'
  if (s < 60) return `${s}s ago`
  if (s < 3600) return `${Math.round(s / 60)} min ago`
  return new Date(t).toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' })
}

export function AccountMenu({ user, settings }: { user: User; settings?: MenuItem[] }) {
  const sync = useSyncStatus()
  const [open, setOpen] = useState(false)
  const [confirm, setConfirm] = useState<null | 'signout' | 'delete' | 'emailin' | 'assistant'>(null)
  const [busy, setBusy] = useState(false)
  const [, tick] = useState(0)

  useEffect(() => {
    if (!open) return
    const t = setInterval(() => tick((n) => n + 1), 5000)
    const close = () => setOpen(false)
    const t2 = setTimeout(() => window.addEventListener('pointerdown', close), 0)
    return () => {
      clearInterval(t)
      clearTimeout(t2)
      window.removeEventListener('pointerdown', close)
    }
  }, [open])

  const initial = (user.name || user.email).trim()[0]?.toUpperCase() ?? '?'
  const label =
    sync.state === 'syncing'
      ? 'Syncing…'
      : sync.state === 'offline'
        ? `Offline · ${sync.pending} change${sync.pending === 1 ? '' : 's'} waiting`
        : sync.state === 'error'
          ? `Sync problem: ${sync.error}`
          : sync.pending
            ? `${sync.pending} change${sync.pending === 1 ? '' : 's'} waiting`
            : `Synced ${ago(sync.lastSyncedAt)}`

  const run = async (fn: () => Promise<void>) => {
    setBusy(true)
    try {
      await fn()
    } catch (e) {
      alert((e as Error).message)
      setBusy(false)
    }
  }

  return (
    <div className="account">
      <button className={`avatar sync-${sync.state}`} onClick={() => setOpen((v) => !v)} aria-label={tr('Account')} title={label}>
        {initial}
      </button>
      {open && (
        <div className="menu account-menu" onPointerDown={(e) => e.stopPropagation()}>
          <div className="account-head">
            <span className="ah-avatar" aria-hidden>{initial}</span>
            <div className="ah-text">
              {user.name && <strong>{user.name}</strong>}
              <span>{user.email}</span>
              <span className={`sync-line sync-${sync.state}`}>{label}</span>
            </div>
          </div>
          <button onClick={() => syncNow()}>
            <MiSync /> <span>{tr('Sync now')}</span>
          </button>
          <button onClick={() => (setOpen(false), setConfirm('emailin'))}>
            <MiMail /> <span>{tr('Email to GutNotes…')}</span>
          </button>
          <button onClick={() => (setOpen(false), setConfirm('assistant'))}>
            <MiPlug /> <span>{tr('AI assistant connector…')}</span>
          </button>
          {!!settings?.length && <div className="menu-sep" role="separator" />}
          {settings?.map((it) => (
            <button key={it.label} onClick={() => (setOpen(false), it.onSelect())}>
              {it.icon} <span>{tr(it.label)}</span>
            </button>
          ))}
          <div className="menu-sep" role="separator" />
          <button onClick={() => (setOpen(false), setConfirm('signout'))}>
            <MiSignOut /> <span>{tr('Sign out…')}</span>
          </button>
          <button className="danger" onClick={() => (setOpen(false), setConfirm('delete'))}>
            <MiUserX /> <span>{tr('Delete account…')}</span>
          </button>
        </div>
      )}

      {confirm === 'emailin' && <EmailInDialog onClose={() => setConfirm(null)} />}
      {confirm === 'assistant' && <AssistantDialog onClose={() => setConfirm(null)} />}
      {confirm === 'signout' && (
        <Modal
          title={tr('Sign out')}
          onClose={() => setConfirm(null)}
          footer={
            <>
              <button className="btn" disabled={busy} onClick={() => run(() => signOut(true))}>
                {tr('Sign out everywhere')}
              </button>
              <button className="btn primary" disabled={busy} onClick={() => run(() => signOut())}>
                {tr('Sign out')}
              </button>
            </>
          }
        >
          <p>
            Your notebooks stay safe in your account and are removed from this device. “Sign out everywhere” also signs
            out your other devices.
          </p>
          {sync.pending > 0 && sync.state === 'offline' && (
            <p className="auth-error">You’re offline with {sync.pending} unsynced change(s). Signing out now will lose them.</p>
          )}
        </Modal>
      )}

      {confirm === 'delete' && (
        <Modal
          title={tr('Delete account?')}
          onClose={() => setConfirm(null)}
          footer={
            <>
              <button className="btn" onClick={() => setConfirm(null)}>
                {tr('Cancel')}
              </button>
              <button className="btn danger" disabled={busy} onClick={() => run(deleteAccount)}>
                {tr('Delete forever')}
              </button>
            </>
          }
        >
          <p>This permanently deletes {user.email} and every notebook in it, on all devices. It can’t be undone.</p>
        </Modal>
      )}
    </div>
  )
}
