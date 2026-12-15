import * as store from './db'
import { listFonts } from './fonts'
import { deleteFile, getFile, listFiles, saveFile } from './files'
import { newId } from './id'
import { openPdfData, pdfLinks, pdfOutline, pdfPageSizes } from './pdf'
import { PAGE_W, type Folder, type Notebook, type OutlineEntry, type Page } from './types'

/** Builds pages for every page of a PDF file, with its links. */
export async function pdfToPages(file: File | Blob, notebookId: string, name = 'document.pdf') {
  const data = await file.arrayBuffer()
  const stored = await saveFile(new Blob([data], { type: 'application/pdf' }), name)
  const doc = await openPdfData(data)
  const sizes = await pdfPageSizes(doc)
  const pages: Page[] = sizes.map((s, index) => ({
    id: newId(),
    notebookId,
    template: 'blank',
    paperColor: 'white',
    strokes: [],
    w: s.w,
    h: s.h,
    pdf: { fileId: stored.id, index },
  }))
  for (let i = 0; i < pages.length; i++) {
    const links = await pdfLinks(doc, i).catch(() => [])
    if (links.length)
      pages[i].links = links.map((l) => ({
        id: newId(), x: l.x, y: l.y, w: l.w, h: l.h,
        url: l.url, pageId: l.pageIndex !== undefined ? pages[l.pageIndex]?.id : undefined,
      }))
  }
  const outline: OutlineEntry[] = (await pdfOutline(doc).catch(() => []))
    .filter((o) => pages[o.pageIndex])
    .map((o) => ({ id: newId(), title: o.title, pageId: pages[o.pageIndex].id }))
  return { pages, outline }
}

async function replacePages(nb: Notebook, pages: Page[], outline?: OutlineEntry[]) {
  const initial = nb.pageIds
  await store.putPages(pages)
  const next = await store.updateNotebook({ ...nb, pageIds: pages.map((p) => p.id), outline })
  for (const id of initial) await store.deletePage(id)
  return next
}

const isPptx = (f: File) => /\.pptx$/i.test(f.name) || f.type.includes('presentationml')
export const isOfficeFile = (f: File) => /\.(docx|pptx)$/i.test(f.name) || /wordprocessingml|presentationml/.test(f.type)

/** Imports a Word document or PowerPoint deck as a new notebook of editable text and pictures. */
export async function importOfficeNotebook(file: File, folderId: string | null) {
  const { docxToPages, pptxToPages } = await import('./office')
  const nb = await store.createNotebook({ title: baseName(file.name), folderId, cover: isPptx(file) ? '#c0612b' : '#2b5797', template: 'blank', paperColor: 'white' })
  try {
    const pages = isPptx(file) ? await pptxToPages(file, nb.id) : await docxToPages(file, nb.id)
    return await replacePages(nb, pages)
  } catch (e) {
    await store.deleteNotebook(nb.id)
    throw e instanceof Error && /zip|central directory|end of data/i.test(e.message) ? new Error('This file could not be read. Is it a .docx or .pptx file?') : e
  }
}

/** A notebook made from plain text, such as an emailed note. */
export async function importTextNotebook(title: string, text: string, folderId: string | null) {
  const { textToPages } = await import('./office')
  const nb = await store.createNotebook({ title, folderId, cover: '#6b7f3a', template: 'blank', paperColor: 'white' })
  return replacePages(nb, await textToPages(title, text, nb.id))
}

/** Imports any supported file as a notebook; backups restore and return null. */
export async function importAnyFile(file: File, folderId: string | null): Promise<Notebook | null> {
  const name = file.name.toLowerCase()
  if (isOfficeFile(file)) return importOfficeNotebook(file, folderId)
  if (file.type === 'application/pdf' || name.endsWith('.pdf')) return importPdfNotebook(file, folderId)
  if (file.type.startsWith('image/') || /\.(png|jpe?g|webp)$/.test(name)) return importImagesNotebook([file], folderId)
  if (name.endsWith('.gutnotes')) {
    await importBackup(file)
    return null
  }
  throw new Error('GutNotes can open PDF, Word, PowerPoint, image and .gutnotes backup files.')
}

/** Copies a notebook opened from a share link into this library, with its PDFs and templates. */
export async function copySharedNotebook(title: string, pages: Page[], folderId: string | null = null) {
  const ids = new Set<string>()
  for (const p of pages) {
    if (p.pdf) ids.add(p.pdf.fileId)
    if (p.bgFileId) ids.add(p.bgFileId)
  }
  for (const id of ids) await getFile(id) // downloads through the link while it's open
  const nb = await store.createNotebook({ title, folderId, cover: '#4a6fa5', template: 'blank', paperColor: 'white' })
  const copies = pages.map((p) => ({ ...structuredClone(p), id: newId(), notebookId: nb.id, ocr: undefined, removedStrokeIds: undefined }))
  const byOld = new Map(pages.map((p, i) => [p.id, copies[i].id]))
  // Keep page links working inside the copy.
  for (const c of copies)
    c.links = c.links?.flatMap((l) => (!l.pageId ? [l] : byOld.has(l.pageId) ? [{ ...l, pageId: byOld.get(l.pageId)! }] : []))
  return replacePages(nb, copies)
}

const baseName = (n: string) => n.replace(/\.[^.]+$/, '') || 'Imported'

export async function importPdfNotebook(file: File, folderId: string | null) {
  const nb = await store.createNotebook({ title: baseName(file.name), folderId, cover: '#2f4b7c', template: 'blank', paperColor: 'white' })
  const { pages, outline } = await pdfToPages(file, nb.id, file.name)
  return replacePages(nb, pages, outline.length ? outline : undefined)
}

async function imageInfo(file: File) {
  const src = await new Promise<string>((res, rej) => {
    const r = new FileReader()
    r.onload = () => res(r.result as string)
    r.onerror = rej
    r.readAsDataURL(file)
  })
  const img = new Image()
  img.src = src
  await img.decode()
  return { src, w: img.naturalWidth, h: img.naturalHeight }
}

/** One page per image, sized to the image's shape. */
export async function imagesToPages(files: File[], notebookId: string) {
  const pages: Page[] = []
  for (const f of files) {
    const info = await imageInfo(f)
    const w = PAGE_W
    const h = Math.round((w * info.h) / info.w)
    pages.push({
      id: newId(), notebookId, template: 'blank', paperColor: 'white', strokes: [], w, h,
      images: [{ id: newId(), x: 0, y: 0, w, h, src: info.src }],
    })
  }
  return pages
}

export async function importImagesNotebook(files: File[], folderId: string | null) {
  const nb = await store.createNotebook({ title: baseName(files[0].name), folderId, cover: '#3d7d3a', template: 'blank', paperColor: 'white' })
  return replacePages(nb, await imagesToPages(files, nb.id))
}

/** Moves every page of `from` to the end of `into`, then removes `from`. */
export async function mergeNotebooks(from: Notebook, into: Notebook) {
  const pages = (await store.getPages(from)).map((p) => ({ ...p, notebookId: into.id }))
  await store.putPages(pages)
  await store.updateNotebook({
    ...into,
    pageIds: [...into.pageIds, ...pages.map((p) => p.id)],
    outline: [...(into.outline ?? []), ...(from.outline ?? [])],
  })
  await store.updateNotebook({ ...from, pageIds: [] }, false)
  await store.deleteNotebook(from.id)
}

/** Copies pages into another notebook with fresh ids. */
export async function copyPagesTo(pages: Page[], target: Notebook) {
  const copies = pages.map((p) => ({ ...structuredClone(p), id: newId(), notebookId: target.id, links: undefined }))
  await store.putPages(copies)
  await store.updateNotebook({ ...target, pageIds: [...target.pageIds, ...copies.map((p) => p.id)] })
}

// ---------- backup ----------
interface Backup {
  app: 'gutnotes'
  version: 1
  exportedAt: number
  folders: Folder[]
  notebooks: Notebook[]
  pages: Page[]
  files: { id: string; name: string; type: string; data: string }[]
}

const toBase64 = async (b: Blob) => {
  const bytes = new Uint8Array(await b.arrayBuffer())
  let s = ''
  for (let i = 0; i < bytes.length; i += 0x8000) s += String.fromCharCode(...bytes.subarray(i, i + 0x8000))
  return btoa(s)
}
const fromBase64 = (s: string, type: string) => {
  const bin = atob(s)
  const bytes = new Uint8Array(bin.length)
  for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i)
  return new Blob([bytes], { type })
}

/** Everything, or only the given notebooks. */
export async function exportBackup(only?: Set<string>) {
  const notebooks = (await store.listNotebooks()).filter((n) => !only || only.has(n.id))
  const pages: Page[] = []
  for (const nb of notebooks) pages.push(...(await store.getPages(nb)))
  const used = new Set([...pages.flatMap((p) => [p.pdf?.fileId, p.bgFileId]), ...notebooks.flatMap((n) => (n.recordings ?? []).map((r) => r.fileId))].filter(Boolean) as string[])
  const files = await Promise.all(
    (await listFiles()).filter((f) => used.has(f.id)).map(async (f) => ({ id: f.id, name: f.name, type: f.type, data: await toBase64(f.data) })),
  )
  const backup: Backup = { app: 'gutnotes', version: 1, exportedAt: Date.now(), folders: only ? [] : await store.listFolders(), notebooks: only ? notebooks.map((n) => ({ ...n, folderId: null })) : notebooks, pages, files }
  return new Blob([JSON.stringify(backup)], { type: 'application/json' })
}

/** Restores a backup. Items with the same id are replaced by the backup's version. */
export async function importBackup(file: File) {
  const b = JSON.parse(await file.text()) as Backup
  if (b.app !== 'gutnotes' || !Array.isArray(b.notebooks)) throw new Error('This is not a GutNotes backup file.')
  for (const f of b.files ?? []) await saveFile(fromBase64(f.data, f.type), f.name, f.id)
  for (const f of b.folders ?? []) await store.updateFolder(f)
  await store.putPages(b.pages ?? [])
  for (const nb of b.notebooks) await store.updateNotebook(nb, false)
  return b.notebooks.length
}

/**
 * Restores a backup as new copies (fresh ids), so it can't clash with
 * notebooks that were since edited or deleted and synced.
 */
export async function restoreBackupCopies(blob: Blob) {
  const b = JSON.parse(await blob.text()) as Backup
  if (b.app !== 'gutnotes' || !Array.isArray(b.notebooks)) throw new Error('This is not a GutNotes backup file.')
  for (const f of b.files ?? []) await saveFile(fromBase64(f.data, f.type), f.name, f.id)
  const pagesByNb = new Map<string, Page[]>()
  for (const p of b.pages ?? []) pagesByNb.set(p.notebookId, [...(pagesByNb.get(p.notebookId) ?? []), p])
  const date = new Date(b.exportedAt).toLocaleDateString()
  let n = 0
  for (const nb of b.notebooks) {
    if (nb.trashedAt) continue
    const byId = new Map((pagesByNb.get(nb.id) ?? []).map((p) => [p.id, p]))
    const pages = nb.pageIds.map((id) => byId.get(id)).filter((p): p is Page => !!p)
    const copy = await copySharedNotebook(`${nb.title} (restored ${date})`, pages)
    await store.updateNotebook({ ...copy, cover: nb.cover, outline: undefined, cards: nb.cards, recordings: nb.recordings })
    n++
  }
  return n
}

/** Deletes stored files no page uses any more. */
export async function pruneFiles() {
  const notebooks = await store.listNotebooks()
  const used = new Set<string>()
  for (const nb of notebooks) for (const p of await store.getPages(nb)) [p.pdf?.fileId, p.bgFileId].forEach((id) => id && used.add(id))
  for (const nb of notebooks) for (const r of nb.recordings ?? []) used.add(r.fileId)
  for (const f of listFonts()) used.add(f.fileId)
  for (const f of await listFiles()) if (!used.has(f.id) && Date.now() - f.createdAt > 60_000) await deleteFile(f.id)
}
