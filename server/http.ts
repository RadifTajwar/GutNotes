import type { Context, MiddlewareHandler } from 'hono'
import { HTTPException } from 'hono/http-exception'
import { readSession, type Session } from './auth.js'
import { env } from './env.js'

export type AppEnv = { Variables: { session: Session & { id: string } } }

/** Best-effort client IP behind Vercel's proxy. */
export function clientIp(c: Context) {
  return c.req.header('x-real-ip') ?? c.req.header('x-forwarded-for')?.split(',')[0]?.trim() ?? 'local'
}

/**
 * CSRF defence for state-changing requests:
 * 1. The session cookie is SameSite=Lax, so other sites can't send it on POSTs.
 * 2. A custom header is required; browsers won't let another origin add it
 *    without a CORS preflight, and this API answers no preflights.
 * 3. If the browser sends Origin, it must be our own.
 * The assistant connector (/api/mcp) is exempt: it ignores cookies and
 * needs an access key instead, so a forged request has nothing to ride on.
 */
export const csrf: MiddlewareHandler = async (c, next) => {
  // The assistant connector is called by other apps with an access key, never with the session cookie.
  const keyAuthed = c.req.path === '/api/mcp' || c.req.path.startsWith('/api/mcp/')
  if (!keyAuthed && !['GET', 'HEAD', 'OPTIONS'].includes(c.req.method)) {
    if (c.req.header('x-gutnotes') !== '1') throw new HTTPException(403, { message: 'Missing CSRF header' })
    const origin = c.req.header('origin')
    if (origin && origin !== env.APP_ORIGIN && origin !== new URL(c.req.url).origin)
      throw new HTTPException(403, { message: 'Bad origin' })
  }
  await next()
}

export const requireAuth: MiddlewareHandler<AppEnv> = async (c, next) => {
  const s = await readSession(c)
  if (!s) throw new HTTPException(401, { message: 'Not signed in' })
  c.set('session', s)
  await next()
}
