import { Hono, type Context } from 'hono'
import { and, asc, desc, eq, inArray, sql } from 'drizzle-orm'
import { createHash, createHmac, randomBytes, scryptSync, timingSafeEqual } from 'node:crypto'
import { env } from '../env.js'
import { z } from 'zod'
import { nanoid } from 'nanoid'
import { db, schema } from '../db/client.js'
import { rateLimit, readSession } from '../auth.js'
import { clientIp, requireAuth, type AppEnv } from '../http.js'
import { json } from '../validate.js'
import { signedGetUrl } from './files.js'

const TOKEN = /^[A-Za-z0-9_-]{16,64}$/
const MAX_PAGES = 2000

type Share = typeof schema.shares.$inferSelect

async function liveShare(token: string): Promise<Share | null> {
  if (!TOKEN.test(token)) return null
  const [row] = await (await db()).select().from(schema.shares).where(eq(schema.shares.token, token))
  return row && !row.revoked ? row : null
}

// ---------------- passcodes ----------------

export function hashPasscode(code: string) {
  const salt = randomBytes(16).toString('base64url')
  return `${salt}:${scryptSync(code, salt, 32).toString('base64url')}`
}

function checkPasscode(code: string, stored: string) {
  const [salt, hash] = stored.split(':')
  if (!salt || !hash) return false
  const a = scryptSync(code, salt, 32)
  const b = Buffer.from(hash, 'base64url')
  return a.length === b.length && timingSafeEqual(a, b)
}

/**
 * After the right passcode, the viewer gets this key and sends it back in the
 * X-Share-Unlock header. It is tied to the current passcode, so changing or
 * removing the passcode locks everyone out again.
 */
const unlockKey = (sh: Share) => createHmac('sha256', env.AUTH_SECRET).update(`share-unlock:${sh.token}:${sh.passcodeHash}`).digest('base64url')

/** True when this request may see the shared notebook: no passcode, the owner, or a valid unlock key. */
async function passcodeOk(c: Context, sh: Share) {
  if (!sh.passcodeHash) return true
  const s = await readSession(c)
  if (s?.userId === sh.userId) return true
  const got = c.req.header('x-share-unlock') ?? ''
  const want = unlockKey(sh)
  return got.length === want.length && timingSafeEqual(Buffer.from(got), Buffer.from(want))
}

/** A live share this request may open, or null (same "not found" either way, so tokens can't be probed). */
async function openShare(c: Context, token: string) {
  const sh = await liveShare(token)
  return sh && (await passcodeOk(c, sh)) ? sh : null
}

export async function notebookOf(userId: string, id: string) {
  const [row] = await (await db())
    .select()
    .from(schema.items)
    .where(and(eq(schema.items.userId, userId), eq(schema.items.id, id), eq(schema.items.kind, 'notebook')))
  if (!row || row.deleted || !row.data) return null
  return row.data as NotebookData
}

interface NotebookData {
  title?: string
  cover?: string
  pageIds?: string[]
  lock?: unknown
  trashedAt?: number
  recordings?: { fileId?: string }[]
}
type PageData = { pdf?: { fileId?: string }; bgFileId?: string }

async function sharedPages(ownerId: string, nb: NotebookData) {
  const ids = (nb.pageIds ?? []).slice(0, MAX_PAGES)
  if (!ids.length) return []
  const rows = await (await db())
    .select()
    .from(schema.items)
    .where(and(eq(schema.items.userId, ownerId), inArray(schema.items.id, ids), eq(schema.items.kind, 'page')))
  const byId = new Map(rows.filter((r) => !r.deleted && r.data).map((r) => [r.id, r.data as PageData]))
  return ids.map((id) => byId.get(id)).filter((p): p is PageData => !!p)
}

/** Cloud keys of the PDFs, templates and recordings this notebook uses, by local file id. */
async function sharedFileKeys(ownerId: string, nb: NotebookData, pages: PageData[]) {
  const [row] = await (await db())
    .select()
    .from(schema.items)
    .where(and(eq(schema.items.userId, ownerId), eq(schema.items.id, 'files'), eq(schema.items.kind, 'settings')))
  const all = (row?.data ?? {}) as Record<string, string>
  const used = new Set<string>()
  for (const p of pages) {
    if (p.pdf?.fileId) used.add(p.pdf.fileId)
    if (p.bgFileId) used.add(p.bgFileId)
  }
  for (const r of nb.recordings ?? []) if (r.fileId) used.add(r.fileId)
  const out: Record<string, string> = {}
  for (const id of used) if (typeof all[id] === 'string') out[id] = all[id]
  return out
}

/**
 * Who may read or write comments on a notebook: its owner, or anyone holding
 * a live share link for it that allows comments.
 */
async function commentAccess(c: Context, ownerId: string | undefined, notebookId: string, token: string | undefined) {
  const s = await readSession(c)
  if (token) {
    const sh = await openShare(c, token)
    if (!sh || sh.notebookId !== notebookId) return null
    return { ownerId: sh.userId, session: s, isOwner: s?.userId === sh.userId, canWrite: sh.allowComments || s?.userId === sh.userId }
  }
  if (!s || (ownerId && ownerId !== s.userId)) return null
  return { ownerId: s.userId, session: s, isOwner: true, canWrite: true }
}

/**
 * For a share link that belongs to teams: can this person edit through it?
 * null = not a team link (the link's own setting applies).
 */
export async function teamEditAllowed(token: string, userId: string | undefined): Promise<boolean | null> {
  const d = await db()
  const rows = await d.select({ teamId: schema.teamNotebooks.teamId }).from(schema.teamNotebooks).where(eq(schema.teamNotebooks.token, token))
  if (!rows.length) return null
  if (!userId) return false
  const ms = await d
    .select({ role: schema.teamMembers.role })
    .from(schema.teamMembers)
    .where(and(eq(schema.teamMembers.userId, userId), inArray(schema.teamMembers.teamId, rows.map((r) => r.teamId))))
  return ms.some((m) => m.role !== 'viewer')
}

export const share = new Hono<AppEnv>()

/** What the owner's apps see about a link: never the passcode hash. */
function publicShare(sh: Pick<Share, 'token' | 'userId' | 'notebookId' | 'allowCopy' | 'allowComments' | 'allowEdit' | 'passcodeHash'>) {
  const { passcodeHash, ...rest } = sh
  return { ...rest, hasPasscode: !!passcodeHash }
}

// ---------------- links (owner side) ----------------

share.post(
  '/',
  requireAuth,
  json(
    z.object({
      notebookId: z.string().min(1).max(64),
      allowCopy: z.boolean().optional(),
      allowComments: z.boolean().optional(),
      allowEdit: z.boolean().optional(),
      /** A new passcode, or null to remove it. Left out = unchanged. */
      passcode: z.string().trim().min(4).max(64).nullable().optional(),
    }),
  ),
  async (c) => {
    const userId = c.get('session').userId
    const { notebookId, allowCopy, allowComments, allowEdit, passcode } = c.req.valid('json')
    const pass = passcode === undefined ? {} : { passcodeHash: passcode === null ? null : hashPasscode(passcode) }
    const nb = await notebookOf(userId, notebookId)
    if (!nb) return c.json({ error: 'Sync this notebook first, then share it' }, 404)
    if (nb.lock) return c.json({ error: 'Locked notebooks cannot be shared' }, 403)
    const d = await db()
    const [cur] = await d
      .select()
      .from(schema.shares)
      .where(and(eq(schema.shares.userId, userId), eq(schema.shares.notebookId, notebookId), eq(schema.shares.revoked, false)))
    if (cur) {
      const next = {
        allowCopy: allowCopy ?? cur.allowCopy,
        allowComments: allowComments ?? cur.allowComments,
        allowEdit: allowEdit ?? cur.allowEdit,
      }
      await d.update(schema.shares).set({ ...next, ...pass }).where(eq(schema.shares.token, cur.token))
      return c.json(publicShare({ ...cur, ...next, ...pass }))
    }
    const row = {
      token: randomBytes(18).toString('base64url'),
      userId,
      notebookId,
      allowCopy: allowCopy ?? true,
      allowComments: allowComments ?? true,
      allowEdit: allowEdit ?? false,
      passcodeHash: pass.passcodeHash ?? null,
    }
    await d.insert(schema.shares).values(row)
    return c.json(publicShare(row))
  },
)

/** My live links, and links other people shared that I have opened. */
share.get('/mine', requireAuth, async (c) => {
  const userId = c.get('session').userId
  const d = await db()
  const mine = await d
    .select({
      token: schema.shares.token,
      notebookId: schema.shares.notebookId,
      allowCopy: schema.shares.allowCopy,
      allowComments: schema.shares.allowComments,
      allowEdit: schema.shares.allowEdit,
      passcodeHash: schema.shares.passcodeHash,
    })
    .from(schema.shares)
    .where(and(eq(schema.shares.userId, userId), eq(schema.shares.revoked, false)))
  const visited = await d
    .select({ token: schema.shares.token, ownerId: schema.shares.userId, notebookId: schema.shares.notebookId, visitedAt: schema.shareVisits.visitedAt, ownerName: schema.users.name })
    .from(schema.shareVisits)
    .innerJoin(schema.shares, eq(schema.shares.token, schema.shareVisits.token))
    .innerJoin(schema.users, eq(schema.users.id, schema.shares.userId))
    .where(and(eq(schema.shareVisits.userId, userId), eq(schema.shares.revoked, false)))
    .orderBy(desc(schema.shareVisits.visitedAt))
  const withMe = []
  for (const v of visited) {
    const nb = await notebookOf(v.ownerId, v.notebookId)
    if (nb && !nb.trashedAt) withMe.push({ token: v.token, title: nb.title ?? 'Untitled', ownerName: v.ownerName ?? 'Someone', visitedAt: v.visitedAt })
  }
  return c.json({ mine: mine.map(({ passcodeHash, ...m }) => ({ ...m, hasPasscode: !!passcodeHash })), withMe })
})

share.delete('/:token', requireAuth, async (c) => {
  const userId = c.get('session').userId
  const token = c.req.param('token')
  const d = await db()
  const [row] = await d.select().from(schema.shares).where(eq(schema.shares.token, token))
  if (!row || row.userId !== userId) return c.json({ error: 'Not found' }, 404)
  await d.update(schema.shares).set({ revoked: true }).where(eq(schema.shares.token, token))
  return c.json({ ok: true })
})

/** Take a shared notebook off my "Shared with me" list. */
share.delete('/:token/visit', requireAuth, async (c) => {
  const userId = c.get('session').userId
  await (await db())
    .delete(schema.shareVisits)
    .where(and(eq(schema.shareVisits.userId, userId), eq(schema.shareVisits.token, c.req.param('token'))))
  return c.json({ ok: true })
})

// ---------------- viewing (anyone with the link) ----------------

/** Enter a link's passcode; returns the key to send as X-Share-Unlock. */
share.post('/:token/unlock', json(z.object({ passcode: z.string().max(64) })), async (c) => {
  const sh = await liveShare(c.req.param('token'))
  if (!sh) return c.json({ error: 'This link was turned off or never existed' }, 404)
  if (!sh.passcodeHash) return c.json({ unlock: '' })
  // Slow down guessing: per link and per address.
  const ok = (await rateLimit(`share-pass:${sh.token}`, 30, 15 * 60)) && (await rateLimit(`share-pass-ip:${clientIp(c)}`, 60, 15 * 60))
  if (!ok) return c.json({ error: 'Too many tries. Wait a few minutes and try again.' }, 429)
  if (!checkPasscode(c.req.valid('json').passcode.trim(), sh.passcodeHash)) return c.json({ error: 'That passcode is not right' }, 403)
  return c.json({ unlock: unlockKey(sh) })
})

share.get('/:token', async (c) => {
  const sh = await liveShare(c.req.param('token'))
  if (!sh) return c.json({ error: 'This link was turned off or never existed' }, 404)
  if (!(await passcodeOk(c, sh))) return c.json({ error: 'This notebook needs a passcode', needPasscode: true }, 401)
  const nb = await notebookOf(sh.userId, sh.notebookId)
  if (!nb || nb.trashedAt || nb.lock) return c.json({ error: 'This notebook is no longer shared' }, 404)
  const d = await db()
  const pages = await sharedPages(sh.userId, nb)
  const [owner] = await d.select({ name: schema.users.name }).from(schema.users).where(eq(schema.users.id, sh.userId))

  const s = await readSession(c)
  if (s && s.userId !== sh.userId) {
    await d
      .insert(schema.shareVisits)
      .values({ userId: s.userId, token: sh.token })
      .onConflictDoUpdate({ target: [schema.shareVisits.userId, schema.shareVisits.token], set: { visitedAt: new Date() } })
  }
  // Never hand out the lock or other private fields; the viewer only needs these.
  return c.json({
    notebook: { id: sh.notebookId, title: nb.title ?? 'Untitled', cover: nb.cover },
    fileKeys: await sharedFileKeys(sh.userId, nb, pages),
    pages,
    ownerName: owner?.name ?? 'Someone',
    allowCopy: sh.allowCopy,
    allowComments: sh.allowComments,
    allowEdit: sh.allowEdit && (await teamEditAllowed(sh.token, s?.userId)) !== false,
    live: !!(env.REALTIME_URL && env.REALTIME_SECRET),
    isOwner: s?.userId === sh.userId,
    signedIn: !!s,
  })
})

/** A short-lived download link for a PDF or template used by the shared notebook. */
share.get('/:token/file', async (c) => {
  const sh = await openShare(c, c.req.param('token'))
  if (!sh) return c.json({ error: 'Not found' }, 404)
  const key = c.req.query('key') ?? ''
  const nb = await notebookOf(sh.userId, sh.notebookId)
  if (!nb || nb.lock || nb.trashedAt) return c.json({ error: 'Not found' }, 404)
  const keys = await sharedFileKeys(sh.userId, nb, await sharedPages(sh.userId, nb))
  if (!Object.values(keys).includes(key)) return c.json({ error: 'Not found' }, 404)
  const url = await signedGetUrl(sh.userId, key)
  if (!url) return c.json({ error: 'Not found' }, 404)
  return c.json({ url })
})

// ---------------- editing together ----------------

const point = z.tuple([z.number(), z.number(), z.number()])
const strokeIn = z.object({
  id: z.string().min(1).max(64).regex(/^[\w-]+$/),
  tool: z.enum(['pen', 'highlighter']),
  color: z.string().max(32),
  size: z.number().min(0.5).max(80),
  pressure: z.boolean(),
  points: z.array(point).min(1).max(5000),
  t: z.number().optional(),
})

/**
 * Someone with an edit link adds or erases ink. The change is merged into the
 * owner's page on the server (the same merge as sync), so it reaches the
 * owner's devices on their next pull even if they're offline now.
 */
share.post(
  '/:token/edit',
  requireAuth,
  json(z.object({ pageId: z.string().min(1).max(64), add: z.array(strokeIn).max(50).default([]), remove: z.array(z.string().max(64)).max(200).default([]) })),
  async (c) => {
    const sh = await openShare(c, c.req.param('token'))
    if (!sh || !sh.allowEdit) return c.json({ error: 'This link does not allow editing' }, 403)
    if ((await teamEditAllowed(sh.token, c.get('session').userId)) === false) return c.json({ error: 'Your role in this team can view but not edit' }, 403)
    const { pageId, add, remove } = c.req.valid('json')
    const nb = await notebookOf(sh.userId, sh.notebookId)
    if (!nb || nb.lock || nb.trashedAt || !(nb.pageIds ?? []).includes(pageId)) return c.json({ error: 'Page not found' }, 404)
    let ok = false
    await (await db()).transaction(async (tx) => {
      await tx.execute(sql`select pg_advisory_xact_lock(hashtext(${sh.userId}))`)
      const [row] = await tx
        .select()
        .from(schema.items)
        .where(and(eq(schema.items.userId, sh.userId), eq(schema.items.id, pageId), eq(schema.items.kind, 'page')))
      if (!row || row.deleted || !row.data) return
      const data = row.data as { strokes?: { id: string }[]; removedStrokeIds?: string[] }
      const gone = new Set(remove)
      const have = new Set((data.strokes ?? []).map((s) => s.id))
      const strokes = [...(data.strokes ?? []).filter((s) => !gone.has(s.id)), ...add.filter((s) => !have.has(s.id) && !gone.has(s.id))]
      const removed = [...new Set([...(data.removedStrokeIds ?? []), ...remove])]
      await tx
        .update(schema.items)
        .set({ data: { ...data, strokes, removedStrokeIds: removed }, updatedAt: Math.max(Date.now(), row.updatedAt + 1), seq: sql`nextval('item_seq')` })
        .where(and(eq(schema.items.userId, sh.userId), eq(schema.items.id, pageId)))
      ok = true
    })
    if (!ok) return c.json({ error: 'Page not found' }, 404)
    return c.json({ ok: true })
  },
)

/**
 * A short-lived signed ticket to join a notebook's live room on the relay
 * (realtime-worker/). The owner gets one for any shared notebook; others need
 * a live share link.
 */
export const live = new Hono<AppEnv>()
live.post('/ticket', json(z.object({ notebookId: z.string().min(1).max(64), token: z.string().max(64).optional() })), async (c) => {
  if (!env.REALTIME_URL || !env.REALTIME_SECRET) return c.json({ enabled: false })
  const { notebookId, token } = c.req.valid('json')
  const s = await readSession(c)
  let ownerId: string
  let canEdit = false
  if (token) {
    const sh = await openShare(c, token)
    if (!sh || sh.notebookId !== notebookId) return c.json({ error: 'Not found' }, 404)
    ownerId = sh.userId
    canEdit = sh.allowEdit && !!s && (await teamEditAllowed(sh.token, s.userId)) !== false
  } else {
    if (!s) return c.json({ error: 'Not signed in' }, 401)
    const d = await db()
    const [sh] = await d
      .select()
      .from(schema.shares)
      .where(and(eq(schema.shares.userId, s.userId), eq(schema.shares.notebookId, notebookId), eq(schema.shares.revoked, false)))
    if (!sh) return c.json({ enabled: false }) // not shared: nobody else to see
    ownerId = s.userId
    canEdit = true
  }
  let name = 'Guest'
  if (s) {
    const [me] = await (await db()).select({ name: schema.users.name, email: schema.users.email }).from(schema.users).where(eq(schema.users.id, s.userId))
    name = me?.name || me?.email.split('@')[0] || 'Someone'
  }
  const room = createHash('sha256').update(`${ownerId}:${notebookId}`).digest('hex').slice(0, 32)
  const body = Buffer.from(JSON.stringify({ room, name, uid: s?.userId ?? `guest-${randomBytes(4).toString('hex')}`, edit: canEdit, exp: Date.now() + 2 * 60 * 1000 })).toString('base64url')
  const sig = createHmac('sha256', env.REALTIME_SECRET).update(body).digest('base64url')
  return c.json({ enabled: true, url: `${env.REALTIME_URL.replace(/\/$/, '')}/room/${room}`, ticket: `${body}.${sig}` })
})

// ---------------- comments ----------------

const commentQuery = z.object({ notebookId: z.string().min(1).max(64), token: z.string().max(64).optional() })

export const comments = new Hono<AppEnv>()

comments.get('/', async (c) => {
  const q = commentQuery.safeParse(c.req.query())
  if (!q.success) return c.json({ error: 'Invalid request' }, 400)
  const acc = await commentAccess(c, undefined, q.data.notebookId, q.data.token)
  if (!acc) return c.json({ error: 'Not found' }, 404)
  const rows = await (await db())
    .select()
    .from(schema.comments)
    .where(and(eq(schema.comments.ownerId, acc.ownerId), eq(schema.comments.notebookId, q.data.notebookId)))
    .orderBy(asc(schema.comments.createdAt))
  return c.json({
    comments: rows.map((r) => ({
      id: r.id,
      pageId: r.pageId,
      x: r.x,
      y: r.y,
      parentId: r.parentId,
      authorName: r.authorName,
      mine: r.authorId === acc.session?.userId,
      text: r.text,
      resolved: r.resolved,
      createdAt: r.createdAt,
    })),
    canWrite: acc.canWrite && !!acc.session,
    isOwner: acc.isOwner,
  })
})

comments.post(
  '/',
  requireAuth,
  json(
    z.object({
      notebookId: z.string().min(1).max(64),
      token: z.string().max(64).optional(),
      pageId: z.string().min(1).max(64),
      x: z.number().int().min(0).max(100000),
      y: z.number().int().min(0).max(100000),
      parentId: z.string().max(64).optional(),
      text: z.string().trim().min(1).max(4000),
    }),
  ),
  async (c) => {
    const body = c.req.valid('json')
    const acc = await commentAccess(c, undefined, body.notebookId, body.token)
    if (!acc || !acc.canWrite) return c.json({ error: 'Comments are off for this notebook' }, 403)
    const nb = await notebookOf(acc.ownerId, body.notebookId)
    if (!nb || !(nb.pageIds ?? []).includes(body.pageId)) return c.json({ error: 'Page not found' }, 404)
    const d = await db()
    if (body.parentId) {
      const [p] = await d.select().from(schema.comments).where(eq(schema.comments.id, body.parentId))
      if (!p || p.ownerId !== acc.ownerId || p.notebookId !== body.notebookId) return c.json({ error: 'Comment not found' }, 404)
    }
    const userId = c.get('session').userId
    const [me] = await d.select({ name: schema.users.name, email: schema.users.email }).from(schema.users).where(eq(schema.users.id, userId))
    const row = {
      id: nanoid(16),
      ownerId: acc.ownerId,
      notebookId: body.notebookId,
      pageId: body.pageId,
      x: body.x,
      y: body.y,
      parentId: body.parentId ?? null,
      authorId: userId,
      authorName: me?.name || me?.email.split('@')[0] || 'Someone',
      text: body.text,
      createdAt: Date.now(),
    }
    await d.insert(schema.comments).values(row)
    return c.json({ id: row.id, authorName: row.authorName, createdAt: row.createdAt })
  },
)

/** Resolve or reopen a thread: the notebook owner or the comment's author. */
comments.patch('/:id', requireAuth, json(z.object({ resolved: z.boolean() })), async (c) => {
  const userId = c.get('session').userId
  const d = await db()
  const [row] = await d.select().from(schema.comments).where(eq(schema.comments.id, c.req.param('id')))
  if (!row || (row.ownerId !== userId && row.authorId !== userId)) return c.json({ error: 'Not found' }, 404)
  await d.update(schema.comments).set({ resolved: c.req.valid('json').resolved }).where(eq(schema.comments.id, row.id))
  return c.json({ ok: true })
})

/** Delete a comment (and its replies): the notebook owner or the comment's author. */
comments.delete('/:id', requireAuth, async (c) => {
  const userId = c.get('session').userId
  const d = await db()
  const [row] = await d.select().from(schema.comments).where(eq(schema.comments.id, c.req.param('id')))
  if (!row || (row.ownerId !== userId && row.authorId !== userId)) return c.json({ error: 'Not found' }, 404)
  await d.delete(schema.comments).where(eq(schema.comments.parentId, row.id))
  await d.delete(schema.comments).where(eq(schema.comments.id, row.id))
  return c.json({ ok: true })
})
