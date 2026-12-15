# Live collaboration relay

Lets people in the same notebook see each other's cursors and ink as it is drawn.
It only relays messages; notebooks are still saved through the GutNotes API, so
nothing is lost if the relay is down (edits then show up on the next sync).

Runs on Cloudflare's free plan (Workers + SQLite-backed Durable Objects with WebSocket hibernation).

```sh
cd realtime-worker
npm install
npx wrangler secret put REALTIME_SECRET   # a long random string: openssl rand -base64 48
npx wrangler deploy                       # prints https://gutnotes-live.<you>.workers.dev
```

Then in Vercel add `REALTIME_URL=wss://gutnotes-live.<you>.workers.dev` and the same
`REALTIME_SECRET`, and redeploy. Without these, shared notebooks still work and
refresh every few seconds instead of instantly.

Local development needs none of this: `npm run dev` starts a small relay on port 8788.
