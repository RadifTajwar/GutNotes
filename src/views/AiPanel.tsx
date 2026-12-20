import { useEffect, useRef, useState } from 'react'
import { t as tr } from '../lib/i18n'
import {
  aiInfo, askAi, gatherSources, markWork, pageImage, type WorkReport, joinedText, makeMindMap, makeQuiz, markdownToPlain, pageText, readMath, rewrite, spellcheck, summarize,
  TEXT_OPS, type AiInfo, type Img, type MapNode, type TextOp,
} from '../lib/ai'
import { latexToImage } from '../lib/math'
import { recognizePage, recognizeStrokes } from '../lib/ocr'
import { textToPages } from '../lib/office'
import { newId } from '../lib/id'
import { applyMarks, clearMarks, hasMarks, scoreText, tutorLayerId, VERDICT_COLOR, withoutMarks } from '../lib/tutor'
import type { Box } from '../lib/geometry'
import { PAGE_H, PAGE_W, type Flashcard, type Notebook, type Page, type Stroke, type TextBox } from '../lib/types'

export type AiTab = 'ask' | 'selection' | 'tutor' | 'summary' | 'quiz' | 'map'

/** What the lasso has selected, prepared for the AI. */
export interface SelectionSnapshot {
  page: Page
  box: Box
  image: Img
  /** Typed text boxes in the selection. */
  texts: TextBox[]
  /** Handwriting in the selection. */
  ink: Stroke[]
}

export interface SpellMark {
  id: string
  x: number
  y: number
  w: number
  h: number
  word: string
  fix: string
}

type Scope = 'notebook' | 'page' | 'selection'

interface Props {
  nb: Notebook
  pages: Page[]
  currentPage: number
  tab: AiTab
  onTab: (t: AiTab) => void
  hasSelection: boolean
  snapshot: () => Promise<SelectionSnapshot | null>
  getPage: (id: string) => Page | undefined
  commit: (next: Page) => void
  insertPages: (at: number, pages: Page[]) => Promise<void>
  saveCards: (cards: Flashcard[]) => void
  onStudy: () => void
  onJump: (pageId: string) => void
  onSpell: (pageId: string, marks: SpellMark[]) => void
  /** Id of the layer the tutor writes on, created if needed. */
  tutorLayer: () => Promise<string>
  onClose: () => void
}

interface Turn {
  q: string
  a?: string
  error?: string
  scope: Scope
}

const errText = (e: unknown) => (e instanceof Error ? e.message : 'Something went wrong.')

export function AiPanel(p: Props) {
  const [info, setInfo] = useState<AiInfo | null>(null)
  const [busy, setBusy] = useState<string | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [note, setNote] = useState<string | null>(null)
  useEffect(() => {
    void aiInfo().then(setInfo)
  }, [])

  const run = async (label: string, fn: () => Promise<void>) => {
    if (busy) return
    setBusy(label)
    setError(null)
    setNote(null)
    try {
      await fn()
    } catch (e) {
      setError(errText(e))
    } finally {
      setBusy(null)
    }
  }

  const tabs: { id: AiTab; label: string }[] = [
    { id: 'ask', label: 'Ask' },
    ...(p.hasSelection ? [{ id: 'selection' as const, label: 'Selection' }] : []),
    { id: 'tutor', label: 'Check work' },
    { id: 'summary', label: 'Summary' },
    { id: 'quiz', label: 'Quiz' },
    { id: 'map', label: 'Mind map' },
  ]
  const tab = p.tab === 'selection' && !p.hasSelection ? 'ask' : p.tab

  return (
    <aside className="comments-panel ai-panel" aria-label={tr('AI assistant')} onPointerDown={(e) => e.stopPropagation()}>
      <div className="cp-head">
        <b>{tr('AI assistant')}</b>
        <button className="btn small" onClick={p.onClose}>{tr('Close')}</button>
      </div>
      {info && !info.enabled ? (
        <p className="muted">
          AI features aren't set up on this server yet. The owner adds a free Gemini key (<code>GEMINI_API_KEY</code>) to turn them on.
        </p>
      ) : (
        <>
          <div className="seg small ai-tabs" role="tablist">
            {tabs.map((t) => (
              <button key={t.id} role="tab" aria-selected={tab === t.id} className={tab === t.id ? 'on' : ''} onClick={() => p.onTab(t.id)}>
                {t.label}
              </button>
            ))}
          </div>
          {tab === 'ask' && <AskTab {...p} busy={busy} run={run} />}
          {tab === 'selection' && <SelectionTab {...p} busy={busy} run={run} setNote={setNote} />}
          {tab === 'tutor' && <TutorTab {...p} busy={busy} run={run} />}
          {tab === 'summary' && <SummaryTab {...p} busy={busy} run={run} />}
          {tab === 'quiz' && <QuizTab {...p} busy={busy} run={run} setNote={setNote} />}
          {tab === 'map' && <MapTab {...p} busy={busy} run={run} setNote={setNote} />}
          {busy && <p className="ai-busy">{busy}</p>}
          {error && <p className="error">{error}</p>}
          {note && <p className="ai-note">{note}</p>}
          <p className="muted ai-foot">{tr('AI can make mistakes. Check important answers against your notes.')}</p>
        </>
      )}
    </aside>
  )
}

type TabProps = Props & { busy: string | null; run: (label: string, fn: () => Promise<void>) => Promise<void> }

function ScopePicker(props: { value: Scope; onChange: (s: Scope) => void; selection?: boolean }) {
  return (
    <div className="seg small">
      {(['notebook', 'page', ...(props.selection ? ['selection' as const] : [])] as Scope[]).map((s) => (
        <button key={s} className={props.value === s ? 'on' : ''} onClick={() => props.onChange(s)}>
          {s === 'notebook' ? 'Whole notebook' : s === 'page' ? 'This page' : 'Selection'}
        </button>
      ))}
    </div>
  )
}

const allIndexes = (pages: Page[]) => pages.map((_, i) => i)

/** Shows an answer with [p3]-style citations as buttons that jump to the page. */
function Answer(props: { text: string; pages: Page[]; onJump: (id: string) => void }) {
  const parts = props.text.split(/(\[(?:p\d+(?:\s*,\s*p\d+)*|sel)\])/g)
  return (
    <div className="ai-answer">
      {parts.map((part, i) => {
        const m = /^\[(p[\d,\sp]+)\]$/.exec(part)
        if (!m) return part === '[sel]' ? <span key={i} className="cite">selection</span> : <span key={i}>{part}</span>
        return m[1].split(/\s*,\s*/).map((ref) => {
          const n = Number(ref.slice(1))
          const page = props.pages[n - 1]
          return page ? (
            <button key={`${i}-${ref}`} className="cite" title={`Go to page ${n}`} onClick={() => props.onJump(page.id)}>
              p.{n}
            </button>
          ) : null
        })
      })}
    </div>
  )
}

function AskTab(p: TabProps) {
  const [scope, setScope] = useState<Scope>(p.hasSelection ? 'selection' : 'notebook')
  const [q, setQ] = useState('')
  const [turns, setTurns] = useState<Turn[]>([])
  const end = useRef<HTMLDivElement>(null)
  useEffect(() => {
    end.current?.scrollIntoView({ block: 'end' })
  }, [turns])
  useEffect(() => {
    if (!p.hasSelection && scope === 'selection') setScope('notebook')
  }, [p.hasSelection, scope])

  const ask = () => {
    const question = q.trim()
    if (!question) return
    setQ('')
    const idx = turns.length
    setTurns((t) => [...t, { q: question, scope }])
    void p.run('Thinking…', async () => {
      try {
        let answer: string
        if (scope === 'selection') {
          const s = await p.snapshot()
          if (!s) throw new Error('Select something with the lasso first.')
          const text = [...s.texts.map((t) => t.text)].join('\n')
          answer = await askAi(question, text ? [{ ref: 'sel', text }] : [], [{ ref: 'sel', ...s.image }])
        } else {
          const indexes = scope === 'page' ? [p.currentPage] : [p.currentPage, ...allIndexes(p.pages).filter((i) => i !== p.currentPage)]
          const { sources, images } = await gatherSources(p.pages, indexes)
          sources.sort((a, b) => Number(a.ref.slice(1)) - Number(b.ref.slice(1)))
          if (!sources.length && !images.length) throw new Error('There is nothing on these pages to ask about yet.')
          answer = await askAi(question, sources, images)
        }
        setTurns((t) => t.map((x, i) => (i === idx ? { ...x, a: answer } : x)))
      } catch (e) {
        setTurns((t) => t.map((x, i) => (i === idx ? { ...x, error: errText(e) } : x)))
      }
    })
  }

  return (
    <div className="ai-tab">
      <ScopePicker value={scope} onChange={setScope} selection={p.hasSelection} />
      <div className="ai-turns">
        {turns.length === 0 && <p className="muted">{tr('Ask anything about your notes. Answers point to the pages they come from.')}</p>}
        {turns.map((t, i) => (
          <div key={i} className="ai-turn">
            <div className="ai-q">{t.q}</div>
            {t.a && <Answer text={t.a} pages={p.pages} onJump={p.onJump} />}
            {t.error && <p className="error">{t.error}</p>}
          </div>
        ))}
        <div ref={end} />
      </div>
      <form
        className="ai-ask"
        onSubmit={(e) => {
          e.preventDefault()
          ask()
        }}
      >
        <textarea
          className="text-input"
          rows={2}
          placeholder={tr('Ask about your notes…')}
          value={q}
          onChange={(e) => setQ(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === 'Enter' && !e.shiftKey) {
              e.preventDefault()
              ask()
            }
          }}
        />
        <button className="btn primary" disabled={!q.trim() || !!p.busy}>{tr('Ask')}</button>
      </form>
    </div>
  )
}

/** Reads the selection as text: typed boxes plus recognised handwriting. */
async function selectionText(s: SelectionSnapshot) {
  const parts = s.texts.map((t) => t.text)
  if (s.ink.length) {
    const res = await recognizeStrokes(s.ink.filter((x) => x.tool === 'pen' && !x.shape)).catch(() => null)
    if (res?.lines.length) parts.push(res.lines.map((l) => l.t).join('\n'))
  }
  return parts.join('\n').trim()
}

function SelectionTab(p: TabProps & { setNote: (s: string | null) => void }) {
  const [check, setCheck] = useState<{ ok: boolean; note: string; latex: string } | null>(null)
  const snap = async () => {
    const s = await p.snapshot()
    if (!s) throw new Error('Select something with the lasso first.')
    return s
  }

  const convertMath = () =>
    p.run('Reading your math…', async () => {
      const s = await snap()
      const r = await readMath(s.image)
      if (!r.latex) throw new Error('No math found in the selection.')
      const pen = s.ink.find((x) => x.tool === 'pen')
      const color = pen?.color ?? '#1a1a1a'
      const img = await latexToImage(r.latex, color, 24)
      const k = Math.min(s.box.w / img.w, s.box.h / img.h, 2.5)
      const w = img.w * k
      const h = img.h * k
      const page = p.getPage(s.page.id)
      if (!page) return
      const gone = new Set(s.ink.map((x) => x.id))
      p.commit({
        ...page,
        strokes: page.strokes.filter((x) => !gone.has(x.id)),
        images: [...(page.images ?? []), { id: newId(), x: s.box.x, y: s.box.y + (s.box.h - h) / 2, w, h, src: img.src, math: { tex: r.latex, color, size: 24 } }],
      })
      p.setNote(`Converted: ${r.latex}. Undo brings your handwriting back.`)
    })

  const checkMath = () =>
    p.run('Checking your working…', async () => {
      const s = await snap()
      const r = await readMath(s.image, true)
      setCheck(r)
    })

  const restyle = () =>
    p.run('Tidying handwriting…', async () => {
      const s = await snap()
      const ink = s.ink.filter((x) => x.tool === 'pen' && !x.shape)
      if (!ink.length) throw new Error('The selection has no handwriting.')
      const res = await recognizeStrokes(ink)
      if (!res.lines.length) throw new Error("Couldn't read that handwriting.")
      const page = p.getPage(s.page.id)
      if (!page) return
      const boxes: TextBox[] = res.lines.map((l) => ({
        id: newId(),
        x: l.x,
        y: l.y - l.h * 0.15,
        w: Math.max(l.w * 1.15, 60),
        text: l.t,
        color: ink[0].color,
        size: Math.round(Math.min(64, Math.max(12, l.h * 0.85))),
        font: 'hand',
      }))
      const gone = new Set(ink.map((x) => x.id))
      p.commit({ ...page, strokes: page.strokes.filter((x) => !gone.has(x.id)), texts: [...(page.texts ?? []), ...boxes] })
      p.setNote('Handwriting restyled as neat text you can edit. Undo brings the original back.')
    })

  const doRewrite = (op: TextOp) =>
    p.run('Rewriting…', async () => {
      const s = await snap()
      const text = await selectionText(s)
      if (!text) throw new Error('No text found in the selection.')
      const out = await rewrite(op, text)
      const page = p.getPage(s.page.id)
      if (!page) return
      if (s.texts.length === 1 && !s.ink.length) {
        const id = s.texts[0].id
        p.commit({ ...page, texts: page.texts?.map((t) => (t.id === id ? { ...t, text: out } : t)) })
      } else {
        const like = s.texts[0]
        const box: TextBox = {
          id: newId(),
          x: s.box.x,
          y: s.box.y + s.box.h + 16,
          w: Math.max(240, s.box.w),
          text: out,
          color: like?.color ?? s.ink[0]?.color ?? '#1a1a1a',
          size: like?.size ?? 18,
          font: like?.font ?? 'sans',
        }
        p.commit({ ...page, texts: [...(page.texts ?? []), box] })
        p.setNote('Added the new text under your selection.')
      }
    })

  return (
    <div className="ai-tab">
      <p className="muted">{tr('Do something with what you selected.')}</p>
      <div className="ai-actions">
        <button className="btn" onClick={() => p.onTab('ask')}>{tr('Ask about it…')}</button>
        <button className="btn" disabled={!!p.busy} onClick={convertMath}>{tr('Math to typed')}</button>
        <button className="btn" disabled={!!p.busy} onClick={checkMath}>{tr('Check my math')}</button>
        <button className="btn" disabled={!!p.busy} onClick={restyle}>{tr('Restyle handwriting')}</button>
      </div>
      {check && (
        <div className={`ai-check ${check.ok ? 'ok' : 'bad'}`}>
          <b>{check.ok ? '✓ Looks right' : '✗ Something is off'}</b>
          {check.note && <p>{check.note}</p>}
        </div>
      )}
      <b className="ai-sub">{tr('Rewrite text')}</b>
      <div className="ai-actions">
        {TEXT_OPS.map((o) => (
          <button key={o.id} className="chip" disabled={!!p.busy} onClick={() => doRewrite(o.id)}>
            {o.label}
          </button>
        ))}
      </div>
    </div>
  )
}

function SummaryTab(p: TabProps) {
  const [scope, setScope] = useState<Scope>('notebook')
  const [summary, setSummary] = useState<string | null>(null)
  const go = () =>
    p.run('Summarizing…', async () => {
      const text = await joinedText(p.pages, scope === 'page' ? [p.currentPage] : allIndexes(p.pages))
      if (!text.trim()) throw new Error('No readable text on these pages yet. Handwriting is read in the background; try again in a moment.')
      setSummary(await summarize(p.nb.title, text))
    })
  const addPage = () =>
    p.run('Adding pages…', async () => {
      if (!summary) return
      const pages = await textToPages(`Summary: ${p.nb.title}`, markdownToPlain(summary), p.nb.id)
      await p.insertPages(p.pages.length, pages)
    })
  return (
    <div className="ai-tab">
      <ScopePicker value={scope} onChange={setScope} />
      <button className="btn primary" disabled={!!p.busy} onClick={go}>{tr('Summarize')}</button>
      {summary && (
        <>
          <div className="ai-answer">{markdownToPlain(summary)}</div>
          <div className="ai-actions">
            <button className="btn" onClick={addPage}>{tr('Add as a page at the end')}</button>
            <button className="btn" onClick={() => void navigator.clipboard?.writeText(summary)}>{tr('Copy')}</button>
          </div>
        </>
      )}
      <SpellButton {...p} />
    </div>
  )
}

/** Spellcheck for handwriting on the current page: underlines words and shows the suggestion. */
function SpellButton(p: TabProps) {
  const [result, setResult] = useState<string | null>(null)
  const go = () =>
    p.run('Checking spelling…', async () => {
      const page = p.pages[p.currentPage]
      if (!page) return
      const ocr = page.ocr?.lines.length ? page.ocr : await recognizePage(page)
      const lines = ocr.lines
      const words = [...new Set(lines.flatMap((l) => l.t.split(/\s+/).map(clean)).filter((w) => w.length > 1 && /\p{L}/u.test(w)))]
      if (!words.length) throw new Error('No handwriting found on this page.')
      const fixes = await spellcheck(words.slice(0, 400), (await pageText(page)).slice(0, 4000))
      const map = new Map(fixes.map((f) => [f.from, f.to]))
      const marks: SpellMark[] = []
      for (const l of lines) {
        const total = l.t.length || 1
        let at = 0
        for (const raw of l.t.split(/(\s+)/)) {
          const w = clean(raw)
          const fix = map.get(w)
          if (fix && raw.trim()) {
            const x = l.x + (l.w * at) / total
            marks.push({ id: newId(), x, y: l.y, w: Math.max(12, (l.w * raw.length) / total), h: l.h, word: w, fix })
          }
          at += raw.length
        }
      }
      p.onSpell(page.id, marks)
      setResult(marks.length ? `${marks.length} possible misspelling${marks.length > 1 ? 's' : ''} underlined on this page. Tap one to dismiss it.` : 'No misspellings found on this page.')
    })
  return (
    <>
      <b className="ai-sub">{tr('Handwriting spellcheck')}</b>
      <button className="btn" disabled={!!p.busy} onClick={go}>{tr('Check spelling on this page')}</button>
      {result && <p className="ai-note">{result}</p>}
    </>
  )
}
const clean = (w: string) => w.replace(/^[^\p{L}\p{N}]+|[^\p{L}\p{N}]+$/gu, '')

const VERDICT_LABEL = { correct: 'Correct', partial: 'Nearly', wrong: 'Not yet' } as const

/** The AI tutor: marks handwritten answers on the page in coloured pen and explains each one. */
function TutorTab(p: TabProps) {
  const [mode, setMode] = useState<'hints' | 'answers'>('hints')
  const [context, setContext] = useState('')
  const [reports, setReports] = useState<Record<string, WorkReport>>({})
  const page = p.pages[p.currentPage]
  const report = page ? reports[page.id] : undefined
  const layerId = tutorLayerId(p.nb)
  const marked = !!page && hasMarks(page, layerId)

  const go = () =>
    p.run('Your tutor is reading the page…', async () => {
      if (!page) return
      const existing = tutorLayerId(p.nb)
      const clean = withoutMarks(page, existing)
      if (!clean.strokes.length && !clean.texts?.length && !clean.images?.length && !clean.pdf) throw new Error('Write your answers on this page first.')
      const r = await markWork(await pageImage(clean, 1600), mode, context)
      setReports((m) => ({ ...m, [page.id]: r }))
      if (!r.marks.length) return
      const layer = existing ?? (await p.tutorLayer())
      const now = p.getPage(page.id)
      if (now) p.commit(applyMarks(now, r, layer))
    })
  const clear = () => {
    const now = page && p.getPage(page.id)
    if (now && layerId) p.commit(clearMarks(now, layerId))
  }

  return (
    <div className="ai-tab tutor">
      <p className="muted">{tr('Your tutor marks the handwritten answers on this page in coloured pen and explains each one.')}</p>
      <div className="seg small">
        <button className={mode === 'hints' ? 'on' : ''} onClick={() => setMode('hints')} title={tr('Nudges you towards the answer without giving it away')}>{tr('Hints only')}</button>
        <button className={mode === 'answers' ? 'on' : ''} onClick={() => setMode('answers')} title={tr('Shows the correct answer for anything wrong')}>{tr('Show answers')}</button>
      </div>
      <input className="text-input" placeholder={tr('Subject or answer key (optional)')} value={context} onChange={(e) => setContext(e.target.value)} />
      <div className="ai-actions">
        <button className="btn primary" disabled={!!p.busy || !page} onClick={go}>{marked ? tr('Mark again') : tr('Mark this page')}</button>
        {marked && <button className="btn" onClick={clear}>{tr('Clear marks')}</button>}
      </div>
      {report && (
        <div className="tutor-report">
          {report.score ? (
            <div className="tutor-score">
              <b>{scoreText(report.score)}</b>
              <span>{report.subject || tr('Your work')}</span>
            </div>
          ) : null}
          {report.summary && <p className="tutor-summary">{report.summary}</p>}
          <ul className="tutor-marks">
            {report.marks.map((m, i) => (
              <li key={i} style={{ '--v': VERDICT_COLOR[m.verdict] } as React.CSSProperties}>
                <button onClick={() => page && p.onJump(page.id)} title={tr('Show on the page')}>
                  <span className="tutor-dot">{m.verdict === 'correct' ? '✓' : m.verdict === 'wrong' ? '✗' : '½'}</span>
                  <span className="tutor-txt">
                    <b>{m.label || `#${i + 1}`}</b> <em>{VERDICT_LABEL[m.verdict]}</em>
                    {m.comment && <span>{m.comment}</span>}
                    {m.detail && <small>{m.detail}</small>}
                  </span>
                </button>
              </li>
            ))}
          </ul>
          {!!report.marks.length && <p className="muted ai-sub">{tr('Marks are on the “Tutor marks” layer, so you can hide them or undo.')}</p>}
        </div>
      )}
    </div>
  )
}

function QuizTab(p: TabProps & { setNote: (s: string | null) => void }) {
  const [scope, setScope] = useState<Scope>('notebook')
  const [count, setCount] = useState(10)
  const go = () =>
    p.run('Writing questions…', async () => {
      const text = await joinedText(p.pages, scope === 'page' ? [p.currentPage] : allIndexes(p.pages))
      if (text.trim().length < 20) throw new Error('There is not enough readable text here to make a quiz.')
      const cards = await makeQuiz(text, count)
      const now = Date.now()
      p.saveCards([...(p.nb.cards ?? []), ...cards.map((c) => ({ id: newId(), front: c.front, back: c.back, box: 0, due: now }))])
      p.setNote(`Added ${cards.length} flashcards to this notebook.`)
    })
  return (
    <div className="ai-tab">
      <p className="muted">{tr('Turn your notes into flashcards to study with spaced repetition.')}</p>
      <ScopePicker value={scope} onChange={setScope} />
      <label className="row">
        {tr('Questions')}
        <input className="text-input ai-num" type="number" min={1} max={30} value={count} onChange={(e) => setCount(Math.max(1, Math.min(30, Number(e.target.value) || 1)))} />
      </label>
      <button className="btn primary" disabled={!!p.busy} onClick={go}>{tr('Make flashcards')}</button>
      {!!p.nb.cards?.length && (
        <button className="btn" onClick={p.onStudy}>Study {p.nb.cards.length} cards</button>
      )}
    </div>
  )
}

function MapTab(p: TabProps & { setNote: (s: string | null) => void }) {
  const [scope, setScope] = useState<Scope>('page')
  const [topic, setTopic] = useState('')
  const go = () =>
    p.run('Drawing a mind map…', async () => {
      const text = topic.trim() ? '' : await joinedText(p.pages, scope === 'page' ? [p.currentPage] : allIndexes(p.pages))
      if (!topic.trim() && !text.trim()) throw new Error('Type a topic, or add some notes first.')
      const map = await makeMindMap({ text, prompt: topic.trim() })
      await p.insertPages(p.currentPage + 1, [mindMapPage(map, p.nb.id)])
      p.setNote('Added the mind map on a new page. Every label is an editable text box.')
    })
  return (
    <div className="ai-tab">
      <p className="muted">{tr('Make a mind map from your notes, or from any topic.')}</p>
      <ScopePicker value={scope} onChange={setScope} />
      <input className="text-input" placeholder={tr('Or type a topic (optional)')} value={topic} onChange={(e) => setTopic(e.target.value)} />
      <button className="btn primary" disabled={!!p.busy} onClick={go}>{tr('Draw mind map')}</button>
    </div>
  )
}

// ---------- mind map layout ----------
const BRANCH_COLORS = ['#1f6f62', '#c0392b', '#2d6cdf', '#8e44ad', '#d35400', '#16a085', '#7f8c8d', '#b7950b']

function line(x0: number, y0: number, x1: number, y1: number, color: string, size = 2.5): Stroke {
  return { id: newId(), tool: 'pen', color, size, pressure: false, shape: true, points: [[x0, y0, 0.5], [x1, y1, 0.5]] }
}

/** Lays a mind map out radially on a landscape page: centre topic, branches around it, details beyond. */
export function mindMapPage(map: MapNode, notebookId: string): Page {
  const W = PAGE_H
  const H = PAGE_W
  const cx = W / 2
  const cy = H / 2
  const strokes: Stroke[] = []
  const texts: TextBox[] = []
  const label = (x: number, y: number, text: string, size: number, color: string, w: number) =>
    texts.push({ id: newId(), x: Math.max(8, Math.min(W - w - 8, x - w / 2)), y: Math.max(8, Math.min(H - 40, y - size * 0.7)), w, text, color, size, font: 'sans' })
  const kids = map.children ?? []
  const R1 = Math.min(W, H) * 0.3
  kids.forEach((k, i) => {
    const a = (i / Math.max(1, kids.length)) * Math.PI * 2 - Math.PI / 2
    const color = BRANCH_COLORS[i % BRANCH_COLORS.length]
    const x = cx + Math.cos(a) * R1 * 1.35
    const y = cy + Math.sin(a) * R1
    strokes.push(line(cx + Math.cos(a) * 70, cy + Math.sin(a) * 30, x - Math.cos(a) * 50, y - Math.sin(a) * 14, color, 3))
    label(x, y, k.title, 17, color, 150)
    const gk = k.children ?? []
    gk.forEach((g, j) => {
      const spread = Math.min(0.9, 0.35 * gk.length)
      const b = a + (gk.length > 1 ? (j / (gk.length - 1) - 0.5) * spread : 0)
      const gx = x + Math.cos(b) * 150
      const gy = y + Math.sin(b) * 85
      strokes.push(line(x + Math.cos(b) * 55, y + Math.sin(b) * 16, gx - Math.cos(b) * 40, gy - Math.sin(b) * 10, color, 1.8))
      label(gx, gy, g.title, 13, color, 120)
    })
  })
  label(cx, cy, map.title, 24, '#1a1a1a', 180)
  return { id: newId(), notebookId, template: 'blank', paperColor: 'white', strokes, texts, w: W, h: H }
}

export function SpellMarks(props: { marks: SpellMark[]; zoom: number; onDismiss: (id: string) => void }) {
  return (
    <>
      {props.marks.map((m) => (
        <button
          key={m.id}
          className="spell-mark"
          style={{ left: m.x * props.zoom, top: (m.y + m.h * 0.9) * props.zoom, width: m.w * props.zoom }}
          title={`Did you mean “${m.fix}”?`}
          onPointerDown={(e) => e.stopPropagation()}
          onClick={() => props.onDismiss(m.id)}
        >
          <span>{m.fix}</span>
        </button>
      ))}
    </>
  )
}
