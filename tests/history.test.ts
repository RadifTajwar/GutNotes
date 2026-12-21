import { test } from 'node:test'
import assert from 'node:assert/strict'
import { bigLoss, contentSig, KEEP_PER_PAGE, KEEP_FOR_MS, nextStep, pruneKeys, restoredPage, VERSION_EVERY_MS } from '../src/lib/history.js'
import type { Page, Stroke } from '../src/lib/types.js'

const stroke = (id: string, link?: Stroke['link']): Stroke => ({ id, tool: 'pen', color: '#000', size: 2, pressure: false, points: [[0, 0, 0.5]], ...(link ? { link } : {}) })
const page = (strokes: Stroke[], extra: Partial<Page> = {}): Page => ({ id: 'p1', notebookId: 'n1', template: 'blank', paperColor: 'white', strokes, ...extra })

test('the fingerprint ignores OCR and sync bookkeeping but not ink', () => {
  const a = page([stroke('a')])
  assert.equal(contentSig(a), contentSig({ ...a, removedStrokeIds: ['x'], ocr: { key: 'k', lang: 'eng', lines: [] } }))
  assert.notEqual(contentSig(a), contentSig(page([stroke('a'), stroke('b')])))
})

test('the newest version takes in edits for a few minutes, then a new one starts', () => {
  const now = 10 * VERSION_EVERY_MS
  assert.equal(nextStep(undefined, 's1', now), 'new')
  assert.equal(nextStep({ at: now - 1000, sig: 's1', open: true }, 's1', now), 'skip')
  assert.equal(nextStep({ at: now - 1000, sig: 's0', open: true }, 's1', now), 'update')
  assert.equal(nextStep({ at: now - VERSION_EVERY_MS, sig: 's0', open: true }, 's1', now), 'new')
  assert.equal(nextStep({ at: now - 1000, sig: 's0', open: false }, 's1', now), 'new')
})

test('clearing a page or a big erase counts as a loss worth keeping', () => {
  const full = page(['a', 'b', 'c', 'd', 'e', 'f', 'g', 'h', 'i', 'j'].map((id) => stroke(id)))
  assert.ok(bigLoss(full, page([])))
  assert.ok(!bigLoss(full, page(full.strokes.slice(1))))
  assert.ok(bigLoss(full, page(full.strokes.slice(4))))
  assert.ok(bigLoss(page([stroke('a')]), page([])))
  assert.ok(!bigLoss(page([stroke('a'), stroke('b')]), page([stroke('a')])))
})

test('pruning keeps the newest versions and drops old ones beyond the newest few', () => {
  const now = KEEP_FOR_MS * 3
  const many = Array.from({ length: KEEP_PER_PAGE + 3 }, (_, i) => ({ key: `k${i}`, at: now - i }))
  assert.deepEqual(pruneKeys(many, now), ['k' + KEEP_PER_PAGE, 'k' + (KEEP_PER_PAGE + 1), 'k' + (KEEP_PER_PAGE + 2)])
  const old = Array.from({ length: 8 }, (_, i) => ({ key: `o${i}`, at: i === 0 ? now : now - KEEP_FOR_MS - i }))
  assert.deepEqual(pruneKeys(old, now), ['o5', 'o6', 'o7'])
})

test('restoring gives erased ink fresh ids so sync shows it again, and keeps connectors attached', () => {
  const old = page([stroke('a'), stroke('b'), stroke('c', { from: 'b', to: 'a' })], { texts: [] })
  const current = page([stroke('a'), stroke('d')], { removedStrokeIds: ['b', 'c'] })
  let n = 0
  const r = restoredPage(current, old, () => `new${++n}`)
  assert.deepEqual(r.strokes.map((s) => s.id), ['a', 'new1', 'new2'])
  assert.deepEqual(r.strokes[2].link, { from: 'new1', to: 'a' })
  assert.deepEqual(r.removedStrokeIds, ['b', 'c'])
  assert.equal(r.id, 'p1')
})
