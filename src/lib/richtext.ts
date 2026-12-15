/** Allow-list cleanup for text documents, so pasted or synced HTML can't run scripts or load remote content. */
const TAGS = new Set(['P', 'H1', 'H2', 'H3', 'B', 'STRONG', 'I', 'EM', 'U', 'S', 'STRIKE', 'UL', 'OL', 'LI', 'BLOCKQUOTE', 'PRE', 'CODE', 'A', 'BR', 'HR', 'DIV', 'SPAN', 'IMG', 'TABLE', 'TBODY', 'TR', 'TD', 'TH', 'MARK'])
const DROP = new Set(['SCRIPT', 'STYLE', 'IFRAME', 'OBJECT', 'EMBED', 'TEMPLATE', 'NOSCRIPT', 'SVG', 'MATH', 'LINK', 'META', 'FORM', 'INPUT', 'BUTTON', 'SELECT', 'TEXTAREA'])

function cleanNode(node: Node, doc: Document): Node | null {
  if (node.nodeType === Node.TEXT_NODE) return doc.createTextNode(node.textContent ?? '')
  if (node.nodeType !== Node.ELEMENT_NODE) return null
  const el = node as Element
  if (DROP.has(el.tagName)) return null
  const kids = [...el.childNodes].map((c) => cleanNode(c, doc)).filter((c): c is Node => !!c)
  if (!TAGS.has(el.tagName)) {
    const frag = doc.createDocumentFragment()
    kids.forEach((k) => frag.appendChild(k))
    return frag
  }
  const out = doc.createElement(el.tagName.toLowerCase())
  if (el.tagName === 'A') {
    const href = el.getAttribute('href') ?? ''
    if (/^(https?:|mailto:)/i.test(href)) {
      out.setAttribute('href', href)
      out.setAttribute('target', '_blank')
      out.setAttribute('rel', 'noopener noreferrer')
    }
  }
  if (el.tagName === 'IMG') {
    const src = el.getAttribute('src') ?? ''
    if (!/^data:image\/(png|jpe?g|gif|webp);base64,/i.test(src)) return null
    out.setAttribute('src', src)
  }
  if (el.tagName === 'UL' && el.classList.contains('checklist')) out.setAttribute('class', 'checklist')
  if (el.tagName === 'LI' && el.getAttribute('data-checked') === 'true') out.setAttribute('data-checked', 'true')
  kids.forEach((k) => out.appendChild(k))
  return out
}

export function sanitizeHtml(html: string) {
  const doc = new DOMParser().parseFromString(`<body>${html}</body>`, 'text/html')
  const out = document.implementation.createHTMLDocument('')
  const wrap = out.createElement('div')
  for (const c of [...doc.body.childNodes]) {
    const n = cleanNode(c, out)
    if (n) wrap.appendChild(n)
  }
  return wrap.innerHTML
}

/** Plain text of a document, for search, AI and word counts. */
export function htmlToText(html: string) {
  const doc = new DOMParser().parseFromString(`<body>${html}</body>`, 'text/html')
  doc.querySelectorAll('br').forEach((b) => b.replaceWith('\n'))
  doc.querySelectorAll('p,h1,h2,h3,li,blockquote,pre,div,tr').forEach((b) => b.append('\n'))
  return (doc.body.textContent ?? '').replace(/\n{3,}/g, '\n\n').trim()
}

/** Markdown export of a document. */
export function htmlToMarkdown(html: string) {
  const doc = new DOMParser().parseFromString(`<body>${html}</body>`, 'text/html')
  const inline = (n: Node): string => {
    if (n.nodeType === Node.TEXT_NODE) return n.textContent ?? ''
    if (n.nodeType !== Node.ELEMENT_NODE) return ''
    const el = n as Element
    const inner = [...el.childNodes].map(inline).join('')
    switch (el.tagName) {
      case 'B': case 'STRONG': return inner.trim() ? `**${inner}**` : inner
      case 'I': case 'EM': return inner.trim() ? `*${inner}*` : inner
      case 'S': case 'STRIKE': return `~~${inner}~~`
      case 'CODE': return `\`${inner}\``
      case 'A': return `[${inner}](${el.getAttribute('href') ?? ''})`
      case 'BR': return '\n'
      default: return inner
    }
  }
  const out: string[] = []
  const block = (el: Element, depth = 0) => {
    switch (el.tagName) {
      case 'H1': out.push(`# ${inline(el)}`); break
      case 'H2': out.push(`## ${inline(el)}`); break
      case 'H3': out.push(`### ${inline(el)}`); break
      case 'BLOCKQUOTE': out.push(inline(el).split('\n').map((l) => `> ${l}`).join('\n')); break
      case 'PRE': out.push('```\n' + (el.textContent ?? '') + '\n```'); break
      case 'HR': out.push('---'); break
      case 'UL': case 'OL': {
        const check = el.classList.contains('checklist')
        ;[...el.children].forEach((li, i) => {
          const mark = check ? `- [${li.getAttribute('data-checked') === 'true' ? 'x' : ' '}] ` : el.tagName === 'OL' ? `${i + 1}. ` : '- '
          const own = [...li.childNodes].filter((c) => !(c instanceof Element && /^(UL|OL)$/.test(c.tagName)))
          out.push('  '.repeat(depth) + mark + own.map(inline).join('').trim())
          li.querySelectorAll(':scope > ul, :scope > ol').forEach((sub) => block(sub, depth + 1))
        })
        break
      }
      default: {
        const t = inline(el).trim()
        if (t) out.push(t)
      }
    }
  }
  for (const c of [...doc.body.childNodes]) {
    if (c instanceof Element) block(c)
    else if (c.textContent?.trim()) out.push(c.textContent.trim())
  }
  return out.join('\n\n') + '\n'
}
