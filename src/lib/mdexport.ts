import type { OutlineEntry, Page, TextBox } from './types'

/**
 * A notebook as Markdown: for every page a heading, a picture of the page and
 * its words (typed text top to bottom, sticky notes and recognised handwriting),
 * so notes can move into other apps with their text still editable.
 */
export function textBoxMarkdown(t: Pick<TextBox, 'text' | 'list'>) {
  const lines = t.text.replace(/\r\n?/g, '\n').split('\n')
  if (t.list === 'bullet') return lines.filter((l) => l.trim()).map((l) => `- ${l.trim()}`).join('\n')
  if (t.list === 'number') return lines.filter((l) => l.trim()).map((l, i) => `${i + 1}. ${l.trim()}`).join('\n')
  // Keep line breaks inside a box: two trailing spaces is a Markdown line break.
  return lines.map((l) => l.trimEnd()).join('  \n').trim()
}

export function pageMarkdown(page: Page, heading: string, image?: string) {
  const out = [`## ${heading}`]
  if (image) out.push(`![${heading}](${image})`)
  const texts = [...(page.texts ?? [])].filter((t) => t.text.trim()).sort((a, b) => a.y - b.y || a.x - b.x)
  for (const t of texts) out.push(textBoxMarkdown(t))
  for (const s of page.stickies ?? []) if (s.text.trim()) out.push(`> ${s.text.trim().replace(/\n/g, '\n> ')}`)
  const hw = (page.ocr?.lines ?? []).filter((l) => !(page.texts ?? []).some((t) => t.text.includes(l.t.trim()))).map((l) => l.t.trim()).filter(Boolean)
  if (hw.length) out.push(`*Handwriting (recognised):*\n\n${hw.join('  \n')}`)
  return out.join('\n\n')
}

/** Headings come from the outline where a page has an entry, otherwise "Page N". */
export function notebookMarkdown(title: string, pages: Page[], opts: { outline?: OutlineEntry[]; images?: (i: number) => string | undefined } = {}) {
  const names = new Map<string, string>()
  for (const o of opts.outline ?? []) if (!names.has(o.pageId)) names.set(o.pageId, o.title.trim())
  const body = pages.map((p, i) => pageMarkdown(p, names.get(p.id) || `Page ${i + 1}`, opts.images?.(i)))
  return `# ${title}\n\n${body.join('\n\n---\n\n')}\n`
}

export const imageName = (i: number) => `images/page-${String(i + 1).padStart(3, '0')}.png`

/** A .zip with the Markdown file and a picture of every page next to it. */
export async function exportMarkdownZip(title: string, fileBase: string, pages: Page[], outline?: OutlineEntry[]) {
  const [{ default: JSZip }, { pageToPng }] = await Promise.all([import('jszip'), import('./export')])
  const zip = new JSZip()
  for (let i = 0; i < pages.length; i++) zip.file(imageName(i), await pageToPng(pages[i], 1.5))
  zip.file(`${fileBase}.md`, notebookMarkdown(title, pages, { outline, images: imageName }))
  return zip.generateAsync({ type: 'blob' })
}
