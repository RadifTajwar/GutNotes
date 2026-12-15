import { test } from 'node:test'
import assert from 'node:assert/strict'
import { app } from '../server/app.js'
import { outbox } from '../server/mailer.js'
import { kv } from '../server/kv.js'

const H = { 'content-type': 'application/json', 'x-gutnotes': '1' }

class Client {
  cookie = ''
  async req(method: string, path: string, body?: unknown, headers: Record<string, string> = H) {
    const res = await app.request(path, {
      method,
      headers: { ...headers, ...(this.cookie ? { cookie: this.cookie } : {}), 'x-real-ip': '10.0.0.1' },
      body: body === undefined ? undefined : JSON.stringify(body),
    })
    const set = res.headers.get('set-cookie')
    if (set) this.cookie = set.split(';')[0].endsWith('=') ? '' : set.split(';')[0]
    return { status: res.status, body: (await res.json()) as any }
  }
  async login(email: string, name?: string) {
    const r = await this.req('POST', '/api/auth/otp/request', { email })
    assert.equal(r.status, 200, JSON.stringify(r.body))
    const code = outbox.at(-1)!.text.match(/\d{6}/)![0]
    return this.req('POST', '/api/auth/otp/verify', { email, code, name })
  }
}

test('sign up with OTP, session, logout', async () => {
  const c = new Client()
  assert.equal((await c.req('GET', '/api/auth/me')).body.user, null)
  const v = await c.login('Alice@Example.com', 'Alice')
  assert.equal(v.status, 200)
  assert.equal(v.body.created, true)
  assert.equal(v.body.user.email, 'alice@example.com')
  assert.match(c.cookie, /^gn_session=/)
  assert.equal((await c.req('GET', '/api/auth/me')).body.user.name, 'Alice')
  // Second login on another device is the same account (after the resend cooldown).
  await kv().del('rl:otp-cool:alice@example.com')
  const c2 = new Client()
  const v2 = await c2.login('alice@example.com')
  assert.equal(v2.body.created, false)
  assert.equal(v2.body.user.id, v.body.user.id)
  await c.req('POST', '/api/auth/logout')
  assert.equal((await c.req('GET', '/api/auth/me')).body.user, null)
  assert.ok((await c2.req('GET', '/api/auth/me')).body.user)
})

test('wrong codes lock after 5 tries and codes are single use', async () => {
  const c = new Client()
  await c.req('POST', '/api/auth/otp/request', { email: 'bob@example.com' })
  const code = outbox.at(-1)!.text.match(/\d{6}/)![0]
  const wrong = code === '000000' ? '111111' : '000000'
  for (let i = 0; i < 4; i++) assert.equal((await c.req('POST', '/api/auth/otp/verify', { email: 'bob@example.com', code: wrong })).status, 400)
  const fifth = await c.req('POST', '/api/auth/otp/verify', { email: 'bob@example.com', code: wrong })
  assert.match(fifth.body.error, /Too many/)
  const after = await c.req('POST', '/api/auth/otp/verify', { email: 'bob@example.com', code })
  assert.equal(after.status, 400, 'the real code no longer works after lockout')
})

test('resend cooldown and CSRF header', async () => {
  const c = new Client()
  assert.equal((await c.req('POST', '/api/auth/otp/request', { email: 'carol@example.com' })).status, 200)
  assert.equal((await c.req('POST', '/api/auth/otp/request', { email: 'carol@example.com' })).status, 429)
  const noHeader = await c.req('POST', '/api/auth/otp/request', { email: 'dan@example.com' }, { 'content-type': 'application/json' })
  assert.equal(noHeader.status, 403)
  const badOrigin = await c.req('POST', '/api/auth/otp/request', { email: 'dan@example.com' }, { ...H, origin: 'https://evil.test' })
  assert.equal(badOrigin.status, 403)
  assert.equal((await c.req('POST', '/api/auth/otp/request', { email: 'not-an-email' })).status, 400)
})

test('sync push/pull, merge strokes, isolation between users', async () => {
  const a = new Client()
  await a.login('erin@example.com')
  const b = new Client()
  await b.login('frank@example.com')
  assert.equal((await new Client().req('GET', '/api/sync/pull')).status, 401)

  const page = (strokes: string[], removed: string[] = [], t = 1) => ({
    kind: 'page', id: 'p1', updatedAt: t, deleted: false,
    data: { id: 'p1', notebookId: 'n1', template: 'lined', paperColor: 'white', strokes: strokes.map((id) => ({ id })), removedStrokeIds: removed },
  })
  assert.equal((await a.req('POST', '/api/sync/push', { items: [page(['s1', 's2'])] })).status, 200)
  // Another device of the same user adds s3 and erases s1 without having seen s2.
  await a.req('POST', '/api/sync/push', { items: [page(['s3'], ['s1'], 2)] })
  let pull = await a.req('GET', '/api/sync/pull?since=0')
  assert.equal(pull.body.items.length, 1)
  assert.deepEqual(pull.body.items[0].data.strokes.map((s: any) => s.id).sort(), ['s2', 's3'])
  const cursor = pull.body.cursor
  assert.equal((await a.req('GET', `/api/sync/pull?since=${cursor}`)).body.items.length, 0)

  // Same id from another user is a separate record; neither sees the other's.
  await b.req('POST', '/api/sync/push', { items: [page(['x'])] })
  pull = await b.req('GET', '/api/sync/pull?since=0')
  assert.deepEqual(pull.body.items[0].data.strokes.map((s: any) => s.id), ['x'])
  assert.deepEqual((await a.req('GET', '/api/sync/pull?since=0')).body.items[0].data.strokes.map((s: any) => s.id).sort(), ['s2', 's3'])

  // Tombstones win and show up after the cursor.
  await a.req('POST', '/api/sync/push', { items: [{ kind: 'page', id: 'p1', updatedAt: 1, deleted: true, data: null }] })
  pull = await a.req('GET', `/api/sync/pull?since=${cursor}`)
  assert.equal(pull.body.items[0].deleted, true)

  // Deleting the account removes the data.
  assert.equal((await a.req('DELETE', '/api/auth/me')).status, 200)
  assert.equal((await a.req('GET', '/api/sync/pull')).status, 401)
})
