# GutNotes

A handwriting notebook app for the web. Write with a stylus, mouse or finger on paper-style pages, organise notebooks in folders, and keep everything stored locally in your browser.

## Run it

```bash
npm install
npm run dev
```

Open http://localhost:5173. To try it on an iPad on the same Wi-Fi, run `npm run dev -- --host` and open the "Network" address it prints in Safari. Use Share → Add to Home Screen to install it like an app.

## What works today

- **Library:** notebooks and nested folders, cover colours, rename, duplicate, move, delete, search by title.
- **Notebook editor:** continuous page scroll, pen (pressure-sensitive with Apple Pencil), highlighter, stroke eraser, hand tool, colours and three sizes per tool, undo/redo, zoom (buttons, Ctrl/Cmd + scroll, trackpad pinch, two-finger pinch on touch).
- **Paper:** blank, lined, grid, dotted and Cornell templates in white, cream or dark; change per page or for the whole notebook; add and delete pages.
- **Stylus-only mode:** once a stylus is detected, only the stylus draws and fingers scroll and zoom (palm rejection). Toggle it with the pencil button in the top bar.
- **Offline and installable:** a PWA with all data in IndexedDB. Nothing leaves the device.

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
6. Later: handwriting search, cloud sync, sharing, shape snapping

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
