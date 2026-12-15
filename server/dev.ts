// Local API server for `npm run dev`. Vite proxies /api here.
import { existsSync } from 'node:fs'
import { serve } from '@hono/node-server'

if (existsSync('.env.local')) process.loadEnvFile('.env.local')
const { app } = await import('./app.js')

const port = Number(process.env.API_PORT ?? 8787)
serve({ fetch: app.fetch, port }, () => console.log(`GutNotes API on http://localhost:${port}`))
