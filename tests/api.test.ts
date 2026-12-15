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

test('share links, shared with me, comments, settings sync', async () => {
  const owner = new Client()
  await owner.login('gina@example.com', 'Gina')
  const friend = new Client()
  await friend.login('hal@example.com', 'Hal')
  const stranger = new Client()

  const nb = (lock = false) => ({
    kind: 'notebook', id: 'nb1', updatedAt: 1, deleted: false,
    data: { id: 'nb1', title: 'Biology', pageIds: ['pg1'], cover: '#123', ...(lock ? { lock: { salt: 's', hash: 'h' } } : {}) },
  })
  const pg = { kind: 'page', id: 'pg1', updatedAt: 1, deleted: false, data: { id: 'pg1', notebookId: 'nb1', template: 'blank', paperColor: 'white', strokes: [{ id: 'k1' }] } }

  // Only synced notebooks can be shared.
  assert.equal((await owner.req('POST', '/api/share', { notebookId: 'nb1' })).status, 404)
  await owner.req('POST', '/api/sync/push', { items: [nb(true), pg] })
  assert.equal((await owner.req('POST', '/api/share', { notebookId: 'nb1' })).status, 403, 'locked notebooks stay private')
  await owner.req('POST', '/api/sync/push', { items: [{ ...nb(), updatedAt: 2 }] })
  const made = await owner.req('POST', '/api/share', { notebookId: 'nb1', allowComments: true })
  assert.equal(made.status, 200)
  const token = made.body.token as string
  assert.equal((await owner.req('POST', '/api/share', { notebookId: 'nb1' })).body.token, token, 'one link per notebook')
  assert.equal((await stranger.req('POST', '/api/share', { notebookId: 'nb1' })).status, 401)

  // Anyone with the link can view; signed-in viewers get it in "Shared with me".
  const view = await stranger.req('GET', `/api/share/${token}`)
  assert.equal(view.status, 200)
  assert.equal(view.body.notebook.title, 'Biology')
  assert.equal(view.body.pages[0].strokes[0].id, 'k1')
  assert.equal(view.body.notebook.lock, undefined)
  assert.equal((await friend.req('GET', `/api/share/${token}`)).body.ownerName, 'Gina')
  const mine = await friend.req('GET', '/api/share/mine')
  assert.equal(mine.body.withMe[0].title, 'Biology')
  assert.equal((await owner.req('GET', '/api/share/mine')).body.mine[0].token, token)
  assert.equal((await friend.req('GET', '/api/share/bogus-token-1234567')).status, 404)

  // Only the cloud keys of files this notebook uses are revealed to viewers.
  await owner.req('POST', '/api/sync/push', {
    items: [
      { ...pg, updatedAt: 3, data: { ...pg.data, pdf: { fileId: 'f1', index: 0 } } },
      { kind: 'settings', id: 'files', updatedAt: 3, deleted: false, data: { f1: 'u/x/one.pdf', f2: 'u/x/private.pdf' } },
    ],
  })
  assert.deepEqual((await stranger.req('GET', `/api/share/${token}`)).body.fileKeys, { f1: 'u/x/one.pdf' })
  assert.equal((await stranger.req('GET', `/api/share/${token}/file?key=u/x/private.pdf`)).status, 404)
  // The file map is a union across devices.
  await owner.req('POST', '/api/sync/push', { items: [{ kind: 'settings', id: 'files', updatedAt: 4, deleted: false, data: { f3: 'u/x/three.pdf' } }] })
  const files = (await owner.req('GET', '/api/sync/pull?since=0')).body.items.find((i: any) => i.id === 'files')
  assert.deepEqual(Object.keys(files.data).sort(), ['f1', 'f2', 'f3'])

  // Comments: friend comments through the link, owner replies and resolves.
  assert.equal((await stranger.req('POST', '/api/comments', { notebookId: 'nb1', token, pageId: 'pg1', x: 1, y: 2, text: 'hi' })).status, 401)
  const c1 = await friend.req('POST', '/api/comments', { notebookId: 'nb1', token, pageId: 'pg1', x: 10, y: 20, text: 'Nice diagram' })
  assert.equal(c1.status, 200)
  assert.equal((await friend.req('POST', '/api/comments', { notebookId: 'nb1', token, pageId: 'nope', x: 1, y: 1, text: 'x' })).status, 404)
  assert.equal((await friend.req('POST', '/api/comments', { notebookId: 'nb1', pageId: 'pg1', x: 1, y: 1, text: 'no token' })).status, 404)
  await owner.req('POST', '/api/comments', { notebookId: 'nb1', pageId: 'pg1', x: 10, y: 20, parentId: c1.body.id, text: 'Thanks!' })
  let list = await owner.req('GET', '/api/comments?notebookId=nb1')
  assert.equal(list.body.comments.length, 2)
  assert.equal(list.body.comments[0].authorName, 'Hal')
  assert.equal((await stranger.req('GET', `/api/comments?notebookId=nb1&token=${token}`)).body.comments.length, 2, 'link viewers can read')
  assert.equal((await stranger.req('GET', '/api/comments?notebookId=nb1')).status, 404)
  assert.equal((await owner.req('PATCH', `/api/comments/${c1.body.id}`, { resolved: true })).status, 200)
  list = await friend.req('GET', `/api/comments?notebookId=nb1&token=${token}`)
  assert.equal(list.body.comments[0].resolved, true)
  assert.equal(list.body.comments[0].mine, true)

  // Turning comments off, then revoking the link, cuts access.
  await owner.req('POST', '/api/share', { notebookId: 'nb1', allowComments: false })
  assert.equal((await friend.req('POST', '/api/comments', { notebookId: 'nb1', token, pageId: 'pg1', x: 1, y: 1, text: 'x' })).status, 403)
  assert.equal((await friend.req('DELETE', `/api/share/${token}`)).status, 404, 'only the owner revokes')
  assert.equal((await owner.req('DELETE', `/api/share/${token}`)).status, 200)
  assert.equal((await friend.req('GET', `/api/share/${token}`)).status, 404)
  assert.equal((await friend.req('GET', '/api/share/mine')).body.withMe.length, 0)
  assert.equal((await friend.req('DELETE', `/api/comments/${c1.body.id}`)).status, 200, 'authors can delete their comments')
  assert.equal((await owner.req('GET', '/api/comments?notebookId=nb1')).body.comments.length, 0, 'replies go with it')

  // Settings travel as a sync record like any other.
  await owner.req('POST', '/api/sync/push', { items: [{ kind: 'settings', id: 'prefs', updatedAt: 5, deleted: false, data: { 'gutnotes.theme': 'dark' } }] })
  const pull = await owner.req('GET', '/api/sync/pull?since=0')
  assert.equal(pull.body.items.find((i: any) => i.id === 'prefs').data['gutnotes.theme'], 'dark')
})

test('edit links merge ink into the owner page', async () => {
  const owner = new Client()
  await owner.login('jo@example.com', 'Jo')
  const editor = new Client()
  await editor.login('kai@example.com', 'Kai')
  await owner.req('POST', '/api/sync/push', {
    items: [
      { kind: 'notebook', id: 'en1', updatedAt: 1, deleted: false, data: { id: 'en1', title: 'Group work', pageIds: ['ep1'] } },
      { kind: 'page', id: 'ep1', updatedAt: 1, deleted: false, data: { id: 'ep1', notebookId: 'en1', template: 'blank', paperColor: 'white', strokes: [{ id: 'o1' }] } },
    ],
  })
  const token = (await owner.req('POST', '/api/share', { notebookId: 'en1' })).body.token
  const stroke = { id: 'k1', tool: 'pen', color: '#000', size: 2, pressure: false, points: [[1, 2, 0.5], [3, 4, 0.5]] }
  assert.equal((await editor.req('POST', `/api/share/${token}/edit`, { pageId: 'ep1', add: [stroke] })).status, 403, 'view links are read-only')
  const s = await owner.req('POST', '/api/share', { notebookId: 'en1', allowEdit: true })
  assert.equal(s.body.allowEdit, true)
  assert.equal((await new Client().req('POST', `/api/share/${token}/edit`, { pageId: 'ep1', add: [stroke] })).status, 401)
  assert.equal((await editor.req('POST', `/api/share/${token}/edit`, { pageId: 'nope', add: [stroke] })).status, 404)
  assert.equal((await editor.req('POST', `/api/share/${token}/edit`, { pageId: 'ep1', add: [{ ...stroke, points: [] }] })).status, 400)
  assert.equal((await editor.req('POST', `/api/share/${token}/edit`, { pageId: 'ep1', add: [stroke], remove: ['o1'] })).status, 200)
  const pull = await owner.req('GET', '/api/sync/pull?since=0')
  const page = pull.body.items.find((i: any) => i.id === 'ep1').data
  assert.deepEqual(page.strokes.map((x: any) => x.id), ['k1'])
  assert.deepEqual(page.removedStrokeIds, ['o1'])
  assert.equal((await editor.req('GET', `/api/share/${token}`)).body.allowEdit, true)
  assert.equal((await editor.req('POST', '/api/live/ticket', { notebookId: 'en1', token })).body.enabled, false, 'no relay configured in tests')
})
