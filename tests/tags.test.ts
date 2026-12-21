import { test } from 'node:test'
import assert from 'node:assert/strict'
import { allTags, normalizeTag, parseTags, tagMatches } from '../src/lib/tags.js'

test('tags are cleaned and de-duplicated', () => {
  assert.equal(normalizeTag('  #Exam   Week '), 'exam week')
  assert.deepEqual(parseTags('Biology, #exam, biology, , #'), ['biology', 'exam'])
})

test('allTags counts tags across notebooks and skips the trash', () => {
  const r = allTags([{ tags: ['b', 'a'] }, { tags: ['a'] }, { tags: ['z'], trashedAt: 1 }, {}])
  assert.deepEqual(r, [{ tag: 'a', count: 2 }, { tag: 'b', count: 1 }])
})

test('search matches tags, with # meaning tag prefix', () => {
  assert.ok(tagMatches(['biology'], 'olog'))
  assert.ok(tagMatches(['biology'], '#bio'))
  assert.ok(!tagMatches(['biology'], '#olog'))
  assert.ok(!tagMatches(undefined, 'x'))
})
