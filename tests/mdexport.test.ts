import { test } from 'node:test'
import assert from 'node:assert/strict'
import { notebookMarkdown, textBoxMarkdown } from '../src/lib/mdexport.js'
import type { Page, TextBox } from '../src/lib/types.js'

const box = (text: string, y: number, list?: TextBox['list']): TextBox => ({ id: text, x: 10, y, w: 200, text, color: '#000', size: 14, font: 'sans', ...(list ? { list } : {}) })
const page = (id: string, extra: Partial<Page>): Page => ({ id, notebookId: 'n', template: 'lined', paperColor: 'white', strokes: [], ...extra })

test('lists and line breaks in text boxes become Markdown', () => {
  assert.equal(textBoxMarkdown({ text: 'milk\neggs\n', list: 'bullet' }), '- milk\n- eggs')
  assert.equal(textBoxMarkdown({ text: 'a\nb', list: 'number' }), '1. a\n2. b')
  assert.equal(textBoxMarkdown({ text: 'one\ntwo' }), 'one  \ntwo')
})

test('a notebook becomes one Markdown file with a section and picture per page', () => {
  const pages = [
    page('p1', { texts: [box('Second', 300), box('First', 100)], ocr: { key: 'k', lang: 'eng', lines: [{ t: 'photosynthesis notes', x: 0, y: 0, w: 1, h: 1 }, { t: 'First', x: 0, y: 0, w: 1, h: 1 }] } }),
    page('p2', { stickies: [{ id: 's', x: 0, y: 0, w: 1, h: 1, color: '#ff0', text: 'Ask about\nquiz', rotation: 0 }] }),
  ]
  const md = notebookMarkdown('Biology', pages, { outline: [{ id: 'o', title: 'Cells', pageId: 'p1' }], images: (i) => `images/${i}.png` })
  assert.match(md, /^# Biology\n/)
  assert.ok(md.indexOf('## Cells') < md.indexOf('![Cells](images/0.png)'))
  assert.ok(md.indexOf('First') < md.indexOf('Second'))
  assert.match(md, /\*Handwriting \(recognised\):\*\n\nphotosynthesis notes\n/)
  assert.match(md, /## Page 2\n\n!\[Page 2\]\(images\/1.png\)\n\n> Ask about\n> quiz/)
  assert.equal(md.split('---').length, 2)
})
