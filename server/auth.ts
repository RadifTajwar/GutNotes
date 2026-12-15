import { createHash, createHmac, randomBytes, randomInt, timingSafeEqual } from 'node:crypto'
import type { Context } from 'hono'
import { deleteCookie, getCookie, setCookie } from 'hono/cookie'
import { env, isProd } from './env.js'
import { kv } from './kv.js'

export const OTP_TTL = 10 * 60
export const OTP_MAX_ATTEMPTS = 5
export const OTP_RESEND_COOLDOWN = 60
export const SESSION_TTL = 30 * 24 * 60 * 60
/** Sessions are re-extended at most this often, to save Redis writes. */
const SESSION_REFRESH = 24 * 60 * 60

export const COOKIE = isProd ? '__Host-gn_session' : 'gn_session'

const sha256 = (s: string) => createHash('sha256').update(s).digest('hex')

// ---------------- one-time codes ----------------

interface OtpRecord {
  hash: string
  attempts: number
}

const otpHash = (email: string, code: string) =>
  createHmac('sha256', env.AUTH_SECRET).update(`${email}:${code}`).digest('hex')

export async function issueOtp(email: string) {
  const code = randomInt(0, 1_000_000).toString().padStart(6, '0')
  await kv().set(`otp:${email}`, { hash: otpHash(email, code), attempts: 0 } satisfies OtpRecord, OTP_TTL)
  return code
}

export type OtpResult = 'ok' | 'invalid' | 'expired' | 'locked'

export async function checkOtp(email: string, code: string): Promise<OtpResult> {
  const key = `otp:${email}`
  const rec = await kv().get<OtpRecord>(key)
  if (!rec) return 'expired'
  if (rec.attempts >= OTP_MAX_ATTEMPTS) {
    await kv().del(key)
    return 'locked'
  }
  const a = Buffer.from(rec.hash, 'hex')
  const b = Buffer.from(otpHash(email, code), 'hex')
  if (a.length === b.length && timingSafeEqual(a, b)) {
    await kv().del(key) // single use
    return 'ok'
  }
  const attempts = rec.attempts + 1
  if (attempts >= OTP_MAX_ATTEMPTS) {
    await kv().del(key)
    return 'locked'
  }
  // Keep the remaining lifetime roughly intact; worst case it is extended once per attempt.
  await kv().set(key, { ...rec, attempts }, OTP_TTL)
  return 'invalid'
}

// ---------------- rate limiting ----------------

/** Fixed-window limiter. Returns true when the call is allowed. */
export async function rateLimit(bucket: string, limit: number, windowSeconds: number) {
  const n = await kv().incr(`rl:${bucket}`, windowSeconds)
  return n <= limit
}

// ---------------- sessions ----------------

export interface Session {
  userId: string
  createdAt: number
  refreshedAt: number
  userAgent: string
}

/** Redis keys hold a hash of the token, so a Redis leak doesn't hand out live sessions. */
const sessKey = (tokenHash: string) => `sess:${tokenHash}`
const userSessKey = (userId: string) => `usess:${userId}`

export async function createSession(c: Context, userId: string) {
  const token = randomBytes(32).toString('base64url')
  const h = sha256(token)
  const now = Date.now()
  const s: Session = {
    userId,
    createdAt: now,
    refreshedAt: now,
    userAgent: (c.req.header('user-agent') ?? '').slice(0, 200),
  }
  await kv().set(sessKey(h), s, SESSION_TTL)
  await kv().sadd(userSessKey(userId), h)
  await kv().expire(userSessKey(userId), SESSION_TTL)
  setCookie(c, COOKIE, token, {
    httpOnly: true,
    secure: isProd,
    sameSite: 'Lax',
    path: '/',
    maxAge: SESSION_TTL,
  })
}

export async function readSession(c: Context): Promise<(Session & { id: string }) | null> {
  const token = getCookie(c, COOKIE)
  if (!token || token.length > 100) return null
  const h = sha256(token)
  const s = await kv().get<Session>(sessKey(h))
  if (!s) return null
  // Sliding expiry: active users stay signed in.
  if (Date.now() - s.refreshedAt > SESSION_REFRESH * 1000) {
    const next = { ...s, refreshedAt: Date.now() }
    await kv().set(sessKey(h), next, SESSION_TTL)
    await kv().expire(userSessKey(s.userId), SESSION_TTL)
    setCookie(c, COOKIE, token, { httpOnly: true, secure: isProd, sameSite: 'Lax', path: '/', maxAge: SESSION_TTL })
    return { ...next, id: h }
  }
  return { ...s, id: h }
}

export async function destroySession(c: Context, s: { id: string; userId: string }) {
  await kv().del(sessKey(s.id))
  await kv().srem(userSessKey(s.userId), s.id)
  deleteCookie(c, COOKIE, { path: '/', secure: isProd })
}

export async function destroyAllSessions(userId: string) {
  const ids = await kv().smembers(userSessKey(userId))
  await kv().del(...ids.map(sessKey), userSessKey(userId))
}
