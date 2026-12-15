import { Hono } from 'hono'
import { HTTPException } from 'hono/http-exception'
import { secureHeaders } from 'hono/secure-headers'
import { bodyLimit } from 'hono/body-limit'
import { csrf, type AppEnv } from './http.js'
import { auth } from './routes/auth.js'
import { sync } from './routes/sync.js'
import { files } from './routes/files.js'
import { comments, live, share } from './routes/share.js'
import { inbox } from './routes/inbox.js'
import { ai } from './routes/ai.js'
import { teams } from './routes/teams.js'
import { connectKeys, mcp } from './routes/mcp.js'

export const app = new Hono<AppEnv>().basePath('/api')

app.use(secureHeaders())
app.use(async (c, next) => {
  await next()
  c.header('Cache-Control', 'no-store')
})
app.use(bodyLimit({ maxSize: 4 * 1024 * 1024, onError: (c) => c.json({ error: 'Request too large' }, 413) }))
app.use(csrf)

app.get('/health', (c) => c.json({ ok: true }))
app.route('/auth', auth)
app.route('/sync', sync)
app.route('/files', files)
app.route('/share', share)
app.route('/comments', comments)
app.route('/inbox', inbox)
app.route('/live', live)
app.route('/ai', ai)
app.route('/teams', teams)
app.route('/connect-keys', connectKeys)
app.route('/mcp', mcp)

app.notFound((c) => c.json({ error: 'Not found' }, 404))
app.onError((err, c) => {
  if (err instanceof HTTPException) return c.json({ error: err.message }, err.status)
  console.error(err)
  return c.json({ error: 'Something went wrong' }, 500)
})
