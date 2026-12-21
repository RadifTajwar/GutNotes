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
- **Editing tools:** lasso to select ink, text and images, then move, resize, recolour, copy, cut, paste (also into other notebooks), duplicate, delete, reorder, or drag onto another page.
- **Shapes:** line, arrow, rectangle, ellipse and triangle with optional fill (hold Shift for squares and circles). Draw a shape with the pen and hold still at the end to snap it clean.
- **Erasing:** whole-stroke or partial eraser, a highlighter-only filter, and scribble over ink with the pen to delete it.
- **Text and images:** typed text boxes with font, size and colour; insert images from a file, paste them, or drop them on a page.
- **Pens:** fountain, ballpoint and brush nibs.
- **Pen settings (⚙ next to the pen):** solid, dashed or dotted lines, any thickness, pressure sensitivity, stabilisation for smoother lines, and an option to straighten lines and shapes automatically. Save up to 8 of your own colours (right-click to remove one) and pick a colour from the page with the eyedropper. Predicted ink makes the pen feel quicker where the browser supports it.
- **Selection extras:** draw a loop with the pen and tap **Select** to select what it circles; **Straighten** levels slanted handwriting; **Screenshot** saves and copies the selection as a picture; **Insert space** (More menu) drags everything below a line down or up. The eraser can switch back to the last tool after each erase.
- **PDF text:** lasso printed PDF text to copy it or highlight exactly those lines. Exported PDFs keep their links and outline.
- **Text boxes:** left, centre or right alignment and bulleted or numbered lists.
- **Gestures:** two-finger double tap to undo, three-finger double tap to redo.
- **Pages:** sidebar with thumbnails, drag to reorder, insert, duplicate, move up and down, copy or move pages to another notebook, save a page as an image, and an outline (table of contents). Page sizes (A4, Letter, A5, square, 16:9) in portrait or landscape, your own image or PDF as a page template, and vertical or horizontal page scrolling.
- **Markdown export:** ⋯ → **Export as Markdown** saves a .zip with one Markdown file (a section per page with its typed text, sticky notes and recognised handwriting) and a picture of every page, for Obsidian, Notion and other apps.
- **PDF:** import a PDF as a notebook (keeping its links and table of contents) or insert its pages into a notebook, write and highlight on it, and export any notebook as a PDF with vector ink and text. Print from the browser.
- **PDF forms and signing:** in a PDF with fillable fields, ⋯ → **Fill in PDF form** puts typing boxes, tick boxes, radio buttons and lists over the fields; answers are saved as text on the page, so they sync, print and export (the original PDF is never changed). ⋯ → **Add signature…** lets you sign once and place that signature on any page, from any device.
- **Library tools:** import PDFs and images as notebooks, merge notebooks, a trash bin that keeps deleted notebooks for 30 days, and a backup file to save and restore everything.
- **Search:** find inside a notebook (Ctrl/Cmd + F) with highlighted matches across typed text, PDF text and handwriting, or search every notebook from the library and jump straight to the page.
- **Handwriting recognition:** handwriting and text in images (and scanned PDFs) are read on the device in the background with [Tesseract](https://github.com/naptha/tesseract.js), so they show up in search. Select ink with the lasso and tap **To text** to turn it into a typed text box. English works offline; 11 more languages download once when chosen.
- **Tags:** tag notebooks from their ⋯ menu (or several at once with Select), filter the library by tag, and search for `#tag`.
- **Library extras:** sort by date edited, date created, name or page count; favorites; grid or list view; folder colours and emoji icons; cover colours or your own cover image; select several notebooks to favorite, move, export or trash; password-lock a notebook; QuickNotes to jot something down and file it later.
- **More tools:** pencil with grain (and tilt shading on supported styluses), ruler for straight lines at any angle, tape that hides content until tapped (for studying), a fading laser pointer, sticky notes, reusable elements and stickers, lock images and shapes in place, and a zoom window to write large in a strip that lands small on the page.
- **Page history:** every page keeps earlier versions on the device (one every few minutes while you write, plus the page as it was before it was cleared or mostly erased). Open ⋯ → **Page history…** to preview one and restore it; restoring can be undone.
- **Split view:** the split button in the notebook top bar (or ⋯ → **Split view**) opens a second notebook or PDF beside the one you write in, side by side on wide screens and stacked on phones. Drag the divider to resize; ↗ opens it to write in. It reopens with the same notebook next time.
- **Reading and presenting:** read-only mode, full-screen presentation with the laser pointer, document tabs that reopen where you left off.
- **Study and focus:** record audio while you write and tap any ink to hear that moment (ink replays with the audio), flashcards from typed text or a lasso selection with spaced review, and a stopwatch and timer.
- **Planner:** a linked yearly planner with month and week pages.
- **Paper and text:** line spacing and line colour per page, your own fonts for text boxes, and web addresses in text become links. Pasted text becomes a text box.
- **App:** light, dark or match-system appearance from the sun/moon button in the library and notebook top bars (remembered and synced to your account); a phone-sized layout; the toolbar can sit at the top, bottom or left, hide, show only the tools you pick and keep pen presets; stylus eraser button and pen hover preview; installed as an app it opens PDFs, images and backups from the system.
- **Stylus-only mode:** once a stylus is detected, only the stylus draws and fingers scroll and zoom (palm rejection). Toggle it with the pencil button in the top bar.
- **Accounts and sync:** sign up or sign in with a 6-digit code sent by email. Notebooks are stored on the device first (works offline) and sync in the background; strokes drawn on two devices merge instead of overwriting each other. Notes made before signing up are uploaded at first sign-in.
- **Sharing:** share any notebook with a view link that works without an account; choose whether people can comment, copy it to their own library, or write on it with you, and optionally ask for a passcode before the notebook opens (changing the passcode locks out everyone who used the old one). Turn the link off at any time. Links people open appear under **Shared with me**.
- **Comments:** pin comments to any spot on a page, reply, resolve and reopen.
- **Live collaboration:** everyone in a shared notebook sees who else is there, their cursors, and ink as it is written.
- **Your settings everywhere:** tool settings, pen presets, appearance, library view, saved elements, fonts and recognition language follow your account to every device.
- **Cloud files and backups:** PDFs, templates, recordings and fonts are stored in the cloud so they open on every device and in shared links; the whole library is backed up daily (newest 7 kept) and any backup can be restored as copies.
- **Import from anywhere:** Word (.docx) and PowerPoint (.pptx) files become notebooks of editable text and pictures; open files from Google Drive or Dropbox and save PDFs back to them; email files to your private GutNotes address and they appear as notebooks.
- **Offline and installable:** a PWA that keeps working without a connection.
- **AI assistant (✦ button)**, on Google Gemini's free tier: ask questions about a notebook, a page or a lasso selection with answers that link to the pages they come from; summaries added as pages; flashcard quizzes; mind maps drawn as editable pages; transcripts and meeting notes from recordings; handwriting spellcheck; handwritten math converted to typeset math or checked step by step; rewrite tools (shorter, longer, simpler, formal, friendly, list, fix grammar); restyle handwriting as neat text. Each user gets a daily allowance (`AI_DAILY_LIMIT`, default 100).
- **Whiteboards and text documents:** an endless dotted whiteboard that grows as you write near its edges, and typed documents with headings, lists, checklists, quotes, code, links and pictures (export as Markdown or text, or print).
- **Diagramming:** draw a line or arrow from one shape to another and it stays attached when you move them; the + dots on a selected shape add a connected copy. Moving things snaps to other objects' edges and centres with pink guides (hold Alt to turn snapping off).
- **Layers:** add, rename, hide, reorder and delete layers per notebook; hidden layers can't be erased or selected and are left out of exports.
- **Template gallery and stickers:** 12 ready-made templates (daily and weekly planners, to-do, habits, meeting notes, Cornell study, reading log, budget, music staff, storyboard, handwriting practice, graph) for new notebooks or single pages, and 7 sticker packs.
- **Teams:** make a team, invite people by email as admin, editor or viewer, and add notebooks that every member can open (editors can write on them). Roles can change at any time.
- **Interface languages:** English, Spanish, French, German, Portuguese, Bangla, Hindi and Arabic (right to left).
- **AI assistant connector (MCP):** connect Claude, ChatGPT or any app that supports MCP connectors to your library. From the account menu, make a personal key (read-only or read and write); the assistant can then list, read and search your synced notes (typed text and recognised handwriting), create text documents and add typed pages. Locked notebooks stay private and keys can be removed at any time. The endpoint is `/api/mcp`, with the key as a Bearer token or in the URL (`/api/mcp/<key>`) for apps that only take a URL.

## Keyboard shortcuts

| Key | Action |
| --- | --- |
| P / H / E / L / S / T | Pen / Highlighter / Eraser / Lasso / Shapes / Text |
| Ctrl/Cmd + C / X / V / D | Copy / cut / paste / duplicate the selection |
| Delete | Delete the selection |
| Page Up / Page Down | Previous / next page (arrow keys too when scrolling horizontally) |
| Hold Space | Pan with the mouse |
| K / G / V | Laser pointer / Tape / Hand |
| R | Ruler |
| M | Audio recordings |
| \\ | Hide or show the toolbar |
| Ctrl/Cmd + A | Select everything on the page |
| Home / End | First / last page |
| Alt + N | Add a page |
| Ctrl/Cmd + P | Print |
| Ctrl/Cmd + Shift + E | Export as PDF |
| ? | All shortcuts |
| Ctrl/Cmd + F | Find in this notebook (Enter / Shift + Enter for next / previous) |
| Ctrl/Cmd + Z | Undo |
| Ctrl/Cmd + Shift + Z, Ctrl + Y | Redo |
| Ctrl/Cmd + = / - | Zoom in / out |

## Roadmap

1. ~~Library~~
2. ~~Notebook editor~~
3. ~~Lasso, shapes, text boxes, images, partial eraser, pen gestures~~
4. ~~Pages, PDF import/annotation/export, print, backup, trash~~
5. ~~Search and handwriting recognition~~
6. ~~Productivity (library tools, study tools, audio, presenting, planner, dark theme, phone layout)~~
7. ~~Accounts, sync and sharing~~
8. ~~AI features (Gemini free tier)~~
9. ~~Whiteboards, documents, diagramming, layers, teams, languages, gallery and the assistant connector~~

## Stack

Vite, React, TypeScript, [pdf.js](https://mozilla.github.io/pdf.js/) and [pdf-lib](https://pdf-lib.js.org/) for PDFs, [perfect-freehand](https://github.com/steveruizok/perfect-freehand) for ink, [idb](https://github.com/jakearchibald/idb) for storage, [tesseract.js](https://github.com/naptha/tesseract.js) for on-device handwriting recognition (its files are copied into `public/ocr` by `npm install`).

## Code map

- `src/lib/types.ts`: data model (folders, notebooks, pages, strokes)
- `src/lib/db.ts`: IndexedDB storage
- `src/lib/ink.ts`: stroke rendering and hit testing
- `src/lib/paper.ts`: paper templates
- `src/views/Library.tsx`: library screen
- `src/views/Editor.tsx`: notebook editor (tools, gestures, undo, pages)
- `src/views/PageView.tsx`: renders one page onto canvas
- `src/views/Toolbar.tsx`: tool palette and per-tool settings
- `src/views/Overlays.tsx`: text boxes and the selection frame
- `src/lib/pdf.ts`, `src/lib/export.ts`, `src/lib/importers.ts`: PDF reading, PDF/image export and print, imports and backup
- `src/lib/files.ts`: stored PDFs and template images
- `src/views/Sidebar.tsx`, `src/views/Trash.tsx`: page sidebar and outline, trash
- `src/lib/geometry.ts`: lasso, transforms, partial erase, shape recognition, scribble detection
- `src/lib/ocr.ts`, `src/lib/search.ts`, `src/views/FindBar.tsx`: handwriting recognition, search and the find bar
- `src/views/Extras.tsx`, `src/views/Widgets.tsx`: tape, sticky notes, ruler, zoom window, elements; time keeper, audio, flashcards, tabs
- `src/lib/lock.ts`, `src/lib/fonts.ts`, `src/lib/planner.ts`, `src/lib/theme.ts`: notebook lock, custom fonts, planner generator, appearance
- `src/views/Sharing.tsx`, `src/views/Shared.tsx`: share dialog, comments, live cursors; the share-link viewer
- `src/lib/settings.ts`, `src/lib/filesync.ts`, `src/lib/cloudbackup.ts`: settings sync, cloud file storage, daily backups
- `src/lib/office.ts`, `src/lib/clouddrive.ts`, `src/lib/emailin.ts`, `src/lib/live.ts`: Word/PowerPoint import, Google Drive and Dropbox, email-in, live collaboration
- `src/views/DocEditor.tsx`, `src/lib/richtext.ts`: text documents
- `src/lib/diagram.ts`, `src/lib/layers.ts`, `src/views/LayersPanel.tsx`: connectors and snap guides, layers
- `src/lib/gallery.ts`, `src/views/Gallery.tsx`: template gallery and sticker packs
- `src/lib/i18n.ts`, `src/lib/i18n-dict.ts`: interface languages
- `src/views/Teams.tsx`, `server/routes/teams.ts`: teams
- `server/routes/mcp.ts`, `shared/notetext.ts`, `src/components/AssistantDialog.tsx`: AI assistant connector (MCP server) and its keys

## Architecture

| Piece | Service (free tier) | Code |
| --- | --- | --- |
| Web app + API | Vercel (static Vite build + one serverless function) | `src/`, `api/index.ts`, `server/` |
| Database | Neon Postgres via Drizzle ORM | `server/db/`, migrations in `drizzle/` |
| Sessions, OTP codes, rate limits | Upstash Redis | `server/kv.ts`, `server/auth.ts` |
| Sign-in emails | Gmail SMTP (app password) or Resend | `server/mailer.ts` |
| PDFs, images, recordings, fonts, backups | Cloudflare R2 (signed upload/download URLs) | `server/routes/files.ts`, `src/lib/filesync.ts`, `src/lib/cloudbackup.ts` |
| Share links and comments | Neon (tables `shares`, `share_visits`, `comments`) | `server/routes/share.ts`, `src/views/Shared.tsx`, `src/views/Sharing.tsx` |
| Live collaboration | Cloudflare Worker + Durable Objects (relay only) | `realtime-worker/`, `shared/live.ts`, `src/lib/live.ts` |
| Email to GutNotes | Cloudflare Email Routing + Email Worker → R2 | `email-worker/`, `server/routes/inbox.ts`, `src/lib/emailin.ts` |
| Google Drive / Dropbox | Google Picker + Drive API, Dropbox Chooser/Saver (keys optional) | `src/lib/clouddrive.ts` |

**Sync.** Every local edit is written to IndexedDB and queued in an outbox. The client pushes queued records (`POST /api/sync/push`) and pulls everything after its last cursor (`GET /api/sync/pull?since=`). The server merges with `shared/sync.ts`: deletions win, strokes merge by id, notebook page lists are unioned, everything else is last-writer-wins.

**Sharing.** A share link is a random 144-bit token. Viewers get the notebook's pages and only the cloud file keys that notebook uses; locked or trashed notebooks are never served. Edits through a link require signing in and are merged into the owner's pages on the server with the same merge rules as sync, so nothing is overwritten. The live relay only forwards cursors and ink between people holding a 2-minute ticket signed by the API; it stores nothing.

**Security.** OTP codes are random 6-digit numbers, stored only as an HMAC in Redis, valid 10 minutes, single use, locked after 5 wrong tries, with per-email and per-IP rate limits and a 60-second resend cooldown. Sessions are 256-bit random tokens in an `httpOnly`, `Secure`, `SameSite=Lax`, `__Host-` cookie; Redis stores only a hash of the token, with a 30-day sliding expiry, and users can sign out everywhere or delete their account. Every state-changing request needs a custom `X-GutNotes` header and a matching `Origin` (CSRF). Request bodies are validated with zod, and every query is scoped to the signed-in user. Strict security headers and a CSP are set in `vercel.json`.

## Deploy (Vercel)

1. **Neon:** create a free project at neon.tech and copy the *pooled* connection string.
2. **Upstash:** create a free Redis database at upstash.com and copy the REST URL and token.
3. **Email:** for Gmail, turn on 2-step verification on the sending account, then create an app password (Google Account → Security → App passwords).
4. **Cloudflare R2:** create a bucket and an R2 API token. Add a CORS rule on the bucket allowing `GET` and `PUT` from your app's URL with any header, since the browser uploads and downloads directly.
5. **Vercel:** import the GitHub repo, then add these environment variables (see `.env.example`):
   `APP_ORIGIN` (your Vercel URL), `DATABASE_URL`, `UPSTASH_REDIS_REST_URL`, `UPSTASH_REDIS_REST_TOKEN`, `AUTH_SECRET` (`openssl rand -base64 48`), `EMAIL_PROVIDER=smtp`, `EMAIL_FROM`, `SMTP_USER`, `SMTP_PASS`, and the `R2_*` values.
6. Deploy. The build runs database migrations first (`npm run vercel-build`).
7. **AI (free):** create a key at aistudio.google.com/apikey and add it as `GEMINI_API_KEY`. Without it the app works and the AI button explains that AI is off.
8. Optional extras, each free: live collaboration (`realtime-worker/README.md`), email-in (`email-worker/README.md`), and Google Drive or Dropbox keys (`VITE_GOOGLE_CLIENT_ID`, `VITE_GOOGLE_API_KEY`, `VITE_DROPBOX_APP_KEY` in Vercel, then redeploy).

Never put real secrets in the repository; they belong only in Vercel's environment variables.
