import { test } from 'node:test'
import assert from 'node:assert/strict'
import { app } from '../server/app.js'
import { outbox } from '../server/mailer.js'

const H = { 'content-type': 'application/json', 'x-gutnotes': '1' }
let ip = 50
async function req(method: string, path: string, body?: unknown, cookie = '') {
  const res = await app.request(path, {
    method,
    headers: { ...H, ...(cookie ? { cookie } : {}), 'x-real-ip': `10.0.1.${ip}` },
    body: body === undefined ? undefined : JSON.stringify(body),
  })
  return { status: res.status, body: (await res.json()) as any, cookie: res.headers.get('set-cookie')?.split(';')[0] }
}
async function login(email: string, name: string) {
  ip++
  await req('POST', '/api/auth/otp/request', { email, name })
  const code = outbox.at(-1)!.text.match(/\d{6}/)![0]
  return (await req('POST', '/api/auth/otp/verify', { email, code, name })).cookie!
}

test('teams: invite, join, roles, notebooks and edit rights', async () => {
  const owner = await login('tara@example.com', 'Tara')
  const ed = await login('eli@example.com', 'Eli')
  const viewer = await login('vik@example.com', 'Vik')

  const { id } = (await req('POST', '/api/teams', { name: 'Biology club' }, owner)).body
  assert.ok(id)

  // Owner adds a synced notebook.
  const now = Date.now()
  await req('POST', '/api/sync/push', { items: [
    { kind: 'notebook', id: 'nbT', data: { id: 'nbT', title: 'Cells', pageIds: ['pgT'] }, updatedAt: now, deleted: false },
    { kind: 'page', id: 'pgT', data: { id: 'pgT', notebookId: 'nbT', strokes: [] }, updatedAt: now, deleted: false },
  ] }, owner)
  const nb = await req('POST', `/api/teams/${id}/notebooks`, { notebookId: 'nbT' }, owner)
  assert.equal(nb.status, 200)
  const token = nb.body.token

  // Invites: only admins; joining needs the invited email.
  assert.equal((await req('POST', `/api/teams/${id}/invites`, { email: 'eli@example.com', role: 'editor' }, ed)).status, 403)
  const inv = await req('POST', `/api/teams/${id}/invites`, { email: 'eli@example.com', role: 'editor' }, owner)
  assert.equal(inv.status, 200)
  assert.match(outbox.at(-1)!.subject, /Biology club/)
  const edToken = inv.body.link.split('/join/')[1]
  assert.equal((await req('POST', '/api/teams/join', { token: edToken }, viewer)).status, 403, 'wrong account')
  assert.equal((await req('POST', '/api/teams/join', { token: edToken }, ed)).status, 200)
  assert.equal((await req('POST', '/api/teams/join', { token: edToken }, ed)).status, 404, 'single use')
  const vInv = await req('POST', `/api/teams/${id}/invites`, { email: 'vik@example.com', role: 'viewer' }, owner)
  assert.equal((await req('POST', '/api/teams/join', { token: vInv.body.link.split('/join/')[1] }, viewer)).status, 200)

  // Everyone sees the team and its notebook; only admins see emails.
  const list = (await req('GET', '/api/teams', undefined, viewer)).body.teams
  assert.equal(list.length, 1)
  assert.equal(list[0].notebooks[0].title, 'Cells')
  assert.equal(list[0].members.length, 3)
  assert.equal(list[0].members.find((m: any) => m.name === 'Tara').email, undefined)

  // Edit rights follow the role.
  const stroke = { id: 's1', tool: 'pen', color: '#000', size: 2, pressure: false, points: [[1, 1, 0.5], [2, 2, 0.5]] }
  assert.equal((await req('POST', `/api/share/${token}/edit`, { pageId: 'pgT', add: [stroke] }, viewer)).status, 403)
  assert.equal((await req('GET', `/api/share/${token}`, undefined, viewer)).body.allowEdit, false)
  assert.equal((await req('POST', `/api/share/${token}/edit`, { pageId: 'pgT', add: [stroke] }, ed)).status, 200)
  assert.equal((await req('GET', `/api/share/${token}`, undefined, ed)).body.allowEdit, true)

  // Promote the viewer; now they can draw.
  const vikId = list[0].members.find((m: any) => m.name === 'Vik').userId
  assert.equal((await req('PATCH', `/api/teams/${id}/members/${vikId}`, { role: 'editor' }, ed)).status, 403, 'editors cannot change roles')
  assert.equal((await req('PATCH', `/api/teams/${id}/members/${vikId}`, { role: 'editor' }, owner)).status, 200)
  assert.equal((await req('POST', `/api/share/${token}/edit`, { pageId: 'pgT', add: [{ ...stroke, id: 's2' }] }, viewer)).status, 200)

  // Leaving and removing.
  assert.equal((await req('DELETE', `/api/teams/${id}/members/${vikId}`, undefined, viewer)).status, 200)
  assert.equal((await req('GET', '/api/teams', undefined, viewer)).body.teams.length, 0)
  assert.equal((await req('DELETE', `/api/teams/${id}`, undefined, ed)).status, 403)
  assert.equal((await req('DELETE', `/api/teams/${id}/notebooks/${token}`, undefined, owner)).status, 200)
  assert.equal((await req('GET', `/api/share/${token}`, undefined, ed)).status, 404, 'link turned off')
  assert.equal((await req('DELETE', `/api/teams/${id}`, undefined, owner)).status, 200)
})
