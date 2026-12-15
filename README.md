# GutNotes

A handwriting notebook app for the web. Write with a stylus, mouse or finger on paper-style pages, organise notebooks in folders, and sync them across devices with a free account (email code sign-in, no passwords).

## Run it

```bash
npm install
npm run dev
```

This starts the app and the API together. Open http://localhost:5173. Locally no accounts or services are needed: the database runs in-process (saved in `.data/`), Redis is in memory, and sign-in codes are printed in the terminal instead of emailed. Run the API tests with `npm test`. To try it on an iPad on the same Wi-Fi, run `npm run dev -- --host` and open the "Network" address it prints in Safari. Use Share → Add to Home Screen to install it like an app.

## What works today

- **Library:** notebooks and nested folders, cover colours, rename, duplicate, move, delete, search by title.
- **Notebook editor:** continuous page scroll, pen (pressure-sensitive with Apple Pencil), highlighter, stroke eraser, hand tool, colours and three sizes per tool, undo/redo, zoom (buttons, Ctrl/Cmd + scroll, trackpad pinch, two-finger pinch on touch).
- **Paper:** blank, lined, grid, dotted and Cornell templates in white, cream or dark; change per page or for the whole notebook; add and delete pages.
- **Stylus-only mode:** once a stylus is detected, only the stylus draws and fingers scroll and zoom (palm rejection). Toggle it with the pencil button in the top bar.
- **Accounts and sync:** sign up or sign in with a 6-digit code sent by email. Notebooks are stored on the device first (works offline) and sync in the background; strokes drawn on two devices merge instead of overwriting each other. Notes made before signing up are uploaded at first sign-in.
- **Offline and installable:** a PWA that keeps working without a connection.

## Keyboard shortcuts

| Key | Action |
| --- | --- |
| P / H / E | Pen / Highlighter / Eraser |
| Hold Space | Pan with the mouse |
| Ctrl/Cmd + Z | Undo |
| Ctrl/Cmd + Shift + Z, Ctrl + Y | Redo |
| Ctrl/Cmd + = / - | Zoom in / out |

## Roadmap

1. ~~Library~~
2. ~~Notebook editor~~
3. Lasso select (move, resize, recolour), typed text boxes, images
4. PDF import and annotation, export to PDF
5. Search inside typed text and PDF text
6. ~~Accounts and cloud sync~~
7. Later: handwriting search, sharing, shape snapping

## Stack

Vite, React, TypeScript, [perfect-freehand](https://github.com/steveruizok/perfect-freehand) for ink, [idb](https://github.com/jakearchibald/idb) for storage.

## Code map

- `src/lib/types.ts`: data model (folders, notebooks, pages, strokes)
- `src/lib/db.ts`: IndexedDB storage
- `src/lib/ink.ts`: stroke rendering and hit testing
- `src/lib/paper.ts`: paper templates
- `src/views/Library.tsx`: library screen
- `src/views/Editor.tsx`: notebook editor (tools, gestures, undo, pages)
- `src/views/PageView.tsx`: renders one page onto canvas

## Architecture

| Piece | Service (free tier) | Code |
| --- | --- | --- |
| Web app + API | Vercel (static Vite build + one serverless function) | `src/`, `api/index.ts`, `server/` |
| Database | Neon Postgres via Drizzle ORM | `server/db/`, migrations in `drizzle/` |
| Sessions, OTP codes, rate limits | Upstash Redis | `server/kv.ts`, `server/auth.ts` |
| Sign-in emails | Gmail SMTP (app password) or Resend | `server/mailer.ts` |
| PDFs and images | Cloudflare R2 (signed upload/download URLs) | `server/routes/files.ts` |

**Sync.** Every local edit is written to IndexedDB and queued in an outbox. The client pushes queued records (`POST /api/sync/push`) and pulls everything after its last cursor (`GET /api/sync/pull?since=`). The server merges with `shared/sync.ts`: deletions win, strokes merge by id, notebook page lists are unioned, everything else is last-writer-wins.

**Security.** OTP codes are random 6-digit numbers, stored only as an HMAC in Redis, valid 10 minutes, single use, locked after 5 wrong tries, with per-email and per-IP rate limits and a 60-second resend cooldown. Sessions are 256-bit random tokens in an `httpOnly`, `Secure`, `SameSite=Lax`, `__Host-` cookie; Redis stores only a hash of the token, with a 30-day sliding expiry, and users can sign out everywhere or delete their account. Every state-changing request needs a custom `X-GutNotes` header and a matching `Origin` (CSRF). Request bodies are validated with zod, and every query is scoped to the signed-in user. Strict security headers and a CSP are set in `vercel.json`.

## Deploy (Vercel)

1. **Neon:** create a free project at neon.tech and copy the *pooled* connection string.
2. **Upstash:** create a free Redis database at upstash.com and copy the REST URL and token.
3. **Email:** for Gmail, turn on 2-step verification on the sending account, then create an app password (Google Account → Security → App passwords).
4. **Cloudflare R2** (optional until PDF/image import ships): create a bucket and an R2 API token.
5. **Vercel:** import the GitHub repo, then add these environment variables (see `.env.example`):
   `APP_ORIGIN` (your Vercel URL), `DATABASE_URL`, `UPSTASH_REDIS_REST_URL`, `UPSTASH_REDIS_REST_TOKEN`, `AUTH_SECRET` (`openssl rand -base64 48`), `EMAIL_PROVIDER=smtp`, `EMAIL_FROM`, `SMTP_USER`, `SMTP_PASS`, and the `R2_*` values.
6. Deploy. The build runs database migrations first (`npm run vercel-build`).

Never put real secrets in the repository; they belong only in Vercel's environment variables.
