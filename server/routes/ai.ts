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
