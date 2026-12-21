import { test } from 'node:test'
import assert from 'node:assert/strict'
import { app } from '../server/app.js'
import { outbox } from '../server/mailer.js'

const H = { 'content-type': 'application/json', 'x-gutnotes': '1' }
async function req(method: string, path: string, body?: unknown, extra: Record<string, string> = {}) {
  const res = await app.request(path, {
    method,
    headers: { ...H, 'x-real-ip': '10.0.7.1', ...extra },
    body: body === undefined ? undefined : JSON.stringify(body),
  })
  return { status: res.status, body: (await res.json()) as any, cookie: res.headers.get('set-cookie')?.split(';')[0] }
}
async function login(email: string) {
  await req('POST', '/api/auth/otp/request', { email })
  const code = outbox.at(-1)!.text.match(/\d{6}/)![0]
  return (await req('POST', '/api/auth/otp/verify', { email, code, name: 'Owner' })).cookie!
}

test('view links can need a passcode; changing it locks viewers out again', async () => {
  const owner = { cookie: await login('pass-owner@example.com') }
  const items = [
    { kind: 'notebook', id: 'pnb', updatedAt: 1, deleted: false, data: { id: 'pnb', title: 'Exam answers', pageIds: ['ppg'] } },
    { kind: 'page', id: 'ppg', updatedAt: 1, deleted: false, data: { id: 'ppg', notebookId: 'pnb', template: 'blank', paperColor: 'white', strokes: [] } },
  ]
  await req('POST', '/api/sync/push', { items }, owner)
  const made = await req('POST', '/api/share', { notebookId: 'pnb', passcode: 'tiger42' }, owner)
  assert.equal(made.status, 200)
  assert.equal(made.body.hasPasscode, true)
  assert.equal(made.body.passcodeHash, undefined, 'the hash never leaves the server')
  const token = made.body.token as string
  assert.equal((await req('POST', '/api/share', { notebookId: 'pnb', passcode: 'abc' }, owner)).status, 400, 'at least 4 characters')

  // Without the passcode: no notebook, no files, no comments, no live room.
  const locked = await req('GET', `/api/share/${token}`)
  assert.equal(locked.status, 401)
  assert.equal(locked.body.needPasscode, true)
  assert.equal(locked.body.notebook, undefined)
  assert.equal((await req('GET', `/api/comments?notebookId=pnb&token=${token}`)).status, 404)
  assert.equal((await req('GET', `/api/share/${token}/file?key=x`)).status, 404)

  // The owner always gets in.
  assert.equal((await req('GET', `/api/share/${token}`, undefined, owner)).status, 200)
  assert.equal((await req('GET', '/api/share/mine', undefined, owner)).body.mine.find((m: any) => m.token === token).hasPasscode, true)

  assert.equal((await req('POST', `/api/share/${token}/unlock`, { passcode: 'lion' })).status, 403)
  const ok = await req('POST', `/api/share/${token}/unlock`, { passcode: ' tiger42 ' })
  assert.equal(ok.status, 200)
  const unlock = { 'x-share-unlock': ok.body.unlock as string }
  const view = await req('GET', `/api/share/${token}`, undefined, unlock)
  assert.equal(view.status, 200)
  assert.equal(view.body.notebook.title, 'Exam answers')
  assert.equal((await req('GET', `/api/comments?notebookId=pnb&token=${token}`, undefined, unlock)).status, 200)
  assert.equal((await req('GET', `/api/share/${token}`, undefined, { 'x-share-unlock': 'forged' })).status, 401)

  // A new passcode makes old unlock keys stop working; removing it opens the link.
  await req('POST', '/api/share', { notebookId: 'pnb', passcode: 'zebra99' }, owner)
  assert.equal((await req('GET', `/api/share/${token}`, undefined, unlock)).status, 401)
  const open = await req('POST', '/api/share', { notebookId: 'pnb', passcode: null }, owner)
  assert.equal(open.body.hasPasscode, false)
  assert.equal((await req('GET', `/api/share/${token}`)).status, 200)
  // Other changes leave the passcode alone.
  await req('POST', '/api/share', { notebookId: 'pnb', passcode: 'zebra99' }, owner)
  await req('POST', '/api/share', { notebookId: 'pnb', allowComments: false }, owner)
  assert.equal((await req('GET', `/api/share/${token}`)).status, 401)
})

test('guessing passcodes is rate limited', async () => {
  const owner = { cookie: await login('pass-owner2@example.com') }
  await req('POST', '/api/sync/push', { items: [{ kind: 'notebook', id: 'qnb', updatedAt: 1, deleted: false, data: { id: 'qnb', title: 'x', pageIds: [] } }] }, owner)
  const token = (await req('POST', '/api/share', { notebookId: 'qnb', passcode: 'secret1' }, owner)).body.token
  let last = 0
  for (let i = 0; i < 31; i++) last = (await req('POST', `/api/share/${token}/unlock`, { passcode: `guess${i}` }, { 'x-real-ip': `10.0.8.${i}` })).status
  assert.equal(last, 429)
  assert.equal((await req('POST', `/api/share/${token}/unlock`, { passcode: 'secret1' }, { 'x-real-ip': '10.0.9.1' })).status, 429, 'even the right one waits')
})
