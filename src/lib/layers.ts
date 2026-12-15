import type { Notebook, Page } from './types'

/** Ids of hidden layers ('' = the base layer). */
export function hiddenLayers(nb: Notebook | null) {
  const s = new Set<string>()
  if (!nb) return s
  if (nb.baseHidden) s.add('')
  for (const l of nb.layers ?? []) if (l.hidden) s.add(l.id)
  return s
}

const layerOf = (x: { layer?: string }) => x.layer ?? ''

/** A page with only the given layers' items (others are dropped). */
export function onlyLayers(page: Page, keep: (layer: string) => boolean): Page {
  const strokes = page.strokes.filter((s) => keep(layerOf(s)))
  const texts = page.texts?.filter((t) => keep(layerOf(t)))
  const images = page.images?.filter((i) => keep(layerOf(i)))
  if (strokes.length === page.strokes.length && texts?.length === page.texts?.length && images?.length === page.images?.length) return page
  return { ...page, strokes, texts, images }
}

export const withoutHidden = (page: Page, hidden: Set<string>) => (hidden.size ? onlyLayers(page, (l) => !hidden.has(l)) : page)
export const isHidden = (x: { layer?: string }, hidden: Set<string>) => hidden.size > 0 && hidden.has(layerOf(x))

/** Puts items that are new in `next` (not in `prev`) on the active layer. */
export function tagNew(prev: Page, next: Page, layer: string): Page {
  if (!layer) return next
  const had = new Set([...prev.strokes.map((s) => s.id), ...(prev.texts ?? []).map((t) => t.id), ...(prev.images ?? []).map((i) => i.id)])
  const tag = <T extends { id: string; layer?: string }>(x: T): T => (had.has(x.id) || x.layer !== undefined ? x : { ...x, layer })
  return { ...next, strokes: next.strokes.map(tag), texts: next.texts?.map(tag), images: next.images?.map(tag) }
}

/** Layer stacking order: base layer 0, then each extra layer upward. */
export function layerOrder(nb: Notebook | null) {
  const m = new Map<string, number>([['', 0]])
  nb?.layers?.forEach((l, i) => m.set(l.id, i + 1))
  return m
}

/** What a page looks like with its layers applied: hidden layers left out, items stacked by layer. */
export function layerView(page: Page, hidden: Set<string>, order: Map<string, number>): Page {
  const p = withoutHidden(page, hidden)
  if (order.size < 2) return p
  const rank = (x: { layer?: string }) => order.get(layerOf(x)) ?? 0
  const sort = <T extends { layer?: string }>(a?: T[]) => (a && a.some((x) => x.layer) ? [...a].sort((x, y) => rank(x) - rank(y)) : a)
  return { ...p, strokes: sort(p.strokes)!, texts: sort(p.texts), images: sort(p.images) }
}
