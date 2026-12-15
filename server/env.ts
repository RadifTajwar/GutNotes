import { z } from 'zod'

const schema = z.object({
  NODE_ENV: z.string().default('development'),
  /** Public URL of the app, e.g. https://gutnotes.vercel.app. Used for CSRF origin checks. */
  APP_ORIGIN: z.string().url().default('http://localhost:5173'),
  /** Postgres connection string (Neon). Empty in local dev = in-process PGlite. */
  DATABASE_URL: z.string().optional(),
  /** Upstash Redis REST credentials. Empty in local dev = in-memory store. */
  UPSTASH_REDIS_REST_URL: z.string().optional(),
  UPSTASH_REDIS_REST_TOKEN: z.string().optional(),
  /** Secret used to hash OTP codes. At least 32 characters. */
  AUTH_SECRET: z.string().min(32).default('dev-only-secret-change-me-dev-only-secret'),
  /** console | smtp | resend */
  EMAIL_PROVIDER: z.enum(['console', 'smtp', 'resend']).default('console'),
  EMAIL_FROM: z.string().default('GutNotes <no-reply@example.com>'),
  SMTP_HOST: z.string().default('smtp.gmail.com'),
  SMTP_PORT: z.coerce.number().default(465),
  SMTP_USER: z.string().optional(),
  SMTP_PASS: z.string().optional(),
  RESEND_API_KEY: z.string().optional(),
  /** Cloudflare R2 (S3-compatible). Optional until file uploads are used. */
  R2_ACCOUNT_ID: z.string().optional(),
  R2_ACCESS_KEY_ID: z.string().optional(),
  R2_SECRET_ACCESS_KEY: z.string().optional(),
  R2_BUCKET: z.string().optional(),
  /** Optional S3-compatible endpoint instead of Cloudflare R2 (local testing, MinIO). */
  R2_ENDPOINT: z.string().url().optional(),
  /** Email-in: the domain of the inbox addresses (e.g. in.example.com), handled by a Cloudflare Email Worker. */
  INBOUND_DOMAIN: z.string().optional(),
  /** Shared secret the Email Worker sends with each delivery. At least 32 characters. */
  INBOUND_SECRET: z.string().min(32).optional(),
  /** Live collaboration relay (realtime-worker/ on Cloudflare), e.g. wss://gutnotes-live.you.workers.dev */
  REALTIME_URL: z.string().optional(),
  /** Shared with the relay to sign join tickets. At least 32 characters. */
  REALTIME_SECRET: z.string().min(32).optional(),
  /** AI features run on Google Gemini's free tier: set GEMINI_API_KEY (from Google AI Studio). Unset = AI off. */
  GEMINI_API_KEY: z.string().optional(),
  /** mock = canned replies for tests and local dev, no key needed. */
  AI_PROVIDER: z.enum(['gemini', 'mock']).optional(),
  /** Defaults to Google's always-current Flash alias. */
  GEMINI_MODEL: z.string().default('gemini-flash-latest'),
  /** AI requests per user per day. */
  AI_DAILY_LIMIT: z.coerce.number().int().positive().default(100),
})

// Vercel's Upstash integration names these KV_REST_API_URL / KV_REST_API_TOKEN.
for (const [name, alias] of [
  ['UPSTASH_REDIS_REST_URL', 'KV_REST_API_URL'],
  ['UPSTASH_REDIS_REST_TOKEN', 'KV_REST_API_TOKEN'],
]) {
  if (!process.env[name] && process.env[alias]) process.env[name] = process.env[alias]
}

const parsed = schema.parse(process.env)
export const isProd = parsed.NODE_ENV === 'production'

if (isProd) {
  const missing = ['DATABASE_URL', 'UPSTASH_REDIS_REST_URL', 'UPSTASH_REDIS_REST_TOKEN'].filter(
    (k) => !process.env[k],
  )
  if (!process.env.AUTH_SECRET) missing.push('AUTH_SECRET')
  if (parsed.EMAIL_PROVIDER === 'console') missing.push('EMAIL_PROVIDER (smtp or resend)')
  if (missing.length) throw new Error(`Missing production configuration: ${missing.join(', ')}`)
}

export const env = parsed
