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
- **Editing tools:** lasso to select ink, text and images, then move, resize, recolour, copy, cut, paste (also into other notebooks), duplicate, delete, reorder, or drag onto another page.
- **Shapes:** line, arrow, rectangle, ellipse and triangle with optional fill (hold Shift for squares and circles). Draw a shape with the pen and hold still at the end to snap it clean.
- **Erasing:** whole-stroke or partial eraser, a highlighter-only filter, and scribble over ink with the pen to delete it.
- **Text and images:** typed text boxes with font, size and colour; insert images from a file, paste them, or drop them on a page.
- **Pens:** fountain, ballpoint and brush nibs.
- **Gestures:** two-finger double tap to undo, three-finger double tap to redo.
- **Pages:** sidebar with thumbnails, drag to reorder, insert, duplicate, move up and down, copy or move pages to another notebook, save a page as an image, and an outline (table of contents). Page sizes (A4, Letter, A5, square, 16:9) in portrait or landscape, your own image or PDF as a page template, and vertical or horizontal page scrolling.
- **PDF:** import a PDF as a notebook (keeping its links and table of contents) or insert its pages into a notebook, write and highlight on it, and export any notebook as a PDF with vector ink and text. Print from the browser.
- **Library tools:** import PDFs and images as notebooks, merge notebooks, a trash bin that keeps deleted notebooks for 30 days, and a backup file to save and restore everything.
- **Search:** find inside a notebook (Ctrl/Cmd + F) with highlighted matches across typed text, PDF text and handwriting, or search every notebook from the library and jump straight to the page.
- **Handwriting recognition:** handwriting and text in images (and scanned PDFs) are read on the device in the background with [Tesseract](https://github.com/naptha/tesseract.js), so they show up in search. Select ink with the lasso and tap **To text** to turn it into a typed text box. English works offline; 11 more languages download once when chosen.
- **Stylus-only mode:** once a stylus is detected, only the stylus draws and fingers scroll and zoom (palm rejection). Toggle it with the pencil button in the top bar.
- **Offline and installable:** a PWA with all data in IndexedDB. Nothing leaves the device.

## Keyboard shortcuts

| Key | Action |
| --- | --- |
| P / H / E / L / S / T | Pen / Highlighter / Eraser / Lasso / Shapes / Text |
| Ctrl/Cmd + C / X / V / D | Copy / cut / paste / duplicate the selection |
| Delete | Delete the selection |
| Page Up / Page Down | Previous / next page (arrow keys too when scrolling horizontally) |
| Hold Space | Pan with the mouse |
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
6. Productivity (templates, stickers, elements, presentation mode, audio)
7. Accounts, sync and sharing
8. AI features
9. Whiteboards and documents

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
