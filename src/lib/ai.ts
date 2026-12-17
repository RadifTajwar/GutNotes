import { api } from './api'
import { pageLines } from './search'
import { renderPage } from './render'
import { pageH, pageW, type Page } from './types'

/** Client side of the AI features. The server talks to Gemini; we only send what each request needs. */
export interface AiInfo {
  enabled: boolean
  provider: string | null
  audio: boolean
}

let info: Promise<AiInfo> | null = null
export function aiInfo() {
  info ??= api<AiInfo>('/ai/info').catch(() => {
    info = null
    return { enabled: false, provider: null, audio: false }
  })
  return info
}

export interface Img {
  mime: string
  data: string
}

/** Draws a canvas on white and returns a base64 JPEG no bigger than maxSide pixels. */
export function canvasToImage(c: HTMLCanvasElement, maxSide = 1400): Img {
  const s = Math.min(1, maxSide / Math.max(c.width, c.height, 1))
  const out = document.createElement('canvas')
  out.width = Math.max(1, Math.round(c.width * s))
  out.height = Math.max(1, Math.round(c.height * s))
  const ctx = out.getContext('2d')!
  ctx.fillStyle = '#fff'
  ctx.fillRect(0, 0, out.width, out.height)
  ctx.drawImage(c, 0, 0, out.width, out.height)
  return { mime: 'image/jpeg', data: out.toDataURL('image/jpeg', 0.85).split(',')[1] }
}

export async function pageImage(page: Page, maxSide = 1400): Promise<Img> {
  const scale = Math.min(2, maxSide / Math.max(pageW(page), pageH(page)))
  return canvasToImage(await renderPage(page, scale), maxSide)
}

/** The readable text of a page: typed text, PDF text and recognised handwriting, top to bottom. */
export async function pageText(page: Page) {
  const lines = await pageLines(page)
  lines.sort((a, b) => a.y - b.y || a.x - b.x)
  return lines.map((l) => l.t).join('\n')
}

const hasMarks = (p: Page) => p.strokes.length > 0 || (p.images?.length ?? 0) > 0 || !!p.pdf

export interface Source {
  ref: string
  text: string
}

/**
 * Text of each page tagged [pN], plus pictures of up to `maxImages` pages whose writing couldn't be
 * read as text (drawings, unrecognised handwriting), preferring the pages listed first in `prefer`.
 */
export async function gatherSources(pages: Page[], indexes: number[], maxImages = 4) {
  const sources: Source[] = []
  const images: (Img & { ref: string })[] = []
  for (const i of indexes) {
    const p = pages[i]
    if (!p) continue
    const text = await pageText(p)
    if (text.trim()) sources.push({ ref: `p${i + 1}`, text })
    const sparse = text.length < 40 + p.strokes.length * 2
    if (images.length < maxImages && hasMarks(p) && sparse) images.push({ ref: `p${i + 1}`, ...(await pageImage(p, 1100)) })
  }
  return { sources, images }
}

export async function joinedText(pages: Page[], indexes: number[]) {
  const out: string[] = []
  for (const i of indexes) {
    const t = pages[i] && (await pageText(pages[i]))
    if (t?.trim()) out.push(`[Page ${i + 1}]\n${t}`)
  }
  return out.join('\n\n')
}

export const askAi = (question: string, sources: Source[], images: (Img & { ref: string })[]) =>
  api<{ answer: string }>('/ai/ask', { method: 'POST', body: { question, sources, images } }).then((r) => r.answer)

export const summarize = (title: string, text: string, kind: 'notes' | 'recording' = 'notes') =>
  api<{ summary: string }>('/ai/summary', { method: 'POST', body: { title, text, kind } }).then((r) => r.summary)

export type TextOp = 'shorten' | 'expand' | 'summarize' | 'fix' | 'formal' | 'friendly' | 'simple' | 'bullets'
export const TEXT_OPS: { id: TextOp; label: string }[] = [
  { id: 'fix', label: 'Fix spelling and grammar' },
  { id: 'shorten', label: 'Make shorter' },
  { id: 'expand', label: 'Make longer' },
  { id: 'summarize', label: 'Summarize' },
  { id: 'bullets', label: 'Turn into a list' },
  { id: 'simple', label: 'Simpler words' },
  { id: 'formal', label: 'More formal' },
  { id: 'friendly', label: 'More friendly' },
]
export const rewrite = (op: TextOp, text: string) => api<{ text: string }>('/ai/text', { method: 'POST', body: { op, text } }).then((r) => r.text)

export const spellcheck = (words: string[], context?: string) =>
  api<{ fixes: { from: string; to: string }[] }>('/ai/spell', { method: 'POST', body: { words, context } }).then((r) => r.fixes)

export const readMath = (image: Img, check = false) => api<{ latex: string; ok: boolean; note: string }>('/ai/math', { method: 'POST', body: { image, check } })

export const makeQuiz = (text: string, count: number) =>
  api<{ cards: { front: string; back: string }[] }>('/ai/quiz', { method: 'POST', body: { text, count } }).then((r) => r.cards)

export interface MapNode {
  title: string
  children?: MapNode[]
}
export const makeMindMap = (body: { text?: string; prompt?: string }) => api<{ map: MapNode }>('/ai/diagram', { method: 'POST', body }).then((r) => r.map)

export async function blobToBase64(b: Blob) {
  const buf = new Uint8Array(await b.arrayBuffer())
  let s = ''
  for (let i = 0; i < buf.length; i += 0x8000) s += String.fromCharCode(...buf.subarray(i, i + 0x8000))
  return btoa(s)
}

/** Largest recording we send (the request limit is ~4 MB after base64). */
export const MAX_AUDIO_BYTES = 2_800_000

export async function transcribe(audio: Blob) {
  if (audio.size > MAX_AUDIO_BYTES) throw new Error('This recording is too long to transcribe (about 10 minutes is the limit).')
  const mime = (audio.type || 'audio/webm').split(';')[0]
  return api<{ transcript: string; summary: string }>('/ai/transcribe', { method: 'POST', body: { audio: { mime, data: await blobToBase64(audio) } } })
}

/** Turns the AI's Markdown into plain paragraphs for text pages. */
export function markdownToPlain(md: string) {
  return md
    .replace(/\r/g, '')
    .replace(/^#{1,6}\s*/gm, '')
    .replace(/^\s*[-*]\s+/gm, '• ')
    .replace(/\*\*(.+?)\*\*/g, '$1')
    .replace(/(?<!\*)\*(?!\s)(.+?)\*/g, '$1')
    .replace(/`([^`]+)`/g, '$1')
    .trim()
}

export type Verdict = 'correct' | 'partial' | 'wrong'
export interface WorkMark {
  /** [top, left, bottom, right], 0-1000 of the page picture. */
  box: [number, number, number, number]
  verdict: Verdict
  label: string
  comment: string
  detail: string
}
export interface WorkReport {
  subject: string
  summary: string
  score: { got: number; total: number } | null
  marks: WorkMark[]
}
/** Has the AI tutor mark the handwritten answers on a page picture. */
export const markWork = (image: Img, mode: 'hints' | 'answers', context = '') =>
  api<WorkReport>('/ai/mark', { method: 'POST', body: { image, mode, context } })
