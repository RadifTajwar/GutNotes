import { Hono } from 'hono'
import { and, eq, gt, lt } from 'drizzle-orm'
import { createHash, randomBytes } from 'node:crypto'
import { z } from 'zod'
import { nanoid } from 'nanoid'
import { db, schema } from '../db/client.js'
import { rateLimit } from '../auth.js'
import { env } from '../env.js'
import { sendMail } from '../mailer.js'
import { requireAuth, type AppEnv } from '../http.js'
import { json } from '../validate.js'
import { notebookOf } from './share.js'

/**
 * Teams: shared workspaces. Members have a role (owner, admin, editor, viewer). Notebooks are added
 * through an editable share link that only members are shown; viewers can open them but not draw.
 */
type Role = (typeof schema.TEAM_ROLES)[number]
const RANK: Record<Role, number> = { viewer: 0, editor: 1, admin: 2, owner: 3 }
const MAX_TEAMS = 20
const MAX_MEMBERS = 200
const INVITE_DAYS = 7

const hash = (s: string) => createHash('sha256').update(s).digest('hex')
const esc = (s: string) => s.replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`)

async function roleIn(teamId: string, userId: string): Promise<Role | null> {
  const [m] = await (await db())
    .select({ role: schema.teamMembers.role })
    .from(schema.teamMembers)
    .where(and(eq(schema.teamMembers.teamId, teamId), eq(schema.teamMembers.userId, userId)))
  return m?.role ?? null
}

export const teams = new Hono<AppEnv>()
teams.use(requireAuth)

/** My teams, with members, notebooks and (for admins) pending invites. */
teams.get('/', async (c) => {
  const userId = c.get('session').userId
  const d = await db()
  const mine = await d
    .select({ id: schema.teams.id, name: schema.teams.name, role: schema.teamMembers.role })
    .from(schema.teamMembers)
    .innerJoin(schema.teams, eq(schema.teams.id, schema.teamMembers.teamId))
    .where(eq(schema.teamMembers.userId, userId))
  const out = []
  for (const t of mine) {
    const members = await d
      .select({ userId: schema.users.id, name: schema.users.name, email: schema.users.email, role: schema.teamMembers.role })
      .from(schema.teamMembers)
      .innerJoin(schema.users, eq(schema.users.id, schema.teamMembers.userId))
      .where(eq(schema.teamMembers.teamId, t.id))
    const nbRows = await d
      .select({ token: schema.teamNotebooks.token, addedBy: schema.teamNotebooks.addedBy, ownerId: schema.shares.userId, notebookId: schema.shares.notebookId, revoked: schema.shares.revoked })
      .from(schema.teamNotebooks)
      .innerJoin(schema.shares, eq(schema.shares.token, schema.teamNotebooks.token))
      .where(eq(schema.teamNotebooks.teamId, t.id))
    const notebooks = []
    for (const n of nbRows) {
      if (n.revoked) continue
      const nb = await notebookOf(n.ownerId, n.notebookId)
      if (!nb || nb.trashedAt || nb.lock) continue
      notebooks.push({
        token: n.token,
        title: nb.title ?? 'Untitled',
        cover: nb.cover,
        ownerName: members.find((m) => m.userId === n.ownerId)?.name ?? 'Someone',
        mine: n.ownerId === userId,
        canRemove: n.addedBy === userId || RANK[t.role] >= RANK.admin,
      })
    }
    const invites =
      RANK[t.role] >= RANK.admin
        ? await d
            .select({ email: schema.teamInvites.email, role: schema.teamInvites.role, expiresAt: schema.teamInvites.expiresAt })
            .from(schema.teamInvites)
            .where(and(eq(schema.teamInvites.teamId, t.id), gt(schema.teamInvites.expiresAt, new Date())))
        : []
    // Emails are shown to admins only.
    out.push({ ...t, members: members.map((m) => ({ ...m, email: RANK[t.role] >= RANK.admin || m.userId === userId ? m.email : undefined })), notebooks, invites })
  }
  return c.json({ teams: out })
})

teams.post('/', json(z.object({ name: z.string().trim().min(1).max(80) })), async (c) => {
  const userId = c.get('session').userId
  const d = await db()
  const owned = await d.select({ id: schema.teams.id }).from(schema.teams).where(eq(schema.teams.ownerId, userId))
  if (owned.length >= MAX_TEAMS) return c.json({ error: `You can own up to ${MAX_TEAMS} teams` }, 400)
  const id = nanoid(16)
  await d.insert(schema.teams).values({ id, name: c.req.valid('json').name, ownerId: userId })
  await d.insert(schema.teamMembers).values({ teamId: id, userId, role: 'owner' })
  return c.json({ id })
})

teams.patch('/:id', json(z.object({ name: z.string().trim().min(1).max(80) })), async (c) => {
  const id = c.req.param('id')
  const role = await roleIn(id, c.get('session').userId)
  if (!role || RANK[role] < RANK.admin) return c.json({ error: 'Only team admins can rename the team' }, 403)
  await (await db()).update(schema.teams).set({ name: c.req.valid('json').name }).where(eq(schema.teams.id, id))
  return c.json({ ok: true })
})

teams.delete('/:id', async (c) => {
  const id = c.req.param('id')
  if ((await roleIn(id, c.get('session').userId)) !== 'owner') return c.json({ error: 'Only the owner can delete the team' }, 403)
  await (await db()).delete(schema.teams).where(eq(schema.teams.id, id))
  return c.json({ ok: true })
})

// ---------- members ----------

teams.post('/:id/invites', json(z.object({ email: z.string().trim().toLowerCase().email().max(254), role: z.enum(['admin', 'editor', 'viewer']) })), async (c) => {
  const id = c.req.param('id')
  const userId = c.get('session').userId
  const role = await roleIn(id, userId)
  if (!role || RANK[role] < RANK.admin) return c.json({ error: 'Only team admins can invite people' }, 403)
  const { email, role: newRole } = c.req.valid('json')
  if (newRole === 'admin' && role !== 'owner') return c.json({ error: 'Only the owner can invite admins' }, 403)
  if (!(await rateLimit(`invite:${userId}`, 50, 24 * 60 * 60))) return c.json({ error: 'Too many invitations today' }, 429)
  const d = await db()
  const [team] = await d.select().from(schema.teams).where(eq(schema.teams.id, id))
  const count = await d.select({ u: schema.teamMembers.userId }).from(schema.teamMembers).where(eq(schema.teamMembers.teamId, id))
  if (count.length >= MAX_MEMBERS) return c.json({ error: `A team can have up to ${MAX_MEMBERS} members` }, 400)
  const [existing] = await d
    .select({ u: schema.users.id })
    .from(schema.users)
    .innerJoin(schema.teamMembers, and(eq(schema.teamMembers.userId, schema.users.id), eq(schema.teamMembers.teamId, id)))
    .where(eq(schema.users.email, email))
  if (existing) return c.json({ error: 'That person is already in the team' }, 409)
  // One live invite per email: a new one replaces the old.
  await d.delete(schema.teamInvites).where(and(eq(schema.teamInvites.teamId, id), eq(schema.teamInvites.email, email)))
  await d.delete(schema.teamInvites).where(lt(schema.teamInvites.expiresAt, new Date()))
  const token = randomBytes(24).toString('base64url')
  await d.insert(schema.teamInvites).values({ tokenHash: hash(token), teamId: id, email, role: newRole, invitedBy: userId, expiresAt: new Date(Date.now() + INVITE_DAYS * 86_400_000) })
  const [me] = await d.select({ name: schema.users.name }).from(schema.users).where(eq(schema.users.id, userId))
  const link = `${env.APP_ORIGIN}/#/join/${token}`
  const who = me?.name || 'Someone'
  await sendMail({
    to: email,
    subject: `${who} invited you to “${team.name}” on GutNotes`,
    text: `${who} invited you to join the team “${team.name}” on GutNotes as ${newRole}.\n\nOpen this link to join (it works for ${INVITE_DAYS} days, signed in as ${email}):\n${link}\n`,
    html: `<p>${esc(who)} invited you to join the team <b>${esc(team.name)}</b> on GutNotes as ${newRole}.</p><p><a href="${esc(link)}">Join the team</a></p><p style="color:#888">The link works for ${INVITE_DAYS} days. Sign in as ${esc(email)} to accept.</p>`,
  })
  return c.json({ ok: true, link })
})

teams.delete('/:id/invites/:email', async (c) => {
  const id = c.req.param('id')
  const role = await roleIn(id, c.get('session').userId)
  if (!role || RANK[role] < RANK.admin) return c.json({ error: 'Only team admins can cancel invitations' }, 403)
  await (await db()).delete(schema.teamInvites).where(and(eq(schema.teamInvites.teamId, id), eq(schema.teamInvites.email, c.req.param('email').toLowerCase())))
  return c.json({ ok: true })
})

/** Accept an invitation. The signed-in account must have the invited email. */
teams.post('/join', json(z.object({ token: z.string().min(20).max(80) })), async (c) => {
  const userId = c.get('session').userId
  const d = await db()
  const [inv] = await d.select().from(schema.teamInvites).where(eq(schema.teamInvites.tokenHash, hash(c.req.valid('json').token)))
  if (!inv || inv.expiresAt < new Date()) return c.json({ error: 'This invitation has expired or was cancelled' }, 404)
  const [me] = await d.select({ email: schema.users.email }).from(schema.users).where(eq(schema.users.id, userId))
  if (me?.email.toLowerCase() !== inv.email) return c.json({ error: `This invitation is for ${inv.email}. Sign in with that email to accept it.` }, 403)
  await d.insert(schema.teamMembers).values({ teamId: inv.teamId, userId, role: inv.role }).onConflictDoNothing()
  await d.delete(schema.teamInvites).where(eq(schema.teamInvites.tokenHash, inv.tokenHash))
  const [team] = await d.select({ name: schema.teams.name }).from(schema.teams).where(eq(schema.teams.id, inv.teamId))
  return c.json({ teamId: inv.teamId, name: team?.name })
})

teams.patch('/:id/members/:userId', json(z.object({ role: z.enum(['admin', 'editor', 'viewer']) })), async (c) => {
  const id = c.req.param('id')
  const target = c.req.param('userId')
  const role = await roleIn(id, c.get('session').userId)
  const theirs = await roleIn(id, target)
  const next = c.req.valid('json').role
  if (!role || RANK[role] < RANK.admin || !theirs) return c.json({ error: 'Only team admins can change roles' }, 403)
  if (theirs === 'owner') return c.json({ error: 'The owner’s role can’t change' }, 400)
  if ((next === 'admin' || theirs === 'admin') && role !== 'owner') return c.json({ error: 'Only the owner can add or remove admins' }, 403)
  await (await db()).update(schema.teamMembers).set({ role: next }).where(and(eq(schema.teamMembers.teamId, id), eq(schema.teamMembers.userId, target)))
  return c.json({ ok: true })
})

/** Remove a member, or leave the team yourself. */
teams.delete('/:id/members/:userId', async (c) => {
  const id = c.req.param('id')
  const me = c.get('session').userId
  const target = c.req.param('userId')
  const role = await roleIn(id, me)
  const theirs = await roleIn(id, target)
  if (!role || !theirs) return c.json({ error: 'Not found' }, 404)
  if (theirs === 'owner') return c.json({ error: 'The owner can’t leave; delete the team instead' }, 400)
  if (target !== me && (RANK[role] < RANK.admin || (theirs === 'admin' && role !== 'owner'))) return c.json({ error: 'You can’t remove this member' }, 403)
  await (await db()).delete(schema.teamMembers).where(and(eq(schema.teamMembers.teamId, id), eq(schema.teamMembers.userId, target)))
  return c.json({ ok: true })
})

// ---------- notebooks ----------

teams.post('/:id/notebooks', json(z.object({ notebookId: z.string().min(1).max(64) })), async (c) => {
  const id = c.req.param('id')
  const userId = c.get('session').userId
  const role = await roleIn(id, userId)
  if (!role || RANK[role] < RANK.editor) return c.json({ error: 'Viewers can’t add notebooks' }, 403)
  const { notebookId } = c.req.valid('json')
  const nb = await notebookOf(userId, notebookId)
  if (!nb) return c.json({ error: 'Sync this notebook first, then add it' }, 404)
  if (nb.lock) return c.json({ error: 'Locked notebooks can’t be added to a team' }, 403)
  const d = await db()
  // A team gets its own editable link, separate from any public link.
  const token = randomBytes(18).toString('base64url')
  await d.insert(schema.shares).values({ token, userId, notebookId, allowCopy: true, allowComments: true, allowEdit: true })
  await d.insert(schema.teamNotebooks).values({ teamId: id, token, addedBy: userId })
  return c.json({ token })
})

teams.delete('/:id/notebooks/:token', async (c) => {
  const id = c.req.param('id')
  const userId = c.get('session').userId
  const token = c.req.param('token')
  const role = await roleIn(id, userId)
  const d = await db()
  const [row] = await d
    .select()
    .from(schema.teamNotebooks)
    .where(and(eq(schema.teamNotebooks.teamId, id), eq(schema.teamNotebooks.token, token)))
  if (!role || !row) return c.json({ error: 'Not found' }, 404)
  if (row.addedBy !== userId && RANK[role] < RANK.admin) return c.json({ error: 'Only the person who added it or an admin can remove it' }, 403)
  await d.update(schema.shares).set({ revoked: true }).where(eq(schema.shares.token, token))
  await d.delete(schema.teamNotebooks).where(and(eq(schema.teamNotebooks.teamId, id), eq(schema.teamNotebooks.token, token)))
  return c.json({ ok: true })
})
