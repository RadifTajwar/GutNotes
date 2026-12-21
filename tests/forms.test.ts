import { test } from 'node:test'
import assert from 'node:assert/strict'
import { CHECK, RADIO, fieldValue, setFieldValue, type FormField } from '../src/lib/forms.js'
import { normalizeSignature, signatureStrokes, SIGN_W } from '../src/lib/signature.js'
import type { Page } from '../src/lib/types.js'

const page: Page = { id: 'p', notebookId: 'n', template: 'blank', paperColor: 'white', strokes: [], texts: [{ id: 't1', x: 0, y: 0, w: 10, text: 'mine', color: '#000', size: 12, font: 'sans' }] }
const name: FormField = { id: '11R', name: 'student.name', kind: 'text', x: 100, y: 50, w: 300, h: 22 }
const yes: FormField = { id: '20R', name: 'lunch', kind: 'radio', x: 100, y: 90, w: 14, h: 14 }
const no: FormField = { id: '21R', name: 'lunch', kind: 'radio', x: 140, y: 90, w: 14, h: 14 }

test('answers are text boxes inside the field, and clearing removes them', () => {
  const filled = setFieldValue(page, name, 'Maya')
  assert.equal(fieldValue(filled, name), 'Maya')
  const box = filled.texts!.find((t) => t.id === 'form:11R')!
  assert.ok(box.x >= name.x && box.x + box.w <= name.x + name.w)
  assert.ok(box.y >= name.y && box.y + box.size <= name.y + name.h)
  assert.equal(filled.texts!.length, 2)
  const cleared = setFieldValue(filled, name, '')
  assert.equal(fieldValue(cleared, name), undefined)
  assert.deepEqual(cleared.texts!.map((t) => t.id), ['t1'])
})

test('a radio button clears the others in its group', () => {
  const a = setFieldValue(page, yes, RADIO, [yes, no])
  const b = setFieldValue(a, no, RADIO, [yes, no])
  assert.equal(fieldValue(b, yes), undefined)
  assert.equal(fieldValue(b, no), RADIO)
  assert.equal(setFieldValue(page, { ...yes, kind: 'check' }, CHECK).texts!.at(-1)!.align, 'center')
})

test('signatures are moved to 0,0 and scaled to a set width', () => {
  const sig = normalizeSignature([[[50, 50, 0.5], [150, 70, 0.5]], [[60, 90, 0.5], [90, 60, 0.6]]], 's')!
  assert.equal(sig.w, SIGN_W)
  assert.deepEqual(sig.strokes[0][0], [0, 0, 0.5])
  assert.equal(normalizeSignature([[[1, 1, 0.5]]], 'x'), null)
  const strokes = signatureStrokes(sig, '#123', () => 'id')
  assert.equal(strokes.length, 2)
  assert.equal(strokes[0].color, '#123')
})
