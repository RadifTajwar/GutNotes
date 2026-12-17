import { useEffect, useState } from 'react'
import { api } from '../lib/api'
import { go } from '../lib/router'
import { syncNow } from '../lib/sync'
import { useAuth } from '../lib/auth'
import { Modal } from '../components/Modal'
import { t as tr } from '../lib/i18n'
import type { Notebook } from '../lib/types'
import { IconPlus } from '../components/Icons'
import { MiMail, MiSignOut, MiTrash, MiUserX } from '../components/MenuIcons'

type Role = 'owner' | 'admin' | 'editor' | 'viewer'
interface Team {
  id: string
  name: string
  role: Role
  members: { userId: string; name: string | null; email?: string; role: Role }[]
  notebooks: { token: string; title: string; cover?: string; ownerName: string; mine: boolean; canRemove: boolean }[]
  invites: { email: string; role: Role; expiresAt: string }[]
}
const RANK: Record<Role, number> = { viewer: 0, editor: 1, admin: 2, owner: 3 }
const ROLE_HELP: Record<Role, string> = {
  owner: 'Owner: everything, including deleting the team',
  admin: 'Admin: invite and remove people, change roles',
  editor: 'Editor: add notebooks and write in them',
  viewer: 'Viewer: open and comment, but not write',
}

/** Shared workspaces: members, roles, invitations and the notebooks everyone can open. */
export function TeamsView(props: { notebooks: Notebook[] }) {
  const auth = useAuth()
  const me = auth.status === 'signedIn' ? auth.user.id : ''
  const [teams, setTeams] = useState<Team[] | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [note, setNote] = useState<string | null>(null)
  const [newName, setNewName] = useState('')
  const [adding, setAdding] = useState<Team | null>(null)

  const load = () =>
    api<{ teams: Team[] }>('/teams')
      .then((r) => setTeams(r.teams))
      .catch((e) => setError(e.message))
  useEffect(() => void load(), [])

  const act = async (fn: () => Promise<unknown>, ok?: string) => {
    setError(null)
    setNote(null)
    try {
      await fn()
      if (ok) setNote(ok)
      await load()
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Something went wrong')
    }
  }

  if (!teams) return <p className="muted teams">{error ?? tr('Loading…')}</p>
  return (
    <div className="teams">
      <form
        className="team-new"
        onSubmit={(e) => {
          e.preventDefault()
          if (newName.trim()) void act(() => api('/teams', { method: 'POST', body: { name: newName.trim() } }).then(() => setNewName('')))
        }}
      >
        <input className="text-input" placeholder={tr('New team name')} aria-label={tr('New team name')} value={newName} onChange={(e) => setNewName(e.target.value)} maxLength={80} />
        <button className="btn primary" disabled={!newName.trim()}>
          <IconPlus width={18} height={18} />
          {tr('Create team')}
        </button>
      </form>
      {error && <p className="error">{error}</p>}
      {note && <p className="ai-note">{note}</p>}
      {!teams.length && <div className="empty"><p>{tr('Create a team to share notebooks with classmates or colleagues. Everyone you invite sees the team’s notebooks.')}</p></div>}
      {teams.map((t) => (
        <TeamCard key={t.id} team={t} me={me} act={act} onAdd={() => setAdding(t)} />
      ))}
      {adding && (
        <Modal title="Add a notebook to the team" onClose={() => setAdding(null)}>
          <p className="muted">{tr('Members can open it from the team. Editors can write in it; changes show up in your copy.')}</p>
          <div className="move-list">
            {props.notebooks
              .filter((n) => !n.trashedAt && !n.lock && n.kind !== 'document')
              .map((n) => (
                <button
                  key={n.id}
                  className="move-item"
                  onClick={() => {
                    const team = adding
                    setAdding(null)
                    void act(async () => {
                      await syncNow()
                      await api(`/teams/${team.id}/notebooks`, { method: 'POST', body: { notebookId: n.id } })
                    }, `Added “${n.title}” to ${team.name}.`)
                  }}
                >
                  <span className="swatch" style={{ background: n.cover }} /> {n.title}
                </button>
              ))}
          </div>
        </Modal>
      )}
    </div>
  )
}

function TeamCard(props: { team: Team; me: string; act: (fn: () => Promise<unknown>, ok?: string) => Promise<void>; onAdd: () => void }) {
  const { team: t, me, act } = props
  const [email, setEmail] = useState('')
  const [role, setRole] = useState<Role>('editor')
  const [link, setLink] = useState<string | null>(null)
  const admin = RANK[t.role] >= RANK.admin
  const roles: Role[] = t.role === 'owner' ? ['admin', 'editor', 'viewer'] : ['editor', 'viewer']
  const leave = () => void act(() => api(`/teams/${t.id}/members/${me}`, { method: 'DELETE' }))
  const del = () => window.confirm(`Delete “${t.name}” for everyone?`) && void act(() => api(`/teams/${t.id}`, { method: 'DELETE' }))
  const count = (n: number, one: string, many: string) => `${n} ${tr(n === 1 ? one : many)}`
  return (
    <section className="team-card">
      <div className="team-head">
        <span className="team-mark" aria-hidden>{(t.name.trim()[0] ?? 'T').toUpperCase()}</span>
        <div className="team-title">
          <h3>{t.name}</h3>
          <span className="team-sub">
            <span className={'role-pill ' + t.role}>{tr(t.role)}</span>
            {count(t.members.length, 'member', 'members')} · {count(t.notebooks.length, 'notebook', 'notebooks')}
          </span>
        </div>
        {t.role === 'owner' ? (
          <button className="icon-btn team-danger" title={tr('Delete team')} aria-label={tr('Delete team')} onClick={del}>
            <MiTrash />
          </button>
        ) : (
          <button className="icon-btn team-danger" title={tr('Leave')} aria-label={tr('Leave')} onClick={leave}>
            <MiSignOut />
          </button>
        )}
      </div>

      <div className="team-section-head">
        <h4>{tr('Notebooks')}</h4>
        {RANK[t.role] >= RANK.editor && (
          <button className="btn small team-add" onClick={props.onAdd}>
            <IconPlus width={16} height={16} />
            {tr('Add notebook')}
          </button>
        )}
      </div>
      {!t.notebooks.length ? (
        <button className="team-nb-empty" onClick={props.onAdd} disabled={RANK[t.role] < RANK.editor}>
          {tr('No notebooks yet.')} {RANK[t.role] >= RANK.editor && <span>{tr('Add one so everyone can open it.')}</span>}
        </button>
      ) : (
        <ul className="team-notebooks">
          {t.notebooks.map((n) => (
            <li key={n.token} className="team-nb">
              <button className="team-nb-open" onClick={() => go.shared(n.token)}>
                <span className="team-nb-cover" style={{ background: n.cover ?? '#1f6f62' }} aria-hidden>
                  <i />
                </span>
                <span className="team-nb-meta">
                  <strong title={n.title}>{n.title || 'Untitled'}</strong>
                  <span>{n.mine ? tr('Added by you') : n.ownerName}</span>
                </span>
              </button>
              {n.canRemove && (
                <button
                  className="team-nb-remove"
                  title={tr('Remove from team')}
                  aria-label={`${tr('Remove from team')}: ${n.title}`}
                  onClick={() => void act(() => api(`/teams/${t.id}/notebooks/${n.token}`, { method: 'DELETE' }))}
                >
                  <MiTrash width={16} height={16} />
                </button>
              )}
            </li>
          ))}
        </ul>
      )}

      <div className="team-section-head">
        <h4>{tr('Members')}</h4>
        <span className="team-count">{t.members.length}</span>
      </div>
      <div className="team-members">
        {t.members.map((m) => (
          <div key={m.userId} className="team-member">
            <span className="tm-avatar">{(m.name || m.email || '?')[0].toUpperCase()}</span>
            <span className="tm-name">
              <b>
                {m.name || m.email}
                {m.userId === me && <span className="muted"> ({tr('you')})</span>}
              </b>
              {m.email && m.name && <span className="tm-email">{m.email}</span>}
            </span>
            {admin && m.role !== 'owner' && m.userId !== me && (t.role === 'owner' || m.role !== 'admin') ? (
              <>
                <select className="mini-select" aria-label={`Role of ${m.name ?? m.email}`} value={m.role} onChange={(e) => void act(() => api(`/teams/${t.id}/members/${m.userId}`, { method: 'PATCH', body: { role: e.target.value } }))}>
                  {roles.map((r) => <option key={r} value={r}>{tr(r)}</option>)}
                </select>
                <button className="icon-btn tm-remove" title={tr('Remove')} aria-label={`Remove ${m.name ?? m.email}`} onClick={() => void act(() => api(`/teams/${t.id}/members/${m.userId}`, { method: 'DELETE' }))}>
                  <MiUserX width={18} height={18} />
                </button>
              </>
            ) : (
              <span className={'role-pill ' + m.role}>{tr(m.role)}</span>
            )}
          </div>
        ))}
      </div>

      {admin && (
        <>
          <div className="team-section-head">
            <h4>{tr('Invite people')}</h4>
          </div>
          <form
            className="team-invite"
            onSubmit={(e) => {
              e.preventDefault()
              const addr = email.trim()
              void act(async () => {
                const r = await api<{ link: string }>(`/teams/${t.id}/invites`, { method: 'POST', body: { email: addr, role } })
                setLink(r.link)
                setEmail('')
              }, `Invitation emailed to ${addr}.`)
            }}
          >
            <label className="team-invite-field">
              <MiMail />
              <input type="email" required placeholder={tr('Email address')} aria-label={tr('Email address')} value={email} onChange={(e) => setEmail(e.target.value)} />
            </label>
            <select className="mini-select" aria-label={tr('Role')} value={role} onChange={(e) => setRole(e.target.value as Role)}>
              {roles.map((r) => <option key={r} value={r}>{tr(r)}</option>)}
            </select>
            <button className="btn primary">{tr('Send invite')}</button>
          </form>
          <p className="muted tm-help">{tr(ROLE_HELP[role])}</p>
          {link && (
            <p className="muted tm-help">
              {tr('You can also send them this link:')} <button className="btn small" onClick={() => void navigator.clipboard?.writeText(link)}>{tr('Copy link')}</button>
            </p>
          )}
          {!!t.invites.length && (
            <div className="team-invites">
              {t.invites.map((i) => (
                <div key={i.email} className="team-member">
                  <span className="tm-avatar pending"><MiMail width={16} height={16} /></span>
                  <span className="tm-name">
                    <b>{i.email}</b>
                    <span className="tm-email">{tr('Invitation sent')}</span>
                  </span>
                  <span className={'role-pill ' + i.role}>{tr(i.role)}</span>
                  <button className="icon-btn tm-remove" title={tr('Cancel invitation')} aria-label={`Cancel invitation to ${i.email}`} onClick={() => void act(() => api(`/teams/${t.id}/invites/${encodeURIComponent(i.email)}`, { method: 'DELETE' }))}>
                    <MiUserX width={18} height={18} />
                  </button>
                </div>
              ))}
            </div>
          )}
        </>
      )}
    </section>
  )
}

/** Opened from an invitation email: joins the team, then shows it. */
const joining = new Map<string, Promise<unknown>>()

export function JoinTeam(props: { token: string }) {
  const [error, setError] = useState<string | null>(null)
  useEffect(() => {
    if (!joining.has(props.token)) joining.set(props.token, api('/teams/join', { method: 'POST', body: { token: props.token } }))
    joining
      .get(props.token)!
      .then(() => {
        sessionStorage.setItem('gutnotes.showTeams', '1')
        go.library()
      })
      .catch((e) => setError(e.message))
  }, [props.token])
  return (
    <div className="auth">
      <div className="auth-card">
        {error ? (
          <>
            <p className="auth-error">{error}</p>
            <button className="btn" onClick={() => go.library()}>{tr('Back to library')}</button>
          </>
        ) : (
          <p className="muted">{tr('Joining the team…')}</p>
        )}
      </div>
    </div>
  )
}
