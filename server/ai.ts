import { env } from './env.js'

/**
 * One small interface over the AI provider: Google Gemini (free tier).
 * AI is on whenever GEMINI_API_KEY is set; AI_PROVIDER=mock gives canned
 * replies for tests and local dev.
 */
export type Part = { text: string } | { image: { mime: string; data: string } } | { audio: { mime: string; data: string } }

export interface AiRequest {
  system: string
  parts: Part[]
  /** Ask for a JSON reply (described in the system prompt). */
  json?: boolean
  maxTokens?: number
}

export interface AiInfo {
  enabled: boolean
  provider: string | null
  /** Whether the provider can listen to audio (transcription). */
  audio: boolean
}

export function aiInfo(): AiInfo {
  if (env.AI_PROVIDER === 'mock') return { enabled: true, provider: 'mock', audio: true }
  if (env.GEMINI_API_KEY) return { enabled: true, provider: 'gemini', audio: true }
  return { enabled: false, provider: null, audio: false }
}

export class AiError extends Error {
  constructor(
    message: string,
    public status = 502,
  ) {
    super(message)
  }
}

async function gemini(req: AiRequest) {
  const { GoogleGenAI } = await import('@google/genai')
  const ai = new GoogleGenAI({ apiKey: env.GEMINI_API_KEY })
  const parts = req.parts.map((p) =>
    'text' in p ? { text: p.text } : 'image' in p ? { inlineData: { mimeType: p.image.mime, data: p.image.data } } : { inlineData: { mimeType: p.audio.mime, data: p.audio.data } },
  )
  try {
    const res = await ai.models.generateContent({
      model: env.GEMINI_MODEL,
      contents: [{ role: 'user', parts }],
      config: {
        systemInstruction: req.system,
        maxOutputTokens: req.maxTokens ?? 8000,
        ...(req.json ? { responseMimeType: 'application/json' } : {}),
      },
    })
    const text = res.text
    if (!text) throw new AiError('The AI returned no answer. Try rephrasing.')
    return text
  } catch (e) {
    if (e instanceof AiError) throw e
    const status = (e as { status?: number }).status
    if (status === 429) throw new AiError('The free AI quota is used up for now. Try again in a minute.', 429)
    console.error('Gemini error', e)
    throw new AiError('The AI service did not answer. Try again.')
  }
}

/** Canned replies so tests and local dev work without a key (AI_PROVIDER=mock). */
function mock(req: AiRequest) {
  const text = req.parts.flatMap((p) => ('text' in p ? [p.text] : [])).join('\n')
  const kind = /TASK:(\w+)/.exec(req.system)?.[1] ?? 'ask'
  const first = text.split('\n').find((l) => l.trim() && !l.startsWith('[')) ?? ''
  const replies: Record<string, unknown> = {
    ask: `Mock answer based on your notes [p1].`,
    summary: `## Summary\n\nMock summary of ${text.length} characters.\n\n## Key takeaways\n\n- First point\n- Second point`,
    text: `MOCK: ${first}`,
    spell: { fixes: [] },
    math: { latex: 'E = mc^2', ok: true, note: 'Looks correct.' },
    quiz: { cards: [{ front: 'Mock question?', back: 'Mock answer' }, { front: 'Second question?', back: 'Second answer' }] },
    diagram: { title: 'Mock map', children: [{ title: 'Idea A', children: [{ title: 'Detail' }] }, { title: 'Idea B' }] },
    mark: {
      subject: 'Arithmetic',
      summary: 'Good start. Check your carrying in sums.',
      score: { got: 1.5, total: 3 },
      marks: [
        { box: [100, 100, 160, 400], verdict: 'correct', label: 'Q1', comment: 'Well done', detail: '' },
        { box: [200, 100, 260, 400], verdict: 'wrong', label: 'Q2', comment: 'Check the carry in the tens', detail: 'Add the tens again.' },
        { box: [300, 100, 360, 400], verdict: 'partial', label: 'Q3', comment: 'Units missing', detail: 'Give the unit.' },
      ],
    },
    transcribe: { transcript: 'Mock transcript.', summary: 'Mock meeting notes.' },
  }
  const r = replies[kind] ?? replies.ask
  return typeof r === 'string' ? r : JSON.stringify(r)
}

export async function generate(req: AiRequest) {
  const info = aiInfo()
  if (!info.enabled) throw new AiError('AI features are not set up on this server.', 503)
  if (info.provider === 'gemini') return gemini(req)
  return mock(req)
}

/** Parses a JSON reply, tolerating a code fence around it. */
export function parseJson<T>(text: string): T {
  const m = /```(?:json)?\s*([\s\S]*?)```/.exec(text)
  try {
    return JSON.parse((m ? m[1] : text).trim()) as T
  } catch {
    throw new AiError('The AI reply was not in the expected format. Try again.')
  }
}
