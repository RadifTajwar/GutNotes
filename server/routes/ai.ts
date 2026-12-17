import { Hono } from 'hono'
import { z } from 'zod'
import { rateLimit } from '../auth.js'
import { AiError, aiInfo, generate, parseJson, type Part } from '../ai.js'
import { env } from '../env.js'
import { requireAuth, type AppEnv } from '../http.js'
import { json } from '../validate.js'

const MAX_TEXT = 300_000
const b64 = z.object({ mime: z.string().regex(/^(image|audio)\/[\w.+-]+$/), data: z.string().max(3_800_000) })
const img = b64.refine((x) => x.mime.startsWith('image/'))

const STYLE = 'Write in plain, friendly language. Use the same language as the notes.'

/** AI helpers over the user's notes. The client sends only the text and pictures needed for each request. */
export const ai = new Hono<AppEnv>()
ai.use(requireAuth)

ai.get('/info', (c) => c.json(aiInfo()))

ai.onError((e, c) => {
  if (e instanceof AiError) return c.json({ error: e.message }, e.status as 400)
  throw e
})

// Every AI call counts against a daily per-user allowance (free tiers have limits).
ai.use('/*', async (c, next) => {
  if (c.req.method !== 'POST') return next()
  if (!aiInfo().enabled) return c.json({ error: 'AI features are not set up on this server.' }, 503)
  if (!(await rateLimit(`ai:${c.get('session').userId}`, env.AI_DAILY_LIMIT, 24 * 60 * 60)))
    return c.json({ error: 'You have used today’s AI allowance. It resets tomorrow.' }, 429)
  await next()
})

ai.post(
  '/ask',
  json(
    z.object({
      question: z.string().trim().min(1).max(2000),
      sources: z.array(z.object({ ref: z.string().max(40), text: z.string().max(MAX_TEXT) })).max(500),
      images: z.array(img.and(z.object({ ref: z.string().max(40) }))).max(4).default([]),
    }),
  ),
  async (c) => {
    const { question, sources, images } = c.req.valid('json')
    let budget = MAX_TEXT
    const parts: Part[] = []
    for (const s of sources) {
      if (budget <= 0) break
      const t = s.text.slice(0, budget)
      budget -= t.length
      parts.push({ text: `[${s.ref}]\n${t}` })
    }
    for (const im of images) parts.push({ text: `[${im.ref}] (picture of the page)` }, { image: { mime: im.mime, data: im.data } })
    parts.push({ text: `Question: ${question}` })
    const answer = await generate({
      system: `TASK:ask You answer questions about the user's own notes. The notes come in sections that start with a reference like [p3] (page 3) or [sel] (the user's selection). Answer only from the notes; if they don't contain the answer, say so briefly and offer what general knowledge you can, clearly marked as not from the notes. After each claim from the notes, cite its reference in square brackets, e.g. [p3]. Be concise. ${STYLE}`,
      parts,
      maxTokens: 4000,
    })
    return c.json({ answer })
  },
)

ai.post('/summary', json(z.object({ title: z.string().max(200), text: z.string().min(1).max(MAX_TEXT), kind: z.enum(['notes', 'recording']).default('notes') })), async (c) => {
  const { title, text, kind } = c.req.valid('json')
  const summary = await generate({
    system: `TASK:summary Summarise the user's ${kind === 'recording' ? 'recording transcript' : 'notes'} titled "${title}". Use Markdown with two sections: "## Summary" (a short paragraph) and "## Key takeaways" (3-8 bullet points). ${STYLE}`,
    parts: [{ text }],
    maxTokens: 3000,
  })
  return c.json({ summary })
})

const OPS = {
  shorten: 'Make this text shorter while keeping its meaning.',
  expand: 'Expand this text with more detail and explanation, keeping its meaning and voice.',
  summarize: 'Summarise this text in a few sentences.',
  fix: 'Fix spelling, grammar and punctuation. Change nothing else.',
  formal: 'Rewrite this text in a formal, professional tone.',
  friendly: 'Rewrite this text in a warm, friendly tone.',
  simple: 'Rewrite this text in simple words a 12-year-old would understand.',
  bullets: 'Turn this text into a concise bulleted list.',
} as const
ai.post('/text', json(z.object({ op: z.enum(Object.keys(OPS) as [keyof typeof OPS]), text: z.string().trim().min(1).max(20_000) })), async (c) => {
  const { op, text } = c.req.valid('json')
  const out = await generate({ system: `TASK:text ${OPS[op]} Reply with only the new text, no preamble or quotes. Keep the original language.`, parts: [{ text }], maxTokens: 6000 })
  return c.json({ text: out.trim() })
})

ai.post('/spell', json(z.object({ words: z.array(z.string().max(60)).min(1).max(400), context: z.string().max(4000).optional() })), async (c) => {
  const { words, context } = c.req.valid('json')
  const out = parseJson<{ fixes?: { from: string; to: string }[] }>(
    await generate({
      system:
        'TASK:spell You check words read from handwriting for misspellings. Return JSON {"fixes":[{"from":"<word exactly as given>","to":"<correct spelling>"}]} listing only real misspellings. Ignore names, abbreviations, numbers and words that may be recognition noise. Keep the original language.',
      parts: [{ text: `Words: ${JSON.stringify(words)}${context ? `\nSurrounding text: ${context}` : ''}` }],
      json: true,
      maxTokens: 2000,
    }),
  )
  const valid = new Set(words)
  return c.json({ fixes: (out.fixes ?? []).filter((f) => valid.has(f.from) && f.to && f.to !== f.from).slice(0, 200) })
})

ai.post('/math', json(z.object({ image: img, check: z.boolean().default(false) })), async (c) => {
  const { image, check } = c.req.valid('json')
  const out = parseJson<{ latex?: string; ok?: boolean; note?: string }>(
    await generate({
      system: `TASK:math The picture shows handwritten math. Return JSON {"latex":"<the math as LaTeX, no $ delimiters>","ok":<true if the working is correct>,"note":"<${check ? 'if something is wrong, say which step and why, briefly; otherwise a short confirmation' : 'empty string'}>"}. If there is no math in the picture, return {"latex":"","ok":true,"note":"No math found."}.`,
      parts: [{ image }],
      json: true,
      maxTokens: 2000,
    }),
  )
  return c.json({ latex: String(out.latex ?? ''), ok: out.ok !== false, note: String(out.note ?? '') })
})

ai.post('/quiz', json(z.object({ text: z.string().min(20).max(MAX_TEXT), count: z.number().int().min(1).max(30).default(10) })), async (c) => {
  const { text, count } = c.req.valid('json')
  const out = parseJson<{ cards?: { front: string; back: string }[] }>(
    await generate({
      system: `TASK:quiz Write ${count} practice questions that test understanding of the user's notes. Return JSON {"cards":[{"front":"<question>","back":"<short answer>"}]}. Mix recall and "why/how" questions. Use only facts from the notes. Keep the notes' language.`,
      parts: [{ text }],
      json: true,
      maxTokens: 6000,
    }),
  )
  const cards = (out.cards ?? []).filter((x) => x && typeof x.front === 'string' && typeof x.back === 'string').slice(0, count)
  return c.json({ cards: cards.map((x) => ({ front: x.front.slice(0, 500), back: x.back.slice(0, 1000) })) })
})

const VERDICTS = ['correct', 'partial', 'wrong'] as const
type Verdict = (typeof VERDICTS)[number]
interface RawMark {
  box?: unknown
  verdict?: unknown
  label?: unknown
  comment?: unknown
  detail?: unknown
}
const num = (v: unknown) => (typeof v === 'number' && Number.isFinite(v) ? Math.max(0, Math.min(1000, v)) : null)

/** Turns the model's marks into clean boxes (0-1000 of the page picture, [top, left, bottom, right]). */
export function cleanMarks(raw: unknown) {
  const out: { box: [number, number, number, number]; verdict: Verdict; label: string; comment: string; detail: string }[] = []
  for (const m of (Array.isArray(raw) ? raw : []) as RawMark[]) {
    if (!m || !Array.isArray(m.box) || m.box.length !== 4) continue
    const [a, b, c, d] = m.box.map(num)
    if (a === null || b === null || c === null || d === null) continue
    const top = Math.min(a, c), bottom = Math.max(a, c), left = Math.min(b, d), right = Math.max(b, d)
    if (bottom - top < 3 || right - left < 3) continue
    const verdict = VERDICTS.includes(m.verdict as Verdict) ? (m.verdict as Verdict) : 'partial'
    out.push({
      box: [top, left, bottom, right],
      verdict,
      label: String(m.label ?? '').slice(0, 24),
      comment: String(m.comment ?? '').slice(0, 140),
      detail: String(m.detail ?? '').slice(0, 1200),
    })
    if (out.length >= 30) break
  }
  return out
}

ai.post(
  '/mark',
  json(z.object({ image: img, mode: z.enum(['hints', 'answers']).default('hints'), context: z.string().max(4000).default('') })),
  async (c) => {
    const { image, mode, context } = c.req.valid('json')
    const out = parseJson<{ subject?: unknown; summary?: unknown; score?: { got?: unknown; total?: unknown } | null; marks?: unknown }>(
      await generate({
        system: `TASK:mark You are a kind, sharp tutor marking a student's handwritten work. The picture shows one notebook page: questions or exercises and the student's own answers or working (maths, science, languages, anything).
Find each answer or step that can be judged and mark it. For each one give:
- "box": [top, left, bottom, right] tightly around the student's answer or the step you judge, as integers from 0 to 1000 relative to the picture's height (top, bottom) and width (left, right).
- "verdict": "correct", "partial" (right idea, a slip or missing part) or "wrong".
- "label": a short name such as "Q1", "2b" or "Step 3".
- "comment": at most 10 words, written like a teacher's margin note${mode === 'hints' ? '. For partial or wrong answers give a hint that leads the student to fix it, but do NOT reveal the final answer' : '. For partial or wrong answers say what the right answer is'}.
- "detail": 1-3 sentences explaining ${mode === 'hints' ? 'where the thinking went off, as a hint, without giving away the final answer' : 'the mistake and showing the correct working'}. Empty for correct answers.
When working goes wrong part-way, mark the first wrong step rather than every later line.
Also return "subject" (2-4 words), "summary" (one or two encouraging sentences on what went well and what to practise next) and "score" {"got": <answers fully correct, counting partial as 0.5>, "total": <answers marked>} or null if nothing could be marked.
If the page has no answers to judge (for example only lecture notes), return {"subject":"","summary":"<say there is nothing to mark>","score":null,"marks":[]}.
Return JSON {"subject":"...","summary":"...","score":{...},"marks":[...]}. Write comments in the language of the page. Be accurate: check arithmetic carefully before calling something wrong.`,
        parts: [{ image }, ...(context.trim() ? [{ text: `Extra context from the student (e.g. the subject or an answer key): ${context.trim()}` }] : [])],
        json: true,
        maxTokens: 6000,
      }),
    )
    const marks = cleanMarks(out.marks)
    const got = Number(out.score?.got)
    const total = Number(out.score?.total)
    const score = marks.length && Number.isFinite(got) && Number.isFinite(total) && total > 0 ? { got: Math.max(0, Math.min(total, got)), total } : null
    return c.json({ subject: String(out.subject ?? '').slice(0, 60), summary: String(out.summary ?? '').slice(0, 600), score, marks })
  },
)

interface Node {
  title: string
  children?: Node[]
}
const clean = (n: Node, depth = 0): Node => ({
  title: String(n?.title ?? '').slice(0, 80),
  ...(depth < 3 && Array.isArray(n?.children) && n.children.length ? { children: n.children.slice(0, 8).map((x) => clean(x, depth + 1)) } : {}),
})
ai.post('/diagram', json(z.object({ text: z.string().max(MAX_TEXT).default(''), prompt: z.string().max(2000).default('') }).refine((b) => b.text || b.prompt)), async (c) => {
  const { text, prompt } = c.req.valid('json')
  const out = parseJson<Node>(
    await generate({
      system:
        'TASK:diagram Build a mind map. Return JSON {"title":"<central topic>","children":[{"title":"...","children":[...]}]} with 3-7 main branches, at most 3 levels deep, and short labels (max 6 words). Keep the language of the input.',
      parts: [{ text: [prompt && `Request: ${prompt}`, text && `Notes:\n${text}`].filter(Boolean).join('\n\n') }],
      json: true,
      maxTokens: 3000,
    }),
  )
  return c.json({ map: clean(out) })
})

ai.post('/transcribe', json(z.object({ audio: b64.refine((x) => x.mime.startsWith('audio/')) })), async (c) => {
  if (!aiInfo().audio) return c.json({ error: 'Transcription needs the Gemini AI provider.' }, 400)
  const { audio } = c.req.valid('json')
  const out = parseJson<{ transcript?: string; summary?: string }>(
    await generate({
      system:
        'TASK:transcribe Transcribe this recording word for word in its own language, with a new paragraph when the speaker or topic changes. Then write meeting notes: a short summary, decisions, and action items as Markdown. Return JSON {"transcript":"...","summary":"<the Markdown notes>"}.',
      parts: [{ audio }],
      json: true,
      maxTokens: 16000,
    }),
  )
  return c.json({ transcript: String(out.transcript ?? ''), summary: String(out.summary ?? '') })
})
