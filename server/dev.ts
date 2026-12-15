// Local API server for `npm run dev`. Vite proxies /api here.
import { existsSync } from 'node:fs'
import { serve } from '@hono/node-server'

if (existsSync('.env.local')) process.loadEnvFile('.env.local')
// Live collaboration works locally without Cloudflare: a small relay on port 8788.
const relayPort = Number(process.env.RELAY_PORT ?? 8788)
process.env.REALTIME_SECRET ??= 'dev-only-realtime-secret-dev-only-realtime-secret'
process.env.REALTIME_URL ??= `ws://localhost:${relayPort}`
// Without a Gemini key, local dev uses canned AI replies so every AI button works.
if (!process.env.GEMINI_API_KEY) process.env.AI_PROVIDER ??= 'mock'
const { app } = await import('./app.js')
const { startDevRelay } = await import('./devRelay.js')
startDevRelay(relayPort, process.env.REALTIME_SECRET)

const port = Number(process.env.API_PORT ?? 8787)
serve({ fetch: app.fetch, port }, () => console.log(`GutNotes API on http://localhost:${port}`))
