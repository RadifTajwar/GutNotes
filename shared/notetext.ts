/**
 * Plain-text views of notes and a small Markdown-to-HTML converter, used by
 * the AI assistant connector (server/routes/mcp.ts). Runs without a DOM.
 */

const ENTITIES: Record<string, string> = { amp: '&', lt: '<', gt: '>', quot: '"', '#39': "'", apos: "'", nbsp: ' ' }

export function escapeHtml(s: string) {
  return s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;').replace(/'/g, '&#39;')
}

function decode(s: string) {
  return s.replace(/&(#\d+|#x[0-9a-f]+|\w+);/gi, (m, e: string) => {
    if (e[0] === '#') {
      const n = e[1] === 'x' || e[1] === 'X' ? parseInt(e.slice(2), 16) : parseInt(e.slice(1), 10)
      return Number.isFinite(n) && n > 0 && n < 0x110000 ? String.fromCodePoint(n) : m
    }
    return ENTITIES[e.toLowerCase()] ?? m
  })
}

/** Markdown-flavoured plain text of a text document's HTML. */
export function docHtmlToText(html: string) {
  let s = html
  s = s.replace(/<(script|style)[\s\S]*?<\/\1>/gi, '')
  s = s.replace(/<h([1-3])[^>]*>/gi, (_m, n: string) => '\n' + '#'.repeat(Number(n)) + ' ')
  s = s.replace(/<li[^>]*data-checked="true"[^>]*>/gi, '\n- [x] ')
  s = s.replace(/<ul[^>]*class="[^"]*checklist[^"]*"[^>]*>([\s\S]*?)<\/ul>/gi, (_m, inner: string) =>
    inner.replace(/<li(?![^>]*data-checked="true")[^>]*>/gi, '\n- [ ] '),
  )
  s = s.replace(/<li[^>]*>/gi, '\n- ')
  s = s.replace(/<(b|strong)>/gi, '**').replace(/<\/(b|strong)>/gi, '**')
  s = s.replace(/<(i|em)>/gi, '*').replace(/<\/(i|em)>/gi, '*')
  s = s.replace(/<br\s*\/?>/gi, '\n').replace(/<hr[^>]*>/gi, '\n---\n')
  s = s.replace(/<\/(p|h[1-3]|li|blockquote|pre|div|tr|ul|ol)>/gi, '\n')
  s = s.replace(/<blockquote[^>]*>/gi, '\n> ')
  s = s.replace(/<img[^>]*alt="([^"]*)"[^>]*>/gi, '[image: $1]').replace(/<img[^>]*>/gi, '[image]')
  s = s.replace(/<[^>]+>/g, '')
  return decode(s)
    .split('\n')
    .map((l) => l.replace(/\s+$/, ''))
    .join('\n')
    .replace(/\n{3,}/g, '\n\n')
    .trim()
}

function inline(s: string) {
  return escapeHtml(s)
    .replace(/`([^`]+)`/g, '<code>$1</code>')
    .replace(/\*\*([^*]+)\*\*/g, '<b>$1</b>')
    .replace(/(^|[^*])\*([^*\s][^*]*)\*/g, '$1<i>$2</i>')
    .replace(/~~([^~]+)~~/g, '<s>$1</s>')
    .replace(/\[([^\]]+)\]\((https?:\/\/[^)\s]+)\)/g, (_m, t: string, u: string) => `<a href="${u}">${t}</a>`)
}

/**
 * HTML for a text document from Markdown: headings, paragraphs, bullet,
 * numbered and check lists, quotes, code blocks, rules, bold, italic, code
 * and links. Everything else is kept as escaped text.
 */
export function markdownToHtml(md: string) {
  const lines = md.replace(/\r\n?/g, '\n').split('\n')
  const out: string[] = []
  let list: { tag: 'ul' | 'ol'; check: boolean; items: string[] } | null = null
  let para: string[] = []
  const flushPara = () => {
    if (para.length) out.push(`<p>${para.map(inline).join('<br>')}</p>`)
    para = []
  }
  const flushList = () => {
    if (list) out.push(`<${list.tag}${list.check ? ' class="checklist"' : ''}>${list.items.join('')}</${list.tag}>`)
    list = null
  }
  for (let i = 0; i < lines.length; i++) {
    const line = lines[i]
    if (/^```/.test(line)) {
      flushPara()
      flushList()
      const code: string[] = []
      while (++i < lines.length && !/^```/.test(lines[i])) code.push(lines[i])
      out.push(`<pre>${escapeHtml(code.join('\n'))}</pre>`)
      continue
    }
    const h = line.match(/^(#{1,3})\s+(.*)$/)
    const check = line.match(/^\s*[-*]\s+\[( |x|X)\]\s+(.*)$/)
    const bullet = line.match(/^\s*[-*+]\s+(.*)$/)
    const num = line.match(/^\s*\d+[.)]\s+(.*)$/)
    if (h) {
      flushPara()
      flushList()
      out.push(`<h${h[1].length}>${inline(h[2])}</h${h[1].length}>`)
    } else if (check || bullet || num) {
      flushPara()
      const tag = num ? 'ol' : 'ul'
      const isCheck = !!check
      if (!list || list.tag !== tag || list.check !== isCheck) {
        flushList()
        list = { tag, check: isCheck, items: [] }
      }
      const text = check ? check[2] : bullet ? bullet[1] : num![1]
      const attr = check ? ` data-checked="${check[1] === ' ' ? 'false' : 'true'}"` : ''
      list!.items.push(`<li${attr}>${inline(text)}</li>`)
    } else if (/^>\s?/.test(line)) {
      flushPara()
      flushList()
      out.push(`<blockquote>${inline(line.replace(/^>\s?/, ''))}</blockquote>`)
    } else if (/^\s*(---|\*\*\*|___)\s*$/.test(line)) {
      flushPara()
      flushList()
      out.push('<hr>')
    } else if (!line.trim()) {
      flushPara()
      flushList()
    } else {
      flushList()
      para.push(line)
    }
  }
  flushPara()
  flushList()
  return out.join('')
}

interface PageLike {
  texts?: { text?: string }[]
  stickies?: { text?: string }[]
  ocr?: { lines?: { t?: string }[] }
  pdf?: unknown
}

/** Typed text, sticky notes and recognised handwriting on one page. */
export function pageText(page: PageLike) {
  const parts: string[] = []
  for (const t of page.texts ?? []) if (t.text?.trim()) parts.push(t.text.trim())
  for (const s of page.stickies ?? []) if (s.text?.trim()) parts.push(`[sticky note] ${s.text.trim()}`)
  const ocr = (page.ocr?.lines ?? []).map((l) => l.t ?? '').filter((t) => t.trim())
  if (ocr.length) parts.push(`[handwriting, recognised] ${ocr.join('\n')}`)
  return parts.join('\n')
}
