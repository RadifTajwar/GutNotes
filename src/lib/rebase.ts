import type { Page } from './types'

type Keyed = { id: string }
const LISTS = ['strokes', 'texts', 'images', 'links', 'tapes', 'stickies'] as const

/**
 * Three-way merge of one list of items with ids.
 * `base` is what a local change started from, `next` is the local result and
 * `cur` is what the page holds now (it may have items a collaborator added or
 * removed meanwhile). Local edits win; collaborators' changes are kept.
 */
function mergeList<T extends Keyed>(base: T[] = [], next: T[] = [], cur: T[] = []): T[] {
  const inBase = new Map(base.map((x) => [x.id, x]))
  const inCur = new Set(cur.map((x) => x.id))
  const inNext = new Set(next.map((x) => x.id))
  // Erased elsewhere and untouched here: stays erased.
  const out = next.filter((x) => !(inBase.get(x.id) === x && !inCur.has(x.id)))
  // Added elsewhere while the local change was in progress: kept.
  for (const x of cur) if (!inBase.has(x.id) && !inNext.has(x.id)) out.push(x)
  return out
}

/**
 * Applies the change base → next on top of `cur`, so ink a collaborator drew
 * (or erased) after `base` was taken is not undone by a local edit, an undo,
 * or a lasso move that started from an older copy of the page.
 */
export function rebasePage(base: Page, next: Page, cur: Page): Page {
  if (base === cur) return next
  const out: Page = { ...next }
  for (const k of LISTS) {
    const b = base[k] as Keyed[] | undefined
    const n = next[k] as Keyed[] | undefined
    const c = cur[k] as Keyed[] | undefined
    if (!b && !n && !c) continue
    if (b === n && n !== undefined) {
      // This list wasn't touched locally: take the current one.
      ;(out as unknown as Record<string, unknown>)[k] = c
      continue
    }
    ;(out as unknown as Record<string, unknown>)[k] = mergeList(b, n, c)
  }
  return out
}

/**
 * A synced copy of a page (`fresh`, read back from local storage after a sync)
 * replacing what's on screen (`local`). Strokes drawn here that the synced
 * copy doesn't have yet (still being saved, or drawn while the sync ran) are
 * kept, unless the synced copy says they were erased. Without this, writing
 * fast while a sync lands made just-written letters vanish.
 */
export function keepLocalStrokes(local: Page, fresh: Page): Page {
  const have = new Set(fresh.strokes.map((s) => s.id))
  const erased = new Set(fresh.removedStrokeIds ?? [])
  const missing = local.strokes.filter((s) => !have.has(s.id) && !erased.has(s.id))
  return missing.length ? { ...fresh, strokes: [...fresh.strokes, ...missing] } : fresh
}
