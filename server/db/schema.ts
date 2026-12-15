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
    kind: text('kind', { enum: ['folder', 'notebook', 'page', 'settings'] }).notNull(),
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

/** A link anyone can open to view (and copy) one notebook. */
export const shares = pgTable(
  'shares',
  {
    token: text('token').primaryKey(),
    userId: text('user_id')
      .notNull()
      .references(() => users.id, { onDelete: 'cascade' }),
    notebookId: text('notebook_id').notNull(),
    allowCopy: boolean('allow_copy').notNull().default(true),
    allowComments: boolean('allow_comments').notNull().default(true),
    /** Signed-in people with the link can draw on the pages too. */
    allowEdit: boolean('allow_edit').notNull().default(false),
    revoked: boolean('revoked').notNull().default(false),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [index('shares_owner').on(t.userId, t.notebookId)],
)

/** Shares a signed-in person has opened, for their "Shared with me" list. */
export const shareVisits = pgTable(
  'share_visits',
  {
    userId: text('user_id')
      .notNull()
      .references(() => users.id, { onDelete: 'cascade' }),
    token: text('token')
      .notNull()
      .references(() => shares.token, { onDelete: 'cascade' }),
    visitedAt: timestamp('visited_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [primaryKey({ columns: [t.userId, t.token] })],
)

/** Comments pinned to a spot on a page; replies point at their parent. */
export const comments = pgTable(
  'comments',
  {
    id: text('id').primaryKey(),
    ownerId: text('owner_id')
      .notNull()
      .references(() => users.id, { onDelete: 'cascade' }),
    notebookId: text('notebook_id').notNull(),
    pageId: text('page_id').notNull(),
    x: integer('x').notNull(),
    y: integer('y').notNull(),
    parentId: text('parent_id'),
    authorId: text('author_id')
      .notNull()
      .references(() => users.id, { onDelete: 'cascade' }),
    authorName: text('author_name').notNull(),
    text: text('text').notNull(),
    resolved: boolean('resolved').notNull().default(false),
    createdAt: bigint('created_at', { mode: 'number' }).notNull(),
  },
  (t) => [index('comments_nb').on(t.ownerId, t.notebookId)],
)

/** Each user's private email-in address: <token>@INBOUND_DOMAIN. */
export const inboxAddresses = pgTable('inbox_addresses', {
  userId: text('user_id')
    .primaryKey()
    .references(() => users.id, { onDelete: 'cascade' }),
  token: text('token').notNull().unique(),
  createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
})

/** Emailed files (or text) waiting for the user's devices to turn them into notebooks. */
export const inboxItems = pgTable(
  'inbox_items',
  {
    id: text('id').primaryKey(),
    userId: text('user_id')
      .notNull()
      .references(() => users.id, { onDelete: 'cascade' }),
    filename: text('filename').notNull(),
    contentType: text('content_type').notNull(),
    /** R2 key of the attachment; null for a text-only email. */
    key: text('key'),
    text: text('text'),
    subject: text('subject'),
    sender: text('sender'),
    done: boolean('done').notNull().default(false),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [index('inbox_user').on(t.userId, t.done)],
)
