import { Hono } from 'hono'
import { eq } from 'drizzle-orm'
import { z } from 'zod'
import { nanoid } from 'nanoid'
import {
  checkOtp,
  createSession,
  destroyAllSessions,
  destroySession,
  issueOtp,
  OTP_RESEND_COOLDOWN,
  rateLimit,
  readSession,
} from '../auth.js'
import { db, schema } from '../db/client.js'
import { kv } from '../kv.js'
import { otpMail, sendMail } from '../mailer.js'
import { clientIp, requireAuth, type AppEnv } from '../http.js'
import { json } from '../validate.js'

const email = z
  .string()
  .trim()
  .toLowerCase()
  .max(254)
  .pipe(z.email())

export const auth = new Hono<AppEnv>()

const publicUser = (u: typeof schema.users.$inferSelect) => ({ id: u.id, email: u.email, name: u.name })

/** Step 1: email a 6-digit code. Same response whether or not the account exists. */
auth.post('/otp/request', json(z.object({ email })), async (c) => {
  const { email } = c.req.valid('json')
  const ip = clientIp(c)
  const okIp = await rateLimit(`otp-ip:${ip}`, 20, 60 * 60)
  const okEmail = await rateLimit(`otp-email:${email}`, 5, 60 * 60)
  if (!okIp || !okEmail) return c.json({ error: 'Too many codes requested. Try again later.' }, 429)
  const cool = await rateLimit(`otp-cool:${email}`, 1, OTP_RESEND_COOLDOWN)
  if (!cool) return c.json({ error: `Wait a minute before asking for another code.` }, 429)

  const code = await issueOtp(email)
  try {
    await sendMail(otpMail(email, code))
  } catch (e) {
    console.error('sendMail failed', e)
    return c.json({ error: 'Could not send the email. Try again shortly.' }, 502)
  }
  return c.json({ ok: true, resendAfter: OTP_RESEND_COOLDOWN })
})

/** Step 2: check the code; creates the account on first sign-in. */
auth.post(
  '/otp/verify',
  json(
    z.object({
      email,
      code: z.string().trim().regex(/^\d{6}$/),
      name: z.string().trim().min(1).max(80).optional(),
    }),
  ),
  async (c) => {
    const { email, code, name } = c.req.valid('json')
    if (!(await rateLimit(`verify-ip:${clientIp(c)}`, 30, 15 * 60)))
      return c.json({ error: 'Too many attempts. Try again later.' }, 429)

    const result = await checkOtp(email, code)
    if (result === 'invalid') return c.json({ error: 'That code is not right.' }, 400)
    if (result === 'expired') return c.json({ error: 'That code has expired. Ask for a new one.' }, 400)
    if (result === 'locked') return c.json({ error: 'Too many wrong tries. Ask for a new code.' }, 400)

    const d = await db()
    const now = new Date()
    let [user] = await d.select().from(schema.users).where(eq(schema.users.email, email))
    let created = false
    if (!user) {
      ;[user] = await d
        .insert(schema.users)
        .values({ id: nanoid(16), email, name: name ?? null, lastLoginAt: now })
        .onConflictDoUpdate({ target: schema.users.email, set: { lastLoginAt: now } })
        .returning()
      created = true
    } else {
      ;[user] = await d
        .update(schema.users)
        .set({ lastLoginAt: now, ...(name && !user.name ? { name } : {}) })
        .where(eq(schema.users.id, user.id))
        .returning()
    }
    await createSession(c, user.id)
    return c.json({ user: publicUser(user), created })
  },
)

auth.get('/me', async (c) => {
  const s = await readSession(c)
  if (!s) return c.json({ user: null })
  const [user] = await (await db()).select().from(schema.users).where(eq(schema.users.id, s.userId))
  if (!user) return c.json({ user: null })
  return c.json({ user: publicUser(user) })
})

auth.patch('/me', requireAuth, json(z.object({ name: z.string().trim().min(1).max(80) })), async (c) => {
  const [user] = await (await db())
    .update(schema.users)
    .set({ name: c.req.valid('json').name })
    .where(eq(schema.users.id, c.get('session').userId))
    .returning()
  return c.json({ user: publicUser(user) })
})

auth.post('/logout', requireAuth, async (c) => {
  await destroySession(c, c.get('session'))
  return c.json({ ok: true })
})

auth.post('/logout-all', requireAuth, async (c) => {
  const s = c.get('session')
  await destroyAllSessions(s.userId)
  await destroySession(c, s)
  return c.json({ ok: true })
})

/** Permanently deletes the account and all synced notes (rows cascade). */
auth.delete('/me', requireAuth, async (c) => {
  const s = c.get('session')
  await (await db()).delete(schema.users).where(eq(schema.users.id, s.userId))
  await destroyAllSessions(s.userId)
  await destroySession(c, s)
  await kv().del(`otp:${s.userId}`)
  return c.json({ ok: true })
})
