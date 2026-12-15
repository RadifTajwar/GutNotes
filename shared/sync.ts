/**
 * Types and merge rules shared by the browser and the API, so both sides
 * resolve conflicts the same way.
 */

export type ItemKind = 'folder' | 'notebook' | 'page' | 'settings'

/** One record travelling between a device and the server. */
export interface SyncItem {
  kind: ItemKind
  id: string
  /** The record itself (Folder, Notebook or Page). null when deleted. */
  data: Record<string, unknown> | null
  /** Client clock (ms) of the last edit, used for last-writer-wins. */
  updatedAt: number
  deleted: boolean
}

export interface PullResponse {
  items: SyncItem[]
  cursor: number
  hasMore: boolean
}

interface StrokeLike {
  id: string
}
interface PageLike {
  strokes?: StrokeLike[]
  removedStrokeIds?: string[]
  [k: string]: unknown
}
interface NotebookLike {
  pageIds?: string[]
  [k: string]: unknown
}

/** Keep `first`'s order, then add anything only `second` has. */
function unionIds(first: string[], second: string[]) {
  const seen = new Set(first)
  return [...first, ...second.filter((id) => !seen.has(id))]
}

/**
 * Merge two versions of the same record.
 * - Deletion is final: ids are never reused, so a tombstone always wins.
 * - Pages: strokes from both sides are kept (matched by id) unless erased,
 *   so drawing on two devices at once loses nothing. When in doubt (an erase
 *   on one side, an undo on the other) ink is kept rather than lost.
 * - Notebooks: page lists are unioned so pages added on two devices both
 *   survive (deleted pages are tombstoned separately and filtered on read).
 * - The "files" settings record (file id → cloud key) is a union, so files
 *   uploaded from two devices at once are both remembered.
 * - Everything else: last writer wins by updatedAt.
 */
export function mergeItems(a: SyncItem, b: SyncItem): SyncItem {
  const [newer, older] = b.updatedAt >= a.updatedAt ? [b, a] : [a, b]
  const updatedAt = Math.max(a.updatedAt, b.updatedAt)
  if (a.deleted || b.deleted) return { ...newer, data: null, deleted: true, updatedAt }
  if (!newer.data || !older.data) return { ...newer, updatedAt }

  if (newer.kind === 'page') {
    const n = newer.data as PageLike
    const o = older.data as PageLike
    // A stroke the newer side still has (e.g. an erase that was undone) stays,
    // even if the older side had it marked as erased.
    const newerHas = new Set((n.strokes ?? []).map((s) => s.id))
    const removed = unionIds(n.removedStrokeIds ?? [], (o.removedStrokeIds ?? []).filter((id) => !newerHas.has(id)))
    const gone = new Set(removed)
    const byId = new Map<string, StrokeLike>()
    for (const s of [...(n.strokes ?? []), ...(o.strokes ?? [])]) if (!byId.has(s.id)) byId.set(s.id, s)
    const order = unionIds(
      (n.strokes ?? []).map((s) => s.id),
      (o.strokes ?? []).map((s) => s.id),
    )
    const strokes = order.filter((id) => !gone.has(id)).map((id) => byId.get(id)!)
    return { ...newer, updatedAt, data: { ...n, strokes, removedStrokeIds: removed } }
  }

  if (newer.kind === 'notebook') {
    const n = newer.data as NotebookLike
    const o = older.data as NotebookLike
    return { ...newer, updatedAt, data: { ...n, pageIds: unionIds(n.pageIds ?? [], o.pageIds ?? []) } }
  }

  if (newer.kind === 'settings' && newer.id === 'files') {
    return { ...newer, updatedAt, data: { ...older.data, ...newer.data } }
  }

  return { ...newer, updatedAt }
}
