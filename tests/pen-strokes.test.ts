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
