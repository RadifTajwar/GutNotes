import type { Point, Stroke } from './types'

/** A saved signature: pen strokes scaled to fit SIGN_W wide, starting at 0,0. Synced with the other settings. */
export interface Signature {
  id: string
  strokes: Point[][]
  w: number
  h: number
}

export const SIGN_KEY = 'gutnotes.signatures'
/** Width of a signature when it's put on a page, in page units (about 5.8 cm). */
export const SIGN_W = 220
const MAX = 6

export function loadSignatures(): Signature[] {
  try {
    const v = JSON.parse(localStorage.getItem(SIGN_KEY) ?? '[]')
    return Array.isArray(v) ? v : []
  } catch {
    return []
  }
}

export function saveSignatures(list: Signature[]) {
  localStorage.setItem(SIGN_KEY, JSON.stringify(list.slice(0, MAX)))
  window.dispatchEvent(new Event('gutnotes:settings'))
}

const round = (n: number) => Math.round(n * 10) / 10

/** Moves drawn strokes to start at 0,0 and scales them to SIGN_W wide. Null when nothing was drawn. */
export function normalizeSignature(lines: Point[][], id: string): Signature | null {
  const pts = lines.flat()
  if (pts.length < 2) return null
  const xs = pts.map((p) => p[0])
  const ys = pts.map((p) => p[1])
  const x0 = Math.min(...xs)
  const y0 = Math.min(...ys)
  const w = Math.max(...xs) - x0
  const h = Math.max(...ys) - y0
  if (Math.max(w, h) < 4) return null
  const k = SIGN_W / Math.max(w, h * 2.5)
  return {
    id,
    strokes: lines.filter((l) => l.length).map((l) => l.map(([x, y, p]) => [round((x - x0) * k), round((y - y0) * k), round(p * 100) / 100] as Point)),
    w: round(w * k),
    h: round(h * k),
  }
}

/** The signature as pen strokes, ready to place on a page. */
export function signatureStrokes(sig: Signature, color: string, makeId: () => string): Stroke[] {
  return sig.strokes.map((points) => ({ id: makeId(), tool: 'pen', pen: 'ball', color, size: 2.2, pressure: true, points }))
}
