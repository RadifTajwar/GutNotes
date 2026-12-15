import { test } from 'node:test'
import assert from 'node:assert/strict'
import { app } from '../server/app.js'
import { outbox } from '../server/mailer.js'
import { docHtmlToText, markdownToHtml } from '../shared/notetext.js'

const H = { 'content-type': 'application/json', 'x-gutnotes': '1' }
let ip = 80
async function req(method: string, path: string, body?: unknown, cookie = '') {
  const res = await app.request(path, {
    method,
    headers: { ...H, ...(cookie ? { cookie } : {}), 'x-real-ip': `10.0.2.${ip}` },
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
let rid = 0
async function rpc(method: string, params: unknown, auth: { bearer?: string; path?: string }) {
  const res = await app.request(`/api/mcp${auth.path ? '/' + auth.path : ''}`, {
    method: 'POST',
    // No CSRF header and an outside Origin, like a real assistant.
    headers: { 'content-type': 'application/json', origin: 'https://claude.ai', ...(auth.bearer ? { authorization: `Bearer ${auth.bearer}` } : {}) },
    body: JSON.stringify({ jsonrpc: '2.0', id: ++rid, method, params }),
  })
  return { status: res.status, body: res.status === 202 ? null : ((await res.json()) as any) }
}
const call = async (key: string, name: string, args: unknown) => (await rpc('tools/call', { name, arguments: args }, { bearer: key })).body.result

test('markdown round trip for documents', () => {
  const html = markdownToHtml('# Plan\n\nHello **world** <script>\n\n- [ ] buy milk\n- [x] done\n\n1. one\n2. two')
  assert.ok(!html.includes('<script>'))
  assert.match(html, /<ul class="checklist"><li data-checked="false">buy milk<\/li><li data-checked="true">done<\/li><\/ul>/)
  const text = docHtmlToText(html)
  assert.match(text, /# Plan/)
  assert.match(text, /- \[ \] buy milk/)
  assert.match(text, /- \[x\] done/)
  assert.match(text, /&lt;script&gt;|<script>/)
})

test('assistant connector: keys, read, search, create, scope', async () => {
  const me = await login('mia@example.com', 'Mia')
  const other = await login('oz@example.com', 'Oz')
  const now = Date.now()
  await req('POST', '/api/sync/push', { items: [
    { kind: 'notebook', id: 'nbM', data: { id: 'nbM', title: 'Chemistry', pageIds: ['pgM'], updatedAt: now }, updatedAt: now, deleted: false },
    { kind: 'page', id: 'pgM', data: { id: 'pgM', notebookId: 'nbM', strokes: [], texts: [{ id: 't', text: 'Avogadro constant' }], ocr: { key: 'k', lang: 'eng', lines: [{ t: 'moles and molarity', x: 0, y: 0, w: 1, h: 1 }] } }, updatedAt: now, deleted: false },
    { kind: 'notebook', id: 'nbL', data: { id: 'nbL', title: 'Diary', pageIds: [], lock: { salt: 's', hash: 'h' } }, updatedAt: now, deleted: false },
  ] }, me)
  await req('POST', '/api/sync/push', { items: [
    { kind: 'notebook', id: 'nbO', data: { id: 'nbO', title: 'Oz secret', pageIds: [] }, updatedAt: now, deleted: false },
  ] }, other)

  // No key, wrong key.
  assert.equal((await rpc('tools/list', {}, {})).status, 401)
  assert.equal((await rpc('tools/list', {}, { bearer: 'gn_nope' })).status, 401)
  // Keys need a signed-in session (and the CSRF header).
  assert.equal((await req('POST', '/api/connect-keys', { name: 'x' })).status, 401)

  const made = await req('POST', '/api/connect-keys', { name: 'Claude' }, me)
  assert.equal(made.status, 200)
  const key = made.body.key as string
  assert.match(key, /^gn_/)
  const list = await req('GET', '/api/connect-keys', undefined, me)
  assert.equal(list.body.keys.length, 1)
  assert.ok(!JSON.stringify(list.body).includes(key), 'the key is never shown again')

  const init = await rpc('initialize', { protocolVersion: '2025-06-18', capabilities: {}, clientInfo: { name: 't', version: '1' } }, { bearer: key })
  assert.equal(init.body.result.protocolVersion, '2025-06-18')
  assert.equal(init.body.result.serverInfo.name, 'gutnotes')
  const note = await app.request('/api/mcp', { method: 'POST', headers: { 'content-type': 'application/json', authorization: `Bearer ${key}` }, body: JSON.stringify({ jsonrpc: '2.0', method: 'notifications/initialized' }) })
  assert.equal(note.status, 202)

  const tools = (await rpc('tools/list', {}, { bearer: key })).body.result.tools.map((t: any) => t.name)
  assert.deepEqual(tools, ['list_notebooks', 'read_notebook', 'search_notes', 'create_document', 'append_to_document', 'add_text_page'])

  const listed = (await call(key, 'list_notebooks', {})).content[0].text
  assert.match(listed, /Chemistry \(id nbM/)
  assert.match(listed, /Diary .*locked/)
  assert.ok(!listed.includes('Oz secret'), 'other users’ notes are never visible')

  const read = (await call(key, 'read_notebook', { notebook_id: 'nbM' })).content[0].text
  assert.match(read, /Avogadro constant/)
  assert.match(read, /moles and molarity/)
  assert.match((await call(key, 'read_notebook', { notebook_id: 'nbL' })).content[0].text, /locked/)
  assert.equal((await call(key, 'read_notebook', { notebook_id: 'nbO' })).isError, true)

  const found = (await call(key, 'search_notes', { query: 'MOLARITY' })).content[0].text
  assert.match(found, /Chemistry, page 1/)

  // Create a document; it syncs down to devices like any other change.
  const created = (await call(key, 'create_document', { title: 'Lab plan', content: '# Steps\n- [ ] weigh\n- [ ] dissolve' })).content[0].text
  const id = created.match(/id (\w[\w-]+)/)![1]
  await call(key, 'append_to_document', { notebook_id: id, content: 'Done by **Friday**' })
  const pulled = await req('GET', '/api/sync/pull?since=0', undefined, me)
  const doc = pulled.body.items.find((i: any) => i.id === id)
  assert.equal(doc.data.kind, 'document')
  assert.match(doc.data.doc.html, /class="checklist"/)
  assert.match(doc.data.doc.html, /<b>Friday<\/b>/)
  assert.ok(doc.data.pageIds.length === 1)

  // Add a typed page to a handwriting notebook.
  await call(key, 'add_text_page', { notebook_id: 'nbM', text: 'Summary from Claude' })
  const pulled2 = await req('GET', '/api/sync/pull?since=0', undefined, me)
  const nb = pulled2.body.items.find((i: any) => i.id === 'nbM')
  assert.equal(nb.data.pageIds.length, 2)
  const page = pulled2.body.items.find((i: any) => i.id === nb.data.pageIds[1])
  assert.equal(page.data.texts[0].text, 'Summary from Claude')
  assert.equal((await call(key, 'add_text_page', { notebook_id: id, text: 'x' })).isError, true)

  // Read-only key: write tools are hidden and refused.
  const ro = (await req('POST', '/api/connect-keys', { name: 'GPT', canWrite: false }, me)).body.key
  const roTools = (await rpc('tools/list', {}, { path: ro })).body.result.tools.map((t: any) => t.name)
  assert.deepEqual(roTools, ['list_notebooks', 'read_notebook', 'search_notes'])
  assert.equal((await call(ro, 'create_document', { title: 'x', content: 'y' })).isError, true)

  // Revoking a key stops it at once.
  await req('DELETE', `/api/connect-keys/${made.body.id}`, undefined, me)
  assert.equal((await rpc('tools/list', {}, { bearer: key })).status, 401)

  // Unknown method.
  assert.equal((await rpc('resources/list', {}, { path: ro })).body.error.code, -32601)
})
