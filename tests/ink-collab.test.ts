import { test } from 'node:test'
import assert from 'node:assert/strict'
import { rebasePage } from '../src/lib/rebase.js'
import { PalmGuard, PALM_MS } from '../src/lib/palm.js'
import type { Page, Stroke } from '../src/lib/types.js'

const st = (id: string, x = 0): Stroke => ({ id, tool: 'pen', color: '#000', size: 2, pressure: false, points: [[x, 0, 0.5]], t: 0 }) as Stroke
const page = (strokes: Stroke[]): Page => ({ id: 'p', notebookId: 'n', template: 'blank', paperColor: 'white', strokes }) as Page
const ids = (p: Page) => p.strokes.map((s) => s.id).sort().join(',')

test('undo keeps ink a collaborator drew after the undone stroke', () => {
  const a1 = st('a1')
  const a2 = st('a2')
  const before = page([a1])
  const after = page([a1, a2])
  const now = page([a1, a2, st('guest')]) // guest's live stroke arrived later
  assert.equal(ids(rebasePage(after, before, now)), 'a1,guest')
})

test('undo does not bring back a stroke a collaborator erased', () => {
  const a1 = st('a1')
  const g1 = st('g1')
  const before = page([a1, g1])
  const after = page([a1, g1, st('a2')])
  const now = page([a1, after.strokes[2]]) // g1 erased by the collaborator
  assert.equal(ids(rebasePage(after, before, now)), 'a1')
})

test('a lasso move started before remote ink keeps that ink', () => {
  const a1 = st('a1')
  const base = page([a1])
  const moved = page([st('a1', 50)])
  const now = page([a1, st('g1')])
  const out = rebasePage(base, moved, now)
  assert.equal(ids(out), 'a1,g1')
  assert.equal(out.strokes.find((s) => s.id === 'a1')!.points[0][0], 50)
})

test('rebasing onto the same copy changes nothing', () => {
  const p = page([st('a')])
  const next = page([])
  assert.equal(rebasePage(p, next, p), next)
})

test('palm rejection ignores touches while the pen is down and just after', () => {
  let t = 0
  const g = new PalmGuard(() => t)
  assert.equal(g.down({ pointerId: 1, pointerType: 'touch' }), false, 'finger works before any pen')
  g.up({ pointerId: 1, pointerType: 'touch' })
  assert.equal(g.down({ pointerId: 2, pointerType: 'pen' }), false)
  assert.equal(g.down({ pointerId: 3, pointerType: 'touch' }), true, 'palm while writing')
  assert.equal(g.move({ pointerId: 3, pointerType: 'touch' }), true, 'its moves stay ignored')
  t = 100
  g.up({ pointerId: 2, pointerType: 'pen' })
  assert.equal(g.up({ pointerId: 3, pointerType: 'touch' }), true)
  t = 100 + PALM_MS / 2
  assert.equal(g.down({ pointerId: 4, pointerType: 'touch' }), true, 'palm right after a stroke')
  g.up({ pointerId: 4, pointerType: 'touch' })
  t = 100 + PALM_MS * 3
  assert.equal(g.down({ pointerId: 5, pointerType: 'touch' }), false, 'fingers work again later')
  g.up({ pointerId: 5, pointerType: 'touch' })
  assert.equal(g.down({ pointerId: 6, pointerType: 'touch', width: 90, height: 70 }), true, 'a big contact is a palm once a pen was used')
  g.up({ pointerId: 6, pointerType: 'touch' })
  t += PALM_MS * 3
  g.move({ pointerId: 7, pointerType: 'pen' }) // pencil hovering
  assert.equal(g.down({ pointerId: 8, pointerType: 'touch' }), true, 'palm while the pencil hovers')
})
