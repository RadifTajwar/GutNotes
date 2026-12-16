import { test } from 'node:test'
import assert from 'node:assert/strict'
import { StrokeInput, missedPenDown, keepsInkOnCancel, LATE_MOVE_MS } from '../src/lib/penstroke.js'

const pen = (pointerId: number, buttons = 1) => ({ pointerId, pointerType: 'pen', buttons })
const touch = (pointerId: number, buttons = 1) => ({ pointerId, pointerType: 'touch', buttons })

/** Writes "Radif" fast: one short stroke per letter, each with its own pointer id. */
function write(input: StrokeInput, letters: { id: number; lose?: 'down' | 'up' | 'cancel' }[]) {
  const saved: number[] = []
  for (const { id, lose } of letters) {
    if (lose !== 'down') {
      const r = input.down(pen(id), [id, 0, 0.5])
      if (r.finished) saved.push(r.finished[0][0])
    }
    for (let i = 1; i <= 5; i++) input.move(pen(id), [id, i, 0.5])
    if (lose === 'up') continue
    const p = input.end(pen(id), lose === 'cancel')
    if (p) saved.push(p[0][0])
  }
  return saved
}

test('a fast word keeps every letter on a clean pointer sequence', () => {
  assert.deepEqual(write(new StrokeInput(), [{ id: 1 }, { id: 2 }, { id: 3 }, { id: 4 }, { id: 5 }]), [1, 2, 3, 4, 5])
})

test('a Pencil stroke ended by pointercancel is kept (iPad Safari cancels fast strokes)', () => {
  assert.deepEqual(write(new StrokeInput(), [{ id: 1 }, { id: 2, lose: 'cancel' }, { id: 3 }]), [1, 2, 3])
})

test('a Pencil stroke whose pointerdown was lost starts on its first move', () => {
  const saved = write(new StrokeInput(), [{ id: 1 }, { id: 2, lose: 'down' }, { id: 3 }])
  assert.deepEqual(saved, [1, 2, 3])
})

test('a Pencil stroke whose pointerup was lost is saved when the next letter starts', () => {
  assert.deepEqual(write(new StrokeInput(), [{ id: 1, lose: 'up' }, { id: 2 }, { id: 3 }]), [1, 2, 3])
})

test('a cancelled touch stroke is still dropped (palm or gesture)', () => {
  const input = new StrokeInput()
  input.down(touch(1), [0, 0, 0.5])
  input.move(touch(1), [1, 1, 0.5])
  assert.equal(input.end(touch(1), true), null)
  assert.equal(keepsInkOnCancel({ pointerType: 'touch' }), false)
  assert.equal(keepsInkOnCancel({ pointerType: 'pen' }), true)
})

test('the pen takes over from a touch stroke, which was the palm', () => {
  const input = new StrokeInput()
  input.down(touch(1), [0, 0, 0.5])
  const r = input.down(pen(2), [9, 9, 0.5])
  assert.equal(r.started, true)
  assert.equal(r.finished, null, 'palm ink is not saved')
  assert.equal(input.down(touch(3), [0, 0, 0.5]).started, false, 'another finger does not steal the pen stroke')
  assert.deepEqual(input.end(pen(2), false), [[9, 9, 0.5]])
})

test('hover and stray moves right after a stroke do not start strokes', () => {
  let t = 0
  const input = new StrokeInput(() => t)
  assert.equal(input.move(pen(1, 0), [0, 0, 0]), null, 'hovering pencil')
  assert.equal(input.move(touch(2), [0, 0, 0.5]), null, 'finger move without a down')
  input.down(pen(3), [0, 0, 0.5])
  input.end(pen(3), false)
  t = LATE_MOVE_MS / 2
  assert.equal(input.move(pen(3), [1, 1, 0.5]), null, 'late move of the stroke that just ended')
  assert.equal(missedPenDown(pen(3), false, { pointerId: 3, at: 0 }, LATE_MOVE_MS * 2), true)
  assert.equal(missedPenDown(pen(4), true), false, 'a stroke is already open')
})

// ---------- scribble to erase vs. fast handwriting ----------
import { isScribble, scribbleCovers } from '../src/lib/geometry.js'
import type { Point, Stroke } from '../src/lib/types.js'

let seed = 7
const jit = (a: number) => (((seed = (seed * 16807) % 2147483647) / 2147483647) - 0.5) * 2 * a
const stroke = (points: Point[]): Stroke => ({ id: 's', tool: 'pen', color: '#000', size: 2, pressure: false, points, t: 0 }) as Stroke
/** A straight line sampled densely with sensor jitter, like a fast Pencil stroke at 240 Hz. */
const line = (x0: number, y0: number, x1: number, y1: number, n = 120, j = 2): Point[] =>
  Array.from({ length: n }, (_, i) => [x0 + ((x1 - x0) * i) / n + jit(j), y0 + ((y1 - y0) * i) / n + jit(j), 0.5])
/** A cursive "e" loop, densely sampled with jitter. */
const loopE = (x: number, y: number, n = 120, j = 2): Point[] =>
  Array.from({ length: n }, (_, i) => {
    const t = (i / n) * Math.PI * 2.2
    return [x + t * 4 + 8 * Math.sin(t) + jit(j), y - 8 * Math.cos(t) + jit(j), 0.5]
  })
/** Back and forth across a word: a real scribble. */
const zigzag = (x: number, y: number, w: number, h: number, passes = 8): Point[] => {
  const out: Point[] = []
  for (let p = 0; p < passes; p++) for (let i = 0; i <= 10; i++) out.push([x + (p % 2 ? w - (w * i) / 10 : (w * i) / 10), y + (h * (p + i / 10)) / passes, 0.5])
  return out
}

test('fast, densely sampled letters are not mistaken for a scribble', () => {
  for (let k = 0; k < 100; k++) {
    assert.equal(isScribble(line(0, 25, 25, 0)), false, 'second line of an x')
    assert.equal(isScribble(loopE(0, 0)), false, 'an e')
  }
})

test('a real scribble is still recognised', () => {
  assert.equal(isScribble(zigzag(0, 0, 60, 20)), true)
})

test('a scribble only erases ink it mostly covers', () => {
  const crossed = stroke(line(0, 0, 25, 25, 30, 0)) // first line of an x
  const word = stroke(line(0, 10, 60, 10, 60, 0))
  assert.equal(scribbleCovers(line(0, 25, 25, 0, 30, 0), crossed), false, 'crossing it is not covering it')
  assert.equal(scribbleCovers(zigzag(0, 0, 60, 20), word), true, 'scribbling over a word erases it')
  assert.equal(scribbleCovers(zigzag(200, 0, 60, 20), word), false, 'a scribble elsewhere does not')
})

import { keepLocalStrokes } from '../src/lib/rebase.js'
import type { Page } from '../src/lib/types.js'

test('a synced copy of the page does not drop letters still being saved', () => {
  const s = (id: string) => ({ ...stroke([[0, 0, 0.5]]), id })
  const pg = (ids: string[], removed: string[] = []): Page => ({ id: 'p', notebookId: 'n', template: 'blank', paperColor: 'white', strokes: ids.map(s), removedStrokeIds: removed }) as Page
  const ids = (p: Page) => p.strokes.map((x) => x.id).join(',')
  assert.equal(ids(keepLocalStrokes(pg(['r', 'e']), pg(['r']))), 'r,e', 'e is not saved yet: kept')
  assert.equal(ids(keepLocalStrokes(pg(['r', 'e']), pg(['r'], ['e']))), 'r', 'erased elsewhere: gone')
  assert.equal(ids(keepLocalStrokes(pg(['r']), pg(['r', 'g']))), 'r,g', "a collaborator's stroke arrives")
})
