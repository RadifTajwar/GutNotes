/** Notebook tags: short labels that cut across folders. */

/** Lower-cases, trims, drops a leading # and squashes spaces; '' when nothing is left. */
export function normalizeTag(raw: string) {
  return raw.trim().replace(/^#+/, '').replace(/\s+/g, ' ').toLowerCase().slice(0, 32)
}

/** Splits typed text such as "biology, #exam  week" on commas into clean, unique tags. */
export function parseTags(text: string) {
  return uniqueTags(text.split(','))
}

export function uniqueTags(tags: readonly string[]) {
  const out: string[] = []
  for (const t of tags) {
    const n = normalizeTag(t)
    if (n && !out.includes(n)) out.push(n)
  }
  return out
}

/** Every tag in use, most used first, then A to Z. */
export function allTags(notebooks: readonly { tags?: string[]; trashedAt?: number }[]) {
  const count = new Map<string, number>()
  for (const nb of notebooks) if (!nb.trashedAt) for (const t of nb.tags ?? []) count.set(t, (count.get(t) ?? 0) + 1)
  return [...count.entries()].sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0])).map(([tag, n]) => ({ tag, count: n }))
}

/** True when a search matches one of the notebook's tags ("#bio" matches only tags that start with "bio"). */
export function tagMatches(tags: readonly string[] | undefined, query: string) {
  if (!tags?.length) return false
  const q = query.trim().toLowerCase()
  if (!q) return false
  if (q.startsWith('#')) {
    const n = normalizeTag(q)
    return !!n && tags.some((t) => t.startsWith(n))
  }
  return tags.some((t) => t.includes(q))
}
