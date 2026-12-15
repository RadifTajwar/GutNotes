import './helpers/inbound-env.js'
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { app } from '../server/app.js'
import { outbox } from '../server/mailer.js'

const H = { 'content-type': 'application/json', 'x-gutnotes': '1' }
async function req(method: string, path: string, body?: unknown, headers: Record<string, string> = {}, cookie = '') {
  const res = await app.request(path, {
    method,
    headers: { ...H, ...headers, ...(cookie ? { cookie } : {}), 'x-real-ip': '10.0.0.2' },
    body: body === undefined ? undefined : JSON.stringify(body),
  })
  return { status: res.status, body: (await res.json()) as any, cookie: res.headers.get('set-cookie')?.split(';')[0] }
}

test('email-in address, delivery from the worker, import queue', async () => {
  await req('POST', '/api/auth/otp/request', { email: 'ivy@example.com' })
  const code = outbox.at(-1)!.text.match(/\d{6}/)![0]
  const cookie = (await req('POST', '/api/auth/otp/verify', { email: 'ivy@example.com', code })).cookie!

  const a = await req('GET', '/api/inbox/address', undefined, {}, cookie)
  assert.equal(a.body.enabled, true)
  assert.match(a.body.address, /^[a-z2-9]{12}@in\.example\.test$/)
  assert.equal((await req('GET', '/api/inbox/address', undefined, {}, cookie)).body.address, a.body.address, 'stable')
  const token = a.body.address.split('@')[0]

  const secret = { 'x-inbound-secret': process.env.INBOUND_SECRET! }
  const delivery = {
    token,
    from: 'teacher@school.test',
    subject: 'Worksheet',
    files: [
      { key: `inbox/${token}/1-sheet.pdf`, filename: 'sheet.pdf', contentType: 'application/pdf', size: 1000 },
      { key: `inbox/othertoken/2-steal.pdf`, filename: 'steal.pdf', contentType: 'application/pdf', size: 10 },
    ],
  }
  assert.equal((await req('POST', '/api/inbox/deliver', delivery)).status, 403, 'needs the worker secret')
  assert.equal((await req('POST', '/api/inbox/deliver', delivery, { 'x-inbound-secret': 'x'.repeat(41) })).status, 403)
  assert.equal((await req('POST', '/api/inbox/deliver', { ...delivery, token: 'nobody' }, secret)).status, 404)
  const ok = await req('POST', '/api/inbox/deliver', delivery, secret)
  assert.equal(ok.body.count, 1, 'keys outside the token folder are ignored')
  await req('POST', '/api/inbox/deliver', { token, subject: 'Shopping', text: 'Milk\n\nEggs', files: [] }, secret)

  let list = await req('GET', '/api/inbox', undefined, {}, cookie)
  assert.deepEqual(list.body.items.map((i: any) => i.filename), ['sheet.pdf', 'Shopping.txt'])
  assert.equal(list.body.items[1].text, 'Milk\n\nEggs')
  await req('POST', `/api/inbox/${list.body.items[0].id}/done`, undefined, {}, cookie)
  list = await req('GET', '/api/inbox', undefined, {}, cookie)
  assert.equal(list.body.items.length, 1)

  // A new address stops mail to the old one.
  const b = await req('POST', '/api/inbox/address/rotate', undefined, {}, cookie)
  assert.notEqual(b.body.address, a.body.address)
  assert.equal((await req('POST', '/api/inbox/deliver', delivery, secret)).status, 404)
  assert.equal((await req('GET', '/api/inbox')).status, 401)
})
