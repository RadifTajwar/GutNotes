import { Hono } from 'hono'
import { and, asc, eq } from 'drizzle-orm'
import { randomBytes, timingSafeEqual } from 'node:crypto'
import { z } from 'zod'
import { nanoid } from 'nanoid'
import { db, schema } from '../db/client.js'
import { env } from '../env.js'
import { rateLimit } from '../auth.js'
import { requireAuth, type AppEnv } from '../http.js'
import { json } from '../validate.js'

// 32 letters and digits that can't be confused when read aloud; 256 % 32 == 0 keeps it unbiased.
const ALPHABET = 'abcdefghijkmnpqrstuvwxyz23456789'
const newToken = () => Array.from(randomBytes(12), (b) => ALPHABET[b % 32]).join('')
const address = (token: string) => `${token}@${env.INBOUND_DOMAIN}`

/** Email-in: each account gets a private address; emailed files become notebooks. */
export const inbox = new Hono<AppEnv>()

inbox.get('/address', requireAuth, async (c) => {
  if (!env.INBOUND_DOMAIN) return c.json({ enabled: false, address: null })
  const userId = c.get('session').userId
  const d = await db()
  const [row] = await d.select().from(schema.inboxAddresses).where(eq(schema.inboxAddresses.userId, userId))
  if (row) return c.json({ enabled: true, address: address(row.token) })
  const token = newToken()
  await d.insert(schema.inboxAddresses).values({ userId, token })
  return c.json({ enabled: true, address: address(token) })
})

/** A new address, so mail to the old one is ignored (e.g. if it leaked). */
inbox.post('/address/rotate', requireAuth, async (c) => {
  if (!env.INBOUND_DOMAIN) return c.json({ error: 'Email-in is not set up on this server' }, 503)
  const userId = c.get('session').userId
  const token = newToken()
  await (await db())
    .insert(schema.inboxAddresses)
    .values({ userId, token })
    .onConflictDoUpdate({ target: schema.inboxAddresses.userId, set: { token, createdAt: new Date() } })
  return c.json({ enabled: true, address: address(token) })
})

inbox.get('/', requireAuth, async (c) => {
  if (!env.INBOUND_DOMAIN) return c.json({ enabled: false, items: [] })
  const rows = await (await db())
    .select()
    .from(schema.inboxItems)
    .where(and(eq(schema.inboxItems.userId, c.get('session').userId), eq(schema.inboxItems.done, false)))
    .orderBy(asc(schema.inboxItems.createdAt))
    .limit(20)
  return c.json({
    enabled: true,
    items: rows.map((r) => ({ id: r.id, filename: r.filename, contentType: r.contentType, key: r.key, text: r.text, subject: r.subject, sender: r.sender })),
  })
})

inbox.post('/:id/done', requireAuth, async (c) => {
  await (await db())
    .update(schema.inboxItems)
    .set({ done: true })
    .where(and(eq(schema.inboxItems.id, c.req.param('id')), eq(schema.inboxItems.userId, c.get('session').userId)))
  return c.json({ ok: true })
})

function secretOk(given: string | undefined) {
  if (!env.INBOUND_SECRET || !given) return false
  const a = Buffer.from(given)
  const b = Buffer.from(env.INBOUND_SECRET)
  return a.length === b.length && timingSafeEqual(a, b)
}

/**
 * Called by the Cloudflare Email Worker (email-worker/) after it has saved
 * the attachments to R2 under inbox/<token>/. Never called by browsers.
 */
inbox.post(
  '/deliver',
  json(
    z.object({
      token: z.string().min(4).max(40),
      from: z.string().max(320).optional(),
      subject: z.string().max(500).optional(),
      text: z.string().max(100_000).optional(),
      files: z
        .array(z.object({ key: z.string().max(400), filename: z.string().min(1).max(200), contentType: z.string().max(120), size: z.number().int().nonnegative() }))
        .max(20),
    }),
  ),
  async (c) => {
    if (!secretOk(c.req.header('x-inbound-secret'))) return c.json({ error: 'Forbidden' }, 403)
    const body = c.req.valid('json')
    const d = await db()
    const [owner] = await d.select().from(schema.inboxAddresses).where(eq(schema.inboxAddresses.token, body.token.toLowerCase()))
    if (!owner) return c.json({ error: 'Unknown address' }, 404)
    if (!(await rateLimit(`inbox:${owner.userId}`, 50, 24 * 60 * 60))) return c.json({ error: 'Too many emails today' }, 429)
    const userId = owner.userId
    let count = 0
    for (const f of body.files) {
      if (!f.key.startsWith(`inbox/${owner.token}/`)) continue
      await d.insert(schema.files).values({ key: f.key, userId, contentType: f.contentType, size: f.size }).onConflictDoNothing()
      await d.insert(schema.inboxItems).values({ id: nanoid(16), userId, filename: f.filename, contentType: f.contentType, key: f.key, subject: body.subject, sender: body.from })
      count++
    }
    if (!count && body.text?.trim()) {
      await d.insert(schema.inboxItems).values({
        id: nanoid(16),
        userId,
        filename: `${(body.subject || 'Email').slice(0, 80)}.txt`,
        contentType: 'text/plain',
        text: body.text,
        subject: body.subject,
        sender: body.from,
      })
      count++
    }
    return c.json({ ok: true, count })
  },
)
