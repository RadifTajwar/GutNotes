import './helpers/ai-env.js'
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { app } from '../server/app.js'
import { outbox } from '../server/mailer.js'

const H = { 'content-type': 'application/json', 'x-gutnotes': '1', 'x-real-ip': '10.0.0.3' }
let cookie = ''
const req = async (method: string, path: string, body?: unknown) => {
  const res = await app.request(path, { method, headers: { ...H, ...(cookie ? { cookie } : {}) }, body: body === undefined ? undefined : JSON.stringify(body) })
  const set = res.headers.get('set-cookie')
  if (set) cookie = set.split(';')[0]
  return { status: res.status, body: (await res.json()) as any }
}

test('AI endpoints: auth, validation, shapes and daily allowance', async () => {
  assert.equal((await req('POST', '/api/ai/ask', { question: 'x', sources: [] })).status, 401)
  await req('POST', '/api/auth/otp/request', { email: 'ai@example.com' })
  await req('POST', '/api/auth/otp/verify', { email: 'ai@example.com', code: outbox.at(-1)!.text.match(/\d{6}/)![0] })

  assert.deepEqual((await req('GET', '/api/ai/info')).body, { enabled: true, provider: 'mock', audio: true })
  const ask = await req('POST', '/api/ai/ask', { question: 'What is osmosis?', sources: [{ ref: 'p1', text: 'Osmosis moves water.' }] })
  assert.match(ask.body.answer, /\[p1\]/)
  assert.match((await req('POST', '/api/ai/summary', { title: 'Bio', text: 'Cells and more cells.' })).body.summary, /Key takeaways/)
  assert.equal((await req('POST', '/api/ai/text', { op: 'shorten', text: 'A long sentence.' })).body.text, 'MOCK: A long sentence.')
  assert.equal((await req('POST', '/api/ai/text', { op: 'nonsense', text: 'x' })).status, 400)
  assert.deepEqual((await req('POST', '/api/ai/spell', { words: ['teh'] })).body, { fixes: [] })
  const png = { mime: 'image/png', data: 'iVBORw0KGgo=' }
  assert.equal((await req('POST', '/api/ai/math', { image: png, check: true })).body.latex, 'E = mc^2')
  assert.equal((await req('POST', '/api/ai/math', { image: { mime: 'text/html', data: 'x' } })).status, 400)
  assert.equal((await req('POST', '/api/ai/quiz', { text: 'Twenty characters of notes here.', count: 2 })).body.cards.length, 2)
  assert.equal((await req('POST', '/api/ai/diagram', { prompt: 'plan a trip' })).body.map.children.length, 2)
  assert.equal((await req('POST', '/api/ai/diagram', {})).status, 400)
  const t = await req('POST', '/api/ai/transcribe', { audio: { mime: 'audio/webm', data: 'AAAA' } })
  assert.equal(t.body.transcript, 'Mock transcript.')
  // 12 allowed per day in this test; 11 POSTs reached the provider or validation so far.
  assert.equal((await req('POST', '/api/ai/text', { op: 'fix', text: 'ok' })).status, 200)
  assert.equal((await req('POST', '/api/ai/text', { op: 'fix', text: 'ok' })).status, 429)
})
