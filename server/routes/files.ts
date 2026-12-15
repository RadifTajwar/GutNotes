import { Hono } from 'hono'
import { and, desc, eq, like, sum } from 'drizzle-orm'
import { z } from 'zod'
import { nanoid } from 'nanoid'
import { db, schema } from '../db/client.js'
import { env } from '../env.js'
import { requireAuth, type AppEnv } from '../http.js'
import { json } from '../validate.js'

const MAX_FILE = 50 * 1024 * 1024
const QUOTA = 1024 * 1024 * 1024 // 1 GB per user on the free plan
const TYPES = {
  'application/pdf': 'pdf',
  'image/png': 'png',
  'image/jpeg': 'jpg',
  'image/webp': 'webp',
  'audio/webm': 'webm',
  'audio/ogg': 'ogg',
  'audio/mp4': 'm4a',
  'font/ttf': 'ttf',
  'font/otf': 'otf',
  'font/woff': 'woff',
  'font/woff2': 'woff2',
  'application/json': 'json',
  'application/octet-stream': 'bin',
} as const

async function r2() {
  if ((!env.R2_ACCOUNT_ID && !env.R2_ENDPOINT) || !env.R2_BUCKET) return null
  const { S3Client } = await import('@aws-sdk/client-s3')
  return new S3Client({
    region: 'auto',
    endpoint: env.R2_ENDPOINT ?? `https://${env.R2_ACCOUNT_ID}.r2.cloudflarestorage.com`,
    forcePathStyle: !!env.R2_ENDPOINT,
    credentials: { accessKeyId: env.R2_ACCESS_KEY_ID!, secretAccessKey: env.R2_SECRET_ACCESS_KEY! },
    // Without this the SDK signs a CRC32 of an empty body into presigned PUT URLs,
    // so R2 rejects the browser's real upload.
    requestChecksumCalculation: 'WHEN_REQUIRED',
    responseChecksumValidation: 'WHEN_REQUIRED',
  })
}

/**
 * PDFs and images go straight from the browser to Cloudflare R2 with
 * short-lived signed URLs; the API only hands those out and checks ownership.
 */
export const files = new Hono<AppEnv>()
files.use(requireAuth)

files.post(
  '/upload-url',
  json(z.object({ contentType: z.enum(Object.keys(TYPES) as [keyof typeof TYPES]), size: z.number().int().positive().max(MAX_FILE) })),
  async (c) => {
    const client = await r2()
    if (!client) return c.json({ error: 'File storage is not configured' }, 503)
    const userId = c.get('session').userId
    const { contentType, size } = c.req.valid('json')
    const d = await db()
    const [{ used }] = await d.select({ used: sum(schema.files.size) }).from(schema.files).where(eq(schema.files.userId, userId))
    if (Number(used ?? 0) + size > QUOTA) return c.json({ error: 'Storage is full' }, 413)

    const key = `u/${userId}/${nanoid(20)}.${TYPES[contentType]}`
    const { PutObjectCommand } = await import('@aws-sdk/client-s3')
    const { getSignedUrl } = await import('@aws-sdk/s3-request-presigner')
    const url = await getSignedUrl(
      client,
      new PutObjectCommand({ Bucket: env.R2_BUCKET, Key: key, ContentType: contentType, ContentLength: size }),
      { expiresIn: 300 },
    )
    await d.insert(schema.files).values({ key, userId, contentType, size })
    return c.json({ key, url })
  },
)

const KEEP_BACKUPS = 7

/** Signed upload URL for a full-library backup; only the newest few are kept. */
files.post('/backup-url', json(z.object({ size: z.number().int().positive().max(MAX_FILE) })), async (c) => {
  const client = await r2()
  if (!client) return c.json({ error: 'File storage is not configured' }, 503)
  const userId = c.get('session').userId
  const { size } = c.req.valid('json')
  const d = await db()
  const old = await d
    .select()
    .from(schema.files)
    .where(and(eq(schema.files.userId, userId), like(schema.files.key, `u/${userId}/backups/%`)))
    .orderBy(desc(schema.files.createdAt))
  const { DeleteObjectCommand, PutObjectCommand } = await import('@aws-sdk/client-s3')
  for (const f of old.slice(KEEP_BACKUPS - 1)) {
    await client.send(new DeleteObjectCommand({ Bucket: env.R2_BUCKET, Key: f.key })).catch(() => {})
    await d.delete(schema.files).where(eq(schema.files.key, f.key))
  }
  const [{ used }] = await d.select({ used: sum(schema.files.size) }).from(schema.files).where(eq(schema.files.userId, userId))
  if (Number(used ?? 0) + size > QUOTA) return c.json({ error: 'Storage is full' }, 413)
  const key = `u/${userId}/backups/${Date.now()}-${nanoid(10)}.json`
  const { getSignedUrl } = await import('@aws-sdk/s3-request-presigner')
  const url = await getSignedUrl(
    client,
    new PutObjectCommand({ Bucket: env.R2_BUCKET, Key: key, ContentType: 'application/json', ContentLength: size }),
    { expiresIn: 600 },
  )
  await d.insert(schema.files).values({ key, userId, contentType: 'application/json', size })
  return c.json({ key, url })
})

files.get('/backups', async (c) => {
  const userId = c.get('session').userId
  const rows = await (await db())
    .select({ key: schema.files.key, size: schema.files.size, createdAt: schema.files.createdAt })
    .from(schema.files)
    .where(and(eq(schema.files.userId, userId), like(schema.files.key, `u/${userId}/backups/%`)))
    .orderBy(desc(schema.files.createdAt))
  return c.json({ backups: rows })
})

/** A one-hour download link for a file the user owns, or null. */
export async function signedGetUrl(userId: string, key: string) {
  const client = await r2()
  if (!client) return null
  const [row] = await (await db())
    .select()
    .from(schema.files)
    .where(and(eq(schema.files.key, key), eq(schema.files.userId, userId)))
  if (!row) return null
  const { GetObjectCommand } = await import('@aws-sdk/client-s3')
  const { getSignedUrl } = await import('@aws-sdk/s3-request-presigner')
  return getSignedUrl(client, new GetObjectCommand({ Bucket: env.R2_BUCKET, Key: key }), { expiresIn: 3600 })
}

files.get('/status', async (c) => c.json({ configured: !!(await r2()) }))

files.get('/url', async (c) => {
  const key = c.req.query('key') ?? ''
  if (!(await r2())) return c.json({ error: 'File storage is not configured' }, 503)
  const url = await signedGetUrl(c.get('session').userId, key)
  if (!url) return c.json({ error: 'Not found' }, 404)
  return c.json({ url })
})
