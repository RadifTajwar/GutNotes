import { useCallback, useEffect, useState } from 'react'
import { Modal } from '../components/Modal'
import { api, ApiError } from '../lib/api'
import { useAuth } from '../lib/auth'
import { syncNow } from '../lib/sync'
import type { Notebook } from '../lib/types'

export interface Comment {
  id: string
  pageId: string
  x: number
  y: number
  parentId: string | null
  authorName: string
  mine: boolean
  text: string
  resolved: boolean
  createdAt: number
}

interface ShareInfo {
  token: string
  allowCopy: boolean
  allowComments: boolean
  allowEdit: boolean
  hasPasscode?: boolean
}

export const shareUrl = (token: string) => `${location.origin}${location.pathname}#/s/${token}`

/** Create, copy, adjust and turn off a notebook's view link. */
export function ShareDialog({ nb, onClose }: { nb: Notebook; onClose: () => void }) {
  const auth = useAuth()
  const [info, setInfo] = useState<ShareInfo | null>(null)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const [copied, setCopied] = useState(false)

  const [passDraft, setPassDraft] = useState<string | null>(null)
  const save = useCallback(
    async (patch: Partial<ShareInfo> & { passcode?: string | null } = {}) => {
      setBusy(true)
      setError('')
      try {
        // The server shares what it has, so upload local changes first.
        await syncNow()
        setInfo(await api<ShareInfo>('/share', { method: 'POST', body: { notebookId: nb.id, ...patch } }))
      } catch (e) {
        setError((e as ApiError).message)
      } finally {
        setBusy(false)
      }
    },
    [nb.id],
  )

  useEffect(() => {
    if (auth.status !== 'signedIn') return
    api<{ mine: (ShareInfo & { notebookId: string })[] }>('/share/mine')
      .then((r) => setInfo(r.mine.find((m) => m.notebookId === nb.id) ?? null))
      .catch(() => {})
  }, [auth.status, nb.id])

  const revoke = async () => {
    if (!info) return
    setBusy(true)
    try {
      await api(`/share/${info.token}`, { method: 'DELETE' })
      setInfo(null)
    } catch (e) {
      setError((e as ApiError).message)
    } finally {
      setBusy(false)
    }
  }

  const copy = async () => {
    if (!info) return
    await navigator.clipboard?.writeText(shareUrl(info.token)).catch(() => {})
    setCopied(true)
    setTimeout(() => setCopied(false), 1500)
  }

  return (
    <Modal title={`Share “${nb.title}”`} onClose={onClose} footer={<button className="btn" onClick={onClose}>Done</button>}>
      {auth.status !== 'signedIn' ? (
        <p>Sign in to share notebooks with a link.</p>
      ) : nb.lock ? (
        <p>Locked notebooks can't be shared. Remove the password first.</p>
      ) : !info ? (
        <>
          <p style={{ marginBottom: 12 }}>Anyone with the link can view this notebook, even without an account. You can turn the link off at any time.</p>
          <button className="btn primary" disabled={busy} onClick={() => void save()}>
            {busy ? 'Creating link…' : 'Create link'}
          </button>
        </>
      ) : (
        <>
          <div className="share-link">
            <input className="text-input" readOnly aria-label="Share link" value={shareUrl(info.token)} onFocus={(e) => e.target.select()} />
            <button className="btn primary" onClick={() => void copy()}>
              {copied ? 'Copied' : 'Copy'}
            </button>
          </div>
          <label className="opt-check">
            <input type="checkbox" checked={info.allowComments} disabled={busy} onChange={(e) => void save({ allowComments: e.target.checked })} />
            Viewers who are signed in can comment
          </label>
          <label className="opt-check">
            <input type="checkbox" checked={info.allowEdit} disabled={busy} onChange={(e) => void save({ allowEdit: e.target.checked })} />
            Viewers who are signed in can write on it with you
          </label>
          <label className="opt-check">
            <input type="checkbox" checked={info.allowCopy} disabled={busy} onChange={(e) => void save({ allowCopy: e.target.checked })} />
            Viewers can copy it to their own library
          </label>
          <div className="share-pass">
            <label className="opt-check">
              <input
                type="checkbox"
                checked={!!info.hasPasscode || passDraft !== null}
                disabled={busy}
                onChange={(e) => (e.target.checked ? setPassDraft('') : (setPassDraft(null), info.hasPasscode && void save({ passcode: null })))}
              />
              Ask for a passcode before opening
            </label>
            {passDraft !== null ? (
              <form
                className="share-pass-row"
                onSubmit={(e) => {
                  e.preventDefault()
                  if (passDraft.trim().length < 4) return
                  void save({ passcode: passDraft.trim() }).then(() => setPassDraft(null))
                }}
              >
                <input className="text-input" autoFocus autoComplete="off" aria-label="Passcode" placeholder="At least 4 characters" value={passDraft} onChange={(e) => setPassDraft(e.target.value)} />
                <button className="btn primary" disabled={busy || passDraft.trim().length < 4}>Set</button>
              </form>
            ) : info.hasPasscode ? (
              <p className="muted share-pass-row">
                Passcode is on. Send it separately from the link.{' '}
                <button className="link-btn" onClick={() => setPassDraft('')}>Change</button>
              </p>
            ) : null}
          </div>
          <p className="muted" style={{ margin: '10px 0' }}>Viewers see your latest synced changes when they open or refresh the link.</p>
          <button className="btn danger" disabled={busy} onClick={() => void revoke()}>
            Turn off link
          </button>
        </>
      )}
      {error && <p className="error-text">{error}</p>}
    </Modal>
  )
}

/** Comments for one notebook, owned by the signed-in user or reached through a share link. */
export function useComments(notebookId: string | undefined, token?: string) {
  const auth = useAuth()
  const [comments, setComments] = useState<Comment[]>([])
  const [canWrite, setCanWrite] = useState(false)
  const [isOwner, setIsOwner] = useState(false)
  const signedIn = auth.status === 'signedIn'
  const q = notebookId ? `notebookId=${encodeURIComponent(notebookId)}${token ? `&token=${encodeURIComponent(token)}` : ''}` : ''

  const refresh = useCallback(async () => {
    if (!q || (!token && !signedIn)) return
    try {
      const r = await api<{ comments: Comment[]; canWrite: boolean; isOwner: boolean }>(`/comments?${q}`)
      setComments(r.comments)
      setCanWrite(r.canWrite)
      setIsOwner(r.isOwner)
    } catch {
      /* offline, or the notebook isn't synced yet */
    }
  }, [q, token, signedIn])

  useEffect(() => {
    void refresh()
    const t = window.setInterval(() => document.visibilityState === 'visible' && void refresh(), 20_000)
    return () => window.clearInterval(t)
  }, [refresh])

  const add = async (c: { pageId: string; x: number; y: number; text: string; parentId?: string }) => {
    if (!token) await syncNow() // the page must exist on the server
    await api('/comments', { method: 'POST', body: { notebookId, token, ...c, x: Math.round(c.x), y: Math.round(c.y) } })
    await refresh()
  }
  const resolve = async (id: string, resolved: boolean) => {
    await api(`/comments/${id}`, { method: 'PATCH', body: { resolved } })
    await refresh()
  }
  const remove = async (id: string) => {
    await api(`/comments/${id}`, { method: 'DELETE' })
    await refresh()
  }
  return { comments, canWrite: canWrite && signedIn, isOwner, signedIn, add, resolve, remove, refresh }
}
export type CommentsApi = ReturnType<typeof useComments>

/** Numbered pins on one page; while placing, a click anywhere drops a new one. */
export function CommentPins(props: {
  pageId: string
  comments: Comment[]
  zoom: number
  placing: boolean
  active: string | null
  onPlace: (x: number, y: number) => void
  onOpen: (id: string) => void
}) {
  const roots = props.comments.filter((c) => !c.parentId && !c.resolved)
  const all = props.comments.filter((c) => !c.parentId)
  return (
    <>
      {props.placing && (
        <div
          className="comment-place"
          title="Click to place your comment"
          onPointerDown={(e) => {
            e.stopPropagation()
            e.preventDefault()
            const r = e.currentTarget.getBoundingClientRect()
            props.onPlace((e.clientX - r.left) / props.zoom, (e.clientY - r.top) / props.zoom)
          }}
        />
      )}
      {roots
        .filter((c) => c.pageId === props.pageId)
        .map((c) => (
          <button
            key={c.id}
            className={`comment-pin ${props.active === c.id ? 'on' : ''}`}
            style={{ left: c.x * props.zoom, top: c.y * props.zoom }}
            aria-label={`Comment by ${c.authorName}`}
            onPointerDown={(e) => e.stopPropagation()}
            onClick={() => props.onOpen(c.id)}
          >
            {all.indexOf(c) + 1}
          </button>
        ))}
    </>
  )
}

/** The side panel listing comment threads, with replies and resolve. */
export function CommentsPanel(props: {
  api: CommentsApi
  pageIds: string[]
  placing: boolean
  onPlace: () => void
  active: string | null
  onActive: (id: string | null) => void
  onJump: (pageId: string) => void
  onClose: () => void
}) {
  const { api: c } = props
  const { refresh } = c
  useEffect(() => void refresh(), [refresh])
  const [showResolved, setShowResolved] = useState(false)
  const [drafts, setDrafts] = useState<Record<string, string>>({})
  const [error, setError] = useState('')
  const roots = c.comments.filter((x) => !x.parentId)
  const order = (id: string) => props.pageIds.indexOf(id)
  const visible = roots.filter((x) => showResolved || !x.resolved).sort((a, b) => order(a.pageId) - order(b.pageId) || a.y - b.y)
  const run = (p: Promise<unknown>) => p.then(() => setError('')).catch((e: ApiError) => setError(e.message))

  return (
    <aside className="comments-panel" aria-label="Comments">
      <div className="cp-head">
        <strong>Comments</strong>
        <button className="btn small" onClick={props.onClose}>Close</button>
      </div>
      {c.canWrite ? (
        <button className={`btn ${props.placing ? 'primary' : ''}`} onClick={props.onPlace}>
          {props.placing ? 'Click on a page…' : 'Add comment'}
        </button>
      ) : (
        <p className="muted">{c.signedIn ? 'Comments are turned off for this notebook.' : 'Sign in to comment.'}</p>
      )}
      <label className="opt-check">
        <input type="checkbox" checked={showResolved} onChange={(e) => setShowResolved(e.target.checked)} /> Show resolved
      </label>
      {error && <p className="error-text">{error}</p>}
      {!visible.length && <p className="muted">No comments yet.</p>}
      {visible.map((root) => {
        const replies = c.comments.filter((x) => x.parentId === root.id)
        const n = roots.indexOf(root) + 1
        return (
          <div
            key={root.id}
            className={`cp-thread ${props.active === root.id ? 'on' : ''} ${root.resolved ? 'resolved' : ''}`}
            onClick={() => {
              props.onActive(root.id)
              props.onJump(root.pageId)
            }}
          >
            <div className="cp-meta">
              <span className="cp-num">{n}</span> Page {order(root.pageId) + 1}
              {root.resolved && <span className="muted"> · resolved</span>}
            </div>
            {[root, ...replies].map((m) => (
              <div key={m.id} className="cp-msg">
                <b>{m.authorName}</b> <span className="muted">{new Date(m.createdAt).toLocaleString()}</span>
                <p>{m.text}</p>
                {(m.mine || c.isOwner) && (
                  <button className="link-btn" onClick={(e) => (e.stopPropagation(), void run(c.remove(m.id)))}>
                    Delete
                  </button>
                )}
              </div>
            ))}
            {c.canWrite && (
              <div className="cp-reply" onClick={(e) => e.stopPropagation()}>
                <input
                  className="text-input"
                  placeholder="Reply…"
                  aria-label="Reply"
                  value={drafts[root.id] ?? ''}
                  onChange={(e) => setDrafts((d) => ({ ...d, [root.id]: e.target.value }))}
                  onKeyDown={(e) => {
                    const text = (drafts[root.id] ?? '').trim()
                    if (e.key !== 'Enter' || !text) return
                    setDrafts((d) => ({ ...d, [root.id]: '' }))
                    void run(c.add({ pageId: root.pageId, x: root.x, y: root.y, parentId: root.id, text }))
                  }}
                />
                {(root.mine || c.isOwner) && (
                  <button className="btn small" onClick={() => void run(c.resolve(root.id, !root.resolved))}>
                    {root.resolved ? 'Reopen' : 'Resolve'}
                  </button>
                )}
              </div>
            )}
          </div>
        )
      })}
    </aside>
  )
}

/** Asks for the text of a new comment. */
export function CommentPrompt({ onSubmit, onClose }: { onSubmit: (text: string) => void; onClose: () => void }) {
  const [text, setText] = useState('')
  const ok = text.trim().length > 0
  const submit = () => {
    if (!ok) return
    onSubmit(text.trim())
    onClose()
  }
  return (
    <Modal
      title="Add a comment"
      onClose={onClose}
      footer={
        <>
          <button className="btn" onClick={onClose}>Cancel</button>
          <button className="btn primary" disabled={!ok} onClick={submit}>Comment</button>
        </>
      }
    >
      <textarea
        className="text-input"
        aria-label="Comment"
        autoFocus
        rows={4}
        value={text}
        onChange={(e) => setText(e.target.value)}
        onKeyDown={(e) => e.key === 'Enter' && (e.metaKey || e.ctrlKey) && submit()}
      />
    </Modal>
  )
}

/** Other people's pointers on one page. */
export function LiveCursors({ pageId, live, zoom }: { pageId: string; live: import('../lib/live').Live; zoom: number }) {
  return (
    <>
      {Object.entries(live.cursors)
        .filter(([, c]) => c.pageId === pageId)
        .map(([id, c]) => {
          const peer = live.peers.find((p) => p.id === id)
          if (!peer) return null
          return (
            <div key={id} className="live-cursor" style={{ left: c.x * zoom, top: c.y * zoom, color: peer.color }}>
              <svg width="16" height="16" viewBox="0 0 16 16" aria-hidden="true">
                <path d="M1 1l5 14 2-6 6-2z" fill="currentColor" stroke="#fff" strokeWidth="1.2" />
              </svg>
              <span style={{ background: peer.color }}>{peer.name}</span>
            </div>
          )
        })}
    </>
  )
}

/** Small avatars of who else is in the notebook right now. */
export function LivePeers({ live }: { live: import('../lib/live').Live }) {
  if (!live.peers.length) return null
  return (
    <div className="live-peers" aria-label={`${live.peers.length} other ${live.peers.length === 1 ? 'person' : 'people'} here`}>
      {live.peers.slice(0, 5).map((p) => (
        <span key={p.id} title={`${p.name}${p.edit ? '' : ' (viewing)'}`} style={{ background: p.color }}>
          {p.name.trim()[0]?.toUpperCase() ?? '?'}
        </span>
      ))}
      {live.peers.length > 5 && <span className="more">+{live.peers.length - 5}</span>}
    </div>
  )
}
