import { Hono } from 'hono'
import { and, asc, eq, gt, inArray, sql } from 'drizzle-orm'
import { z } from 'zod'
import { mergeItems, type SyncItem } from '../../shared/sync.js'
import { db, schema } from '../db/client.js'
import { requireAuth, type AppEnv } from '../http.js'
import { json, query } from '../validate.js'

const MAX_BATCH = 200
const PULL_LIMIT = 500

const item = z.object({
  kind: z.enum(['folder', 'notebook', 'page', 'settings']),
  id: z.string().min(1).max(64).regex(/^[\w-]+$/),
  data: z.record(z.string(), z.unknown()).nullable(),
  updatedAt: z.number().int().nonnegative(),
  deleted: z.boolean(),
})

export const sync = new Hono<AppEnv>()
sync.use(requireAuth)

/**
 * Upload local changes. Each one is merged with the server copy (see
 * shared/sync.ts) and gets a new sequence number so other devices pull it.
 */
sync.post('/push', json(z.object({ items: z.array(item).max(MAX_BATCH) })), async (c) => {
  const userId = c.get('session').userId
  const incoming = c.req.valid('json').items as SyncItem[]
  if (!incoming.length) return c.json({ ok: true, count: 0 })

  await (await db()).transaction(async (tx) => {
    // One writer per user at a time, so sequence numbers commit in order
    // and a concurrent pull can never skip a change.
    await tx.execute(sql`select pg_advisory_xact_lock(hashtext(${userId}))`)
    const ids = incoming.map((i) => i.id)
    const existing = await tx
      .select()
      .from(schema.items)
      .where(and(eq(schema.items.userId, userId), inArray(schema.items.id, ids)))
    const byId = new Map(existing.map((r) => [r.id, r]))

    for (const inc of incoming) {
      const cur = byId.get(inc.id)
      const merged = cur
        ? mergeItems(
            { kind: cur.kind, id: cur.id, data: cur.data as SyncItem['data'], updatedAt: cur.updatedAt, deleted: cur.deleted },
            inc,
          )
        : inc
      const row = {
        userId,
        id: merged.id,
        kind: cur?.kind ?? merged.kind,
        data: merged.deleted ? null : merged.data,
        updatedAt: merged.updatedAt,
        deleted: merged.deleted,
      }
      await tx
        .insert(schema.items)
        .values(row)
        .onConflictDoUpdate({
          target: [schema.items.userId, schema.items.id],
          set: { data: row.data, updatedAt: row.updatedAt, deleted: row.deleted, seq: sql`nextval('item_seq')` },
        })
    }
  })
  return c.json({ ok: true, count: incoming.length })
})

/** Download everything changed after `since` (a sequence number). */
sync.get('/pull', query(z.object({ since: z.coerce.number().int().nonnegative().default(0) })), async (c) => {
  const userId = c.get('session').userId
  const { since } = c.req.valid('query')
  const rows = await (await db())
    .select()
    .from(schema.items)
    .where(and(eq(schema.items.userId, userId), gt(schema.items.seq, since)))
    .orderBy(asc(schema.items.seq))
    .limit(PULL_LIMIT + 1)
  const hasMore = rows.length > PULL_LIMIT
  const page = rows.slice(0, PULL_LIMIT)
  return c.json({
    items: page.map((r) => ({ kind: r.kind, id: r.id, data: r.data, updatedAt: r.updatedAt, deleted: r.deleted })),
    cursor: page.length ? page[page.length - 1].seq : since,
    hasMore,
  })
})
