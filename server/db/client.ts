import type { PgDatabase, PgQueryResultHKT } from 'drizzle-orm/pg-core'
import * as schema from './schema.js'
import { env } from '../env.js'

export type DB = PgDatabase<PgQueryResultHKT, typeof schema>

let instance: Promise<DB> | null = null

async function connect(): Promise<DB> {
  if (env.DATABASE_URL) {
    const { default: postgres } = await import('postgres')
    const { drizzle } = await import('drizzle-orm/postgres-js')
    // Neon's pooled endpoint (PgBouncer) does not support prepared statements.
    const client = postgres(env.DATABASE_URL, { prepare: false, max: 1, ssl: 'require' })
    return drizzle(client, { schema }) as unknown as DB
  }
  // Local development: an in-process Postgres (PGlite) with migrations applied.
  const { PGlite } = await import('@electric-sql/pglite')
  const { drizzle } = await import('drizzle-orm/pglite')
  const { migrate } = await import('drizzle-orm/pglite/migrator')
  const client = new PGlite(process.env.PGLITE_DIR || undefined)
  const db = drizzle(client, { schema })
  await migrate(db, { migrationsFolder: new URL('../../drizzle', import.meta.url).pathname })
  return db as unknown as DB
}

export function db(): Promise<DB> {
  if (!instance) instance = connect()
  return instance
}
export { schema }
