import { useEffect, useRef, useState } from 'react'
import { api, ApiError } from '../lib/api'
import { initAuth, useAuth } from '../lib/auth'
import { shareFiles } from '../lib/filesync'
import { copySharedNotebook } from '../lib/importers'
import { renderPage } from '../lib/render'
import { go } from '../lib/router'
import { pageH, pageW, type Page } from '../lib/types'
import { IconBack, IconComment, Logo } from '../components/Icons'
import { CommentPins, CommentPrompt, CommentsPanel, useComments } from './Sharing'

interface SharedNotebook {
  notebook: { id: string; title: string; cover?: string }
  fileKeys: Record<string, string>
  pages: Page[]
  ownerName: string
  allowCopy: boolean
  allowComments: boolean
  isOwner: boolean
  signedIn: boolean
}

/** One page drawn to a canvas when it scrolls into view. */
function SharedPage({ page, width, children }: { page: Page; width: number; children?: React.ReactNode }) {
  const ref = useRef<HTMLCanvasElement>(null)
  const zoom = width / pageW(page)
  useEffect(() => {
    const el = ref.current
    if (!el) return
    let done = false
    const io = new IntersectionObserver(
      async ([e]) => {
        if (!e.isIntersecting || done) return
        done = true
        const c = await renderPage(page, zoom * (window.devicePixelRatio || 1))
        el.width = c.width
        el.height = c.height
        el.getContext('2d')!.drawImage(c, 0, 0)
      },
      { rootMargin: '400px' },
    )
    io.observe(el)
    return () => io.disconnect()
  }, [page, zoom])
  return (
    <div className="shared-page" data-page={page.id} style={{ width, height: pageH(page) * zoom }}>
      <canvas ref={ref} style={{ width: '100%', height: '100%' }} />
      {children}
    </div>
  )
}

/** Read-only view of a notebook opened from a share link. Works without an account. */
export function SharedView({ token }: { token: string }) {
  const auth = useAuth()
  const [data, setData] = useState<SharedNotebook | null>(null)
  const [error, setError] = useState('')
  const [width, setWidth] = useState(() => Math.min(900, window.innerWidth - 32))
  const [commentsOpen, setCommentsOpen] = useState(false)
  const [placing, setPlacing] = useState(false)
  const [active, setActive] = useState<string | null>(null)
  const [copying, setCopying] = useState(false)
  const [draftAt, setDraftAt] = useState<{ pageId: string; x: number; y: number } | null>(null)
  const comments = useComments(data?.notebook.id, token)

  useEffect(() => void initAuth(), [])
  useEffect(() => {
    api<SharedNotebook>(`/share/${encodeURIComponent(token)}`)
      .then(setData)
      .catch((e: ApiError) => setError(e.message))
  }, [token, auth.status])
  useEffect(() => (data ? shareFiles(token, data.fileKeys) : undefined), [token, data])
  useEffect(() => {
    const on = () => setWidth(Math.min(900, window.innerWidth - (commentsOpen ? 360 : 32)))
    on()
    window.addEventListener('resize', on)
    return () => window.removeEventListener('resize', on)
  }, [commentsOpen])

  const copy = async () => {
    if (!data) return
    setCopying(true)
    try {
      const nb = await copySharedNotebook(data.notebook.title, data.pages)
      go.notebook(nb.id)
    } catch (e) {
      setError(`Could not copy: ${(e as Error).message}`)
      setCopying(false)
    }
  }
  const jump = (pageId: string) => document.querySelector(`[data-page="${pageId}"]`)?.scrollIntoView({ behavior: 'smooth', block: 'start' })
  const openCount = comments.comments.filter((c) => !c.parentId && !c.resolved).length

  if (error && !data)
    return (
      <div className="shared-empty">
        <Logo width={40} height={40} />
        <h1>Can't open this notebook</h1>
        <p>{error}</p>
        <button className="btn primary" onClick={() => go.library()}>
          Go to GutNotes
        </button>
      </div>
    )
  if (!data) return <div className="splash" />

  const signedIn = auth.status === 'signedIn'
  return (
    <div className="shared">
      <header className="ed-header">
        <button className="icon-btn" aria-label="Back to library" onClick={() => go.library()}>
          <IconBack />
        </button>
        <div className="shared-title">
          <strong>{data.notebook.title}</strong>
          <span className="muted">Shared by {data.isOwner ? 'you' : data.ownerName} · view only</span>
        </div>
        <div className="spacer" />
        <button className={`icon-btn ${commentsOpen ? 'on' : ''}`} aria-label="Comments" onClick={() => (setCommentsOpen((v) => !v), setPlacing(false))}>
          <IconComment />
          {openCount > 0 && <span className="badge">{openCount}</span>}
        </button>
        {data.allowCopy && signedIn && !data.isOwner && (
          <button className="btn primary" disabled={copying} onClick={() => void copy()}>
            {copying ? 'Copying…' : 'Copy to my library'}
          </button>
        )}
        {!signedIn && (
          <button className="btn" onClick={() => go.library()}>
            Sign in
          </button>
        )}
      </header>
      {error && <p className="error-text" style={{ textAlign: 'center' }}>{error}</p>}
      <div className="shared-body">
        <div className="shared-pages">
          {data.pages.map((p) => (
            <SharedPage key={p.id} page={p} width={width}>
              <CommentPins
                pageId={p.id}
                comments={commentsOpen || placing ? comments.comments : []}
                zoom={width / pageW(p)}
                placing={placing}
                active={active}
                onOpen={(id) => (setActive(id), setCommentsOpen(true))}
                onPlace={(x, y) => {
                  setPlacing(false)
                  setDraftAt({ pageId: p.id, x, y })
                }}
              />
            </SharedPage>
          ))}
          {!data.pages.length && <p className="muted">This notebook has no pages yet.</p>}
        </div>
        {commentsOpen && (
          <CommentsPanel
            api={comments}
            pageIds={data.pages.map((p) => p.id)}
            placing={placing}
            onPlace={() => setPlacing((v) => !v)}
            active={active}
            onActive={setActive}
            onJump={jump}
            onClose={() => (setCommentsOpen(false), setPlacing(false))}
          />
        )}
      </div>
      {draftAt && (
        <CommentPrompt
          onClose={() => setDraftAt(null)}
          onSubmit={(text) => void comments.add({ ...draftAt, text }).catch((e: Error) => setError(e.message))}
        />
      )}
    </div>
  )
}
