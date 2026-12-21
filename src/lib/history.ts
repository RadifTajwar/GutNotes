import { openDB, type DBSchema, type IDBPDatabase } from 'idb'
import type { Page, Stroke } from './types'

/**
 * Page version history. Every so often a saved page is copied into its own
 * small database on this device, so an earlier state of the page can be looked
 * at and brought back. Nothing here is synced; the notebook store is unchanged.
 */
export interface PageVersion {
  /** `${pageId}:${at}` */
  key: string
  pageId: string
  notebookId: string
  at: number
  /** Fingerprint of the content, to skip saving the same state twice. */
  sig: string
  page: Page
  /** Still taking in edits: later saves within VERSION_EVERY_MS overwrite it. */
  open?: boolean
}

interface HistoryDB extends DBSchema {
  versions: { key: string; value: PageVersion; indexes: { byPage: string } }
}

/** A new version is kept at most this often while someone keeps writing on a page. */
export const VERSION_EVERY_MS = 5 * 60_000
/** Newest versions kept per page. */
export const KEEP_PER_PAGE = 40
/** Older versions are dropped after this long, except the newest few. */
export const KEEP_FOR_MS = 60 * 24 * 60 * 60_000
const ALWAYS_KEEP = 5

let dbp: Promise<IDBPDatabase<HistoryDB>> | null = null
const hdb = () =>
  (dbp ??= openDB<HistoryDB>('gutnotes-history', 1, {
    upgrade(d) {
      d.createObjectStore('versions', { keyPath: 'key' }).createIndex('byPage', 'pageId')
    },
  }))

/** The parts of a page a person sees; sync bookkeeping and OCR are left out. */
export function contentSig(p: Page) {
  const { ocr: _ocr, removedStrokeIds: _r, ...rest } = p
  const s = JSON.stringify(rest)
  // FNV-1a over the JSON plus its length is plenty to tell states apart.
  let h = 0x811c9dc5
  for (let i = 0; i < s.length; i++) h = Math.imul(h ^ s.charCodeAt(i), 0x01000193)
  return `${s.length}:${(h >>> 0).toString(36)}`
}

/**
 * What to do with a newly saved state, given the newest stored version:
 * 'skip' (same content), 'update' (still within the newest version's window,
 * so it is overwritten and ends up holding the last state of that window) or
 * 'new' (start a new version).
 */
export function nextStep(last: Pick<PageVersion, 'at' | 'sig' | 'open'> | undefined, sig: string, now: number): 'skip' | 'update' | 'new' {
  if (last?.sig === sig) return 'skip'
  if (last?.open && now - last.at < VERSION_EVERY_MS) return 'update'
  return 'new'
}

const count = (p: Page) => p.strokes.length + (p.texts?.length ?? 0) + (p.images?.length ?? 0) + (p.stickies?.length ?? 0) + (p.tapes?.length ?? 0)

/** True when a save drops a lot of what was on the page (clearing it, a big erase or cut). */
export function bigLoss(before: Page, after: Page) {
  const lost = count(before) - count(after)
  if (lost > 0 && count(after) === 0) return true
  return lost >= Math.max(3, Math.ceil(count(before) * 0.3))
}

/** Keys of versions to drop: beyond the newest KEEP_PER_PAGE, or old (but never the newest few). */
export function pruneKeys(versions: Pick<PageVersion, 'key' | 'at'>[], now: number) {
  const sorted = [...versions].sort((a, b) => b.at - a.at)
  return sorted.filter((v, i) => i >= KEEP_PER_PAGE || (i >= ALWAYS_KEEP && now - v.at > KEEP_FOR_MS)).map((v) => v.key)
}

/** Newest version per page, so most saves need no database read. */
const newest = new Map<string, PageVersion | null>()

async function latest(d: IDBPDatabase<HistoryDB>, pageId: string) {
  if (newest.has(pageId)) return newest.get(pageId) ?? undefined
  const all = await d.getAllFromIndex('versions', 'byPage', pageId)
  const last = all.reduce<PageVersion | undefined>((a, v) => (!a || v.at > a.at ? v : a), undefined)
  newest.set(pageId, last ?? null)
  return last
}

async function add(d: IDBPDatabase<HistoryDB>, p: Page, at: number, open: boolean) {
  const v: PageVersion = { key: `${p.id}:${at}`, pageId: p.id, notebookId: p.notebookId, at, sig: contentSig(p), page: p, open }
  const all = await d.getAllKeysFromIndex('versions', 'byPage', p.id)
  const tx = d.transaction('versions', 'readwrite')
  tx.store.put(v)
  const metas = all.map((k) => ({ key: k, at: Number(k.slice(k.lastIndexOf(':') + 1)) }))
  for (const k of pruneKeys([...metas, v], at)) tx.store.delete(k)
  await tx.done
  return v
}

let lastAt = 0
const stamp = () => (lastAt = Math.max(Date.now(), lastAt + 1))

/**
 * Called after pages are saved, with the stored copies from before the save
 * when known. Within a few minutes of writing, the newest version keeps being
 * updated, so each version is how the page looked at the end of a stretch of
 * work. Before a save that wipes out much of a page, the page as it was is
 * kept as its own version.
 */
export async function recordVersions(pages: Page[], before: Map<string, Page> = new Map(), opts: { force?: boolean } = {}) {
  try {
    const d = await hdb()
    for (const p of pages) {
      const prev = before.get(p.id)
      let last = await latest(d, p.id)
      if (prev && bigLoss(prev, p)) {
        // Keep the page as it was before the loss as a finished version of its own.
        if (last?.sig === contentSig(prev)) {
          if (last.open) await d.put('versions', (last = { ...last, open: false }))
        } else last = await add(d, prev, stamp(), false)
      }
      const sig = contentSig(p)
      if (!last && !count(p)) continue // a blank new page isn't worth a version
      const step = opts.force ? (last?.sig === sig ? 'skip' : 'new') : nextStep(last, sig, Date.now())
      if (step === 'skip') {
        if (opts.force && last?.open) {
          last = { ...last, open: false }
          await d.put('versions', last)
        }
      } else if (step === 'update' && last) {
        last = { ...last, sig, page: p }
        await d.put('versions', last)
      } else {
        last = await add(d, p, stamp(), !opts.force)
      }
      newest.set(p.id, last ?? null)
    }
  } catch {
    // History is a convenience; private browsing or a full disk must never block saving.
  }
}

/** Versions of a page, newest first. */
export async function listVersions(pageId: string) {
  const all = await (await hdb()).getAllFromIndex('versions', 'byPage', pageId)
  return all.sort((a, b) => b.at - a.at)
}

/**
 * The page as it should be saved to bring `old` back over `current`. Ink that
 * was erased since gets fresh ids, so sync on other devices (which remembers
 * those ids as erased) shows it again instead of dropping it.
 */
export function restoredPage(current: Page, old: Page, makeId: () => string): Page {
  const erased = new Set(current.removedStrokeIds ?? [])
  const ids = new Map<string, string>()
  for (const s of old.strokes) if (erased.has(s.id)) ids.set(s.id, makeId())
  const mapId = (id?: string) => (id && ids.get(id)) || id
  const strokes: Stroke[] = old.strokes.map((s) => {
    const id = ids.get(s.id) ?? s.id
    const link = s.link && { ...s.link, from: mapId(s.link.from), to: mapId(s.link.to) }
    return { ...s, id, ...(link ? { link } : {}) }
  })
  return { ...old, id: current.id, notebookId: current.notebookId, strokes, removedStrokeIds: current.removedStrokeIds }
}

/** Forget every version (sign-out, another account signing in). */
export async function wipeHistory() {
  newest.clear()
  try {
    await (await hdb()).clear('versions')
  } catch {
    // nothing stored
  }
}
