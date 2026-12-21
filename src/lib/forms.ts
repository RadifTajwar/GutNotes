import type { Page, TextBox } from './types'

/**
 * Filling in PDF forms. Each answer is stored as an ordinary text box with the
 * id `form:<field id>`, so it syncs, prints, exports and searches like any
 * other text, and the PDF file itself is never changed.
 */
export interface FormField {
  /** The PDF annotation id, unique within its page. */
  id: string
  name: string
  kind: 'text' | 'check' | 'radio' | 'choice'
  /** Box in page units. */
  x: number
  y: number
  w: number
  h: number
  multiline?: boolean
  options?: string[]
  /** What the PDF already says (shown by the PDF itself). */
  value?: string
  readOnly?: boolean
}

export const CHECK = '✓'
export const RADIO = '●'
export const formBoxId = (f: Pick<FormField, 'id'>) => `form:${f.id}`

export const isFormBox = (t: Pick<TextBox, 'id'>) => t.id.startsWith('form:')

/** The answer typed into a field here, or undefined when it hasn't been filled in. */
export function fieldValue(page: Page, f: FormField) {
  return page.texts?.find((t) => t.id === formBoxId(f))?.text
}

/** Where the answer's text box goes and how big its text is. */
export function answerBox(f: FormField, text: string, color = '#1d2a6b'): TextBox {
  const mark = f.kind === 'check' || f.kind === 'radio'
  if (mark) {
    const size = Math.max(8, Math.min(f.h, f.w) * 0.8)
    return { id: formBoxId(f), x: f.x, y: f.y + (f.h - size * 1.25) / 2, w: f.w, text, color, size, font: 'sans', align: 'center' }
  }
  const size = f.multiline ? Math.max(8, Math.min(13, f.h / 3)) : Math.max(8, Math.min(15, f.h * 0.62))
  const y = f.multiline ? f.y + 2 : f.y + (f.h - size * 1.25) / 2
  return { id: formBoxId(f), x: f.x + 2, y, w: Math.max(10, f.w - 4), text, color, size, font: 'sans' }
}

/**
 * The page with a field answered. An empty answer removes it. Ticking a radio
 * button clears the others with the same name.
 */
export function setFieldValue(page: Page, f: FormField, value: string, all: FormField[] = []): Page {
  const id = formBoxId(f)
  let texts = (page.texts ?? []).filter((t) => t.id !== id)
  if (f.kind === 'radio' && value) {
    const group = new Set(all.filter((o) => o.kind === 'radio' && o.name === f.name && o.id !== f.id).map(formBoxId))
    texts = texts.filter((t) => !group.has(t.id))
  }
  if (value) {
    const old = page.texts?.find((t) => t.id === id)
    texts.push({ ...answerBox(f, value, old?.color), ...(old ? { color: old.color } : {}) })
  }
  return { ...page, texts }
}
