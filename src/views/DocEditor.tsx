import { useEffect, useRef, useState } from 'react'
import * as store from '../lib/db'
import { go } from '../lib/router'
import { download, safeName } from '../lib/export'
import { htmlToMarkdown, htmlToText, sanitizeHtml } from '../lib/richtext'
import { Menu } from '../components/Modal'
import { IconBack, IconMore } from '../components/Icons'
import { TabStrip } from './Widgets'
import { useT } from '../lib/i18n'
import type { Notebook } from '../lib/types'

type Cmd = { label: string; title: string; run: () => void; state?: string }

/** A typed text document: headings, lists, checklists, quotes, code, links and pictures. */
export function DocEditor(props: { id: string }) {
  const t = useT()
  const [nb, setNb] = useState<Notebook | null>(null)
  const [missing, setMissing] = useState(false)
  const [words, setWords] = useState(0)
  const [menu, setMenu] = useState(false)
  const [, setTick] = useState(0)
  const body = useRef<HTMLDivElement>(null)
  const nbRef = useRef<Notebook | null>(null)
  const dirty = useRef(false)
  const timer = useRef<number>(0)
  const imgInput = useRef<HTMLInputElement>(null)

  const load = async (initial: boolean) => {
    const n = await store.getNotebook(props.id)
    if (!n || n.trashedAt) return setMissing(true)
    nbRef.current = n
    setNb(n)
    if (body.current && (initial || !dirty.current)) {
      const html = sanitizeHtml(n.doc?.html ?? '')
      if (body.current.innerHTML !== html) body.current.innerHTML = html
      setWords(count(body.current))
    }
  }
  useEffect(() => {
    document.execCommand('defaultParagraphSeparator', false, 'p')
    void load(true)
    // Pick up edits made on another device.
    return store.onRemoteChange((items) => {
      if (items.some((i) => i.kind === 'notebook' && i.id === props.id)) void load(false)
    })
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [props.id])

  const save = async () => {
    window.clearTimeout(timer.current)
    const n = nbRef.current
    if (!n || !body.current || !dirty.current) return
    dirty.current = false
    const html = sanitizeHtml(body.current.innerHTML)
    nbRef.current = await store.updateNotebook({ ...n, doc: { html } })
  }
  const changed = () => {
    dirty.current = true
    if (body.current) setWords(count(body.current))
    window.clearTimeout(timer.current)
    timer.current = window.setTimeout(() => void save(), 600)
  }
  useEffect(() => {
    const flush = () => void save()
    window.addEventListener('pagehide', flush)
    return () => {
      window.removeEventListener('pagehide', flush)
      void save()
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])
  // Keep toolbar buttons in step with the cursor.
  useEffect(() => {
    const on = () => setTick((x) => x + 1)
    document.addEventListener('selectionchange', on)
    return () => document.removeEventListener('selectionchange', on)
  }, [])

  const exec = (cmd: string, value?: string) => {
    body.current?.focus()
    document.execCommand(cmd, false, value)
    changed()
  }
  const block = (tag: string) => exec('formatBlock', document.queryCommandValue('formatBlock').toLowerCase() === tag ? 'p' : tag)
  const checklist = () => {
    exec('insertUnorderedList')
    const sel = window.getSelection()
    const ul = sel?.anchorNode && (sel.anchorNode instanceof Element ? sel.anchorNode : sel.anchorNode.parentElement)?.closest('ul')
    if (ul) ul.classList.toggle('checklist')
    changed()
  }
  const link = () => {
    const url = window.prompt(t('Link address'), 'https://')
    if (url && /^(https?:|mailto:)/i.test(url)) exec('createLink', url)
  }
  const current = (tag: string) => document.queryCommandValue('formatBlock').toLowerCase() === tag
  const on = (c: string) => {
    try {
      return document.queryCommandState(c)
    } catch {
      return false
    }
  }
  const cmds: (Cmd | 'sep')[] = [
    { label: 'H1', title: t('Title'), run: () => block('h1'), state: current('h1') ? 'on' : '' },
    { label: 'H2', title: t('Heading'), run: () => block('h2'), state: current('h2') ? 'on' : '' },
    { label: 'H3', title: t('Subheading'), run: () => block('h3'), state: current('h3') ? 'on' : '' },
    'sep',
    { label: 'B', title: t('Bold'), run: () => exec('bold'), state: on('bold') ? 'on' : '' },
    { label: 'I', title: t('Italic'), run: () => exec('italic'), state: on('italic') ? 'on' : '' },
    { label: 'U', title: t('Underline'), run: () => exec('underline'), state: on('underline') ? 'on' : '' },
    { label: 'S', title: t('Strikethrough'), run: () => exec('strikeThrough'), state: on('strikeThrough') ? 'on' : '' },
    { label: '▮', title: t('Highlight'), run: () => exec('hiliteColor', '#fff3a3') },
    'sep',
    { label: '•', title: t('Bulleted list'), run: () => exec('insertUnorderedList') },
    { label: '1.', title: t('Numbered list'), run: () => exec('insertOrderedList') },
    { label: '☑', title: t('Checklist'), run: checklist },
    { label: '❝', title: t('Quote'), run: () => block('blockquote'), state: current('blockquote') ? 'on' : '' },
    { label: '</>', title: t('Code'), run: () => block('pre'), state: current('pre') ? 'on' : '' },
    'sep',
    { label: '🔗', title: t('Link'), run: link },
    { label: '🖼', title: t('Picture'), run: () => imgInput.current?.click() },
    { label: '—', title: t('Divider'), run: () => exec('insertHorizontalRule') },
  ]

  if (missing)
    return (
      <div className="empty-state">
        <p>{t('This document no longer exists.')}</p>
        <button className="btn" onClick={() => go.library()}>{t('Back to library')}</button>
      </div>
    )

  return (
    <div className="editor doc-editor">
      <TabStrip current={props.id} />
      <header className="ed-header">
        <button className="icon-btn" aria-label={t('Back to library')} onClick={() => (void save(), go.library(nb?.folderId ?? null))}>
          <IconBack />
        </button>
        {nb && (
          <input
            className="title-input"
            aria-label={t('Document title')}
            defaultValue={nb.title}
            key={nb.id}
            onBlur={(e) => {
              const v = e.target.value.trim()
              const n = nbRef.current
              if (n && v && v !== n.title) void store.updateNotebook({ ...n, title: v }).then((x) => (nbRef.current = x))
              else if (n) e.target.value = n.title
            }}
            onKeyDown={(e) => e.key === 'Enter' && (e.target as HTMLInputElement).blur()}
          />
        )}
        <div className="spacer" />
        <span className="page-count">{t('{n} words', { n: words })}</span>
        <div className="new-wrap">
          <button className="icon-btn" aria-label={t('More')} onClick={() => setMenu((v) => !v)}>
            <IconMore />
          </button>
          {menu && (
            <Menu
              onClose={() => setMenu(false)}
              items={[
                { label: t('Export as Markdown'), onSelect: () => body.current && download(new Blob([htmlToMarkdown(body.current.innerHTML)], { type: 'text/markdown' }), `${safeName(nb?.title ?? 'document')}.md`) },
                { label: t('Export as plain text'), onSelect: () => body.current && download(new Blob([htmlToText(body.current.innerHTML)], { type: 'text/plain' }), `${safeName(nb?.title ?? 'document')}.txt`) },
                { label: t('Print or save as PDF…'), onSelect: () => window.print() },
              ]}
            />
          )}
        </div>
      </header>
      <div className="doc-toolbar" role="toolbar" aria-label={t('Formatting')} onMouseDown={(e) => e.preventDefault()}>
        {cmds.map((c, i) =>
          c === 'sep' ? (
            <span key={i} className="sel-sep" />
          ) : (
            <button key={c.title} className={`doc-btn ${c.state ?? ''}`} title={c.title} aria-label={c.title} onClick={c.run}>
              {c.label}
            </button>
          ),
        )}
      </div>
      <div className="doc-scroll">
        <div
          ref={body}
          className="doc-body"
          contentEditable
          suppressContentEditableWarning
          spellCheck
          data-placeholder={t('Start writing…')}
          onInput={changed}
          onBlur={() => void save()}
          onPaste={(e) => {
            const html = e.clipboardData.getData('text/html')
            if (!html) return
            e.preventDefault()
            document.execCommand('insertHTML', false, sanitizeHtml(html))
            changed()
          }}
          onClick={(e) => {
            const li = (e.target as Element).closest('ul.checklist > li')
            if (li && e.nativeEvent.offsetX < 26) {
              li.setAttribute('data-checked', li.getAttribute('data-checked') === 'true' ? 'false' : 'true')
              changed()
            }
          }}
          onKeyDown={(e) => {
            if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'k') {
              e.preventDefault()
              link()
            }
          }}
        />
      </div>
      <input
        ref={imgInput}
        type="file"
        accept="image/png,image/jpeg,image/gif,image/webp"
        hidden
        onChange={(e) => {
          const f = e.target.files?.[0]
          e.target.value = ''
          if (!f) return
          const r = new FileReader()
          r.onload = () => exec('insertImage', String(r.result))
          r.readAsDataURL(f)
        }}
      />
    </div>
  )
}

function count(el: HTMLElement) {
  return (el.innerText.match(/\S+/g) ?? []).length
}
