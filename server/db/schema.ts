import { sql } from 'drizzle-orm'
import { bigint, boolean, index, integer, jsonb, pgSequence, pgTable, primaryKey, text, timestamp } from 'drizzle-orm/pg-core'

export const users = pgTable('users', {
  id: text('id').primaryKey(),
  email: text('email').notNull().unique(),
  name: text('name'),
  createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
  lastLoginAt: timestamp('last_login_at', { withTimezone: true }),
})

/** Global, ever-increasing change counter. Devices pull "everything after N". */
export const itemSeq = pgSequence('item_seq')

/** Folders, notebooks and pages, one row per record, owned by a user. */
export const items = pgTable(
  'items',
  {
    userId: text('user_id')
      .notNull()
      .references(() => users.id, { onDelete: 'cascade' }),
    id: text('id').notNull(),
    kind: text('kind', { enum: ['folder', 'notebook', 'page'] }).notNull(),
    data: jsonb('data'),
    updatedAt: bigint('updated_at', { mode: 'number' }).notNull(),
    deleted: boolean('deleted').notNull().default(false),
    seq: bigint('seq', { mode: 'number' })
      .notNull()
      .default(sql`nextval('item_seq')`),
  },
  (t) => [primaryKey({ columns: [t.userId, t.id] }), index('items_user_seq').on(t.userId, t.seq)],
)

/** Uploaded PDFs and images in R2, tracked for ownership and quota. */
export const files = pgTable('files', {
  key: text('key').primaryKey(),
  userId: text('user_id')
    .notNull()
    .references(() => users.id, { onDelete: 'cascade' }),
  contentType: text('content_type').notNull(),
  size: integer('size').notNull(),
  createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
})
