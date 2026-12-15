import { useEffect, useRef, useState } from 'react'
import * as store from '../lib/db'
import { go } from '../lib/router'
import { getFile, saveFile } from '../lib/files'
import { newId } from '../lib/id'
import type { Flashcard, Notebook, Recording } from '../lib/types'
import { Modal } from '../components/Modal'

const fmt = (ms: number) => {
  const s = Math.max(0, Math.round(ms / 1000))
  const h = Math.floor(s / 3600)
  const m = Math.floor((s % 3600) / 60)
  const ss = String(s % 60).padStart(2, '0')
  return h ? `${h}:${String(m).padStart(2, '0')}:${ss}` : `${m}:${ss}`
}

// ---------- Time keeper ----------
export function TimeKeeper({ onClose }: { onClose: () => void }) {
  const [mode, setMode] = useState<'stopwatch' | 'timer'>('stopwatch')
  const [running, setRunning] = useState(false)
  const [elapsed, setElapsed] = useState(0)
  const [length, setLength] = useState(25 * 60_000)
  const startRef = useRef(0)
  const baseRef = useRef(0)
  const [, tick] = useState(0)
  useEffect(() => {
    if (!running) return
    const id = window.setInterval(() => {
      const e = baseRef.current + Date.now() - startRef.current
      setElapsed(e)
      if (mode === 'timer' && e >= length) {
        setRunning(false)
        setElapsed(length)
        try {
          const a = new AudioContext()
          const o = a.createOscillator()
          o.connect(a.destination)
          o.frequency.value = 880
          o.start()
          o.stop(a.currentTime + 0.6)
        } catch {
          /* no sound available */
        }
      }
      tick((x) => x + 1)
    }, 250)
    return () => window.clearInterval(id)
  }, [running, mode, length])
  const toggle = () => {
    if (running) {
      baseRef.current = elapsed
      setRunning(false)
    } else {
      startRef.current = Date.now()
      setRunning(true)
    }
  }
  const reset = () => {
    setRunning(false)
    setElapsed(0)
    baseRef.current = 0
  }
  const shown = mode === 'timer' ? length - elapsed : elapsed
  return (
    <div className="timekeeper" role="timer" aria-label={mode === 'timer' ? 'Timer' : 'Stopwatch'} onPointerDown={(e) => e.stopPropagation()}>
      <div className="seg small">
        <button className={mode === 'stopwatch' ? 'on' : ''} onClick={() => (reset(), setMode('stopwatch'))}>Stopwatch</button>
        <button className={mode === 'timer' ? 'on' : ''} onClick={() => (reset(), setMode('timer'))}>Timer</button>
      </div>
      <div className={`tk-time ${mode === 'timer' && elapsed >= length ? 'done' : ''}`}>{fmt(shown)}</div>
      {mode === 'timer' && !running && elapsed === 0 && (
        <div className="row">
          {[5, 10, 25, 45].map((m) => (
            <button key={m} className={`chip ${length === m * 60_000 ? 'on' : ''}`} onClick={() => setLength(m * 60_000)}>
              {m}m
            </button>
          ))}
        </div>
      )}
      <div className="row">
        <button className="btn primary" onClick={toggle}>{running ? 'Pause' : elapsed ? 'Resume' : 'Start'}</button>
        <button className="btn" onClick={reset}>Reset</button>
        <button className="btn" aria-label="Close time keeper" onClick={onClose}>×</button>
      </div>
    </div>
  )
}

// ---------- Audio recording ----------
export class Recorder {
  private rec: MediaRecorder | null = null
  private chunks: Blob[] = []
  startedAt = 0
  async start() {
    const stream = await navigator.mediaDevices.getUserMedia({ audio: true })
    this.rec = new MediaRecorder(stream)
    this.chunks = []
    this.rec.ondataavailable = (e) => e.data.size && this.chunks.push(e.data)
    this.rec.start(1000)
    this.startedAt = Date.now()
  }
  /** Stops and stores the audio; returns the recording entry. */
  stop(): Promise<Recording | null> {
    const rec = this.rec
    if (!rec) return Promise.resolve(null)
    return new Promise((resolve) => {
      rec.onstop = async () => {
        rec.stream.getTracks().forEach((t) => t.stop())
        const blob = new Blob(this.chunks, { type: rec.mimeType || 'audio/webm' })
        const duration = Date.now() - this.startedAt
        const f = await saveFile(blob, 'recording')
        const d = new Date(this.startedAt)
        resolve({
          id: newId(),
          fileId: f.id,
          startedAt: this.startedAt,
          duration,
          name: d.toLocaleString(undefined, { month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' }),
        })
      }
      rec.stop()
      this.rec = null
    })
  }
}

export interface Playback {
  rec: Recording
  /** Wall-clock time the audio has reached; ink written later is hidden (replay). */
  at: number
}

export function AudioPanel(props: {
  recordings: Recording[]
  recording: boolean
  recStart: number
  onRecord: () => void
  onStop: () => void
  onDelete: (r: Recording) => void
  onPlayback: (p: Playback | null) => void
  seek: { id: string; at: number } | null
  /** Writes a transcript and meeting notes (AI). */
  onTranscribe?: (r: Recording) => void
  onClose: () => void
}) {
  const audio = useRef<HTMLAudioElement>(null)
  const [current, setCurrent] = useState<Recording | null>(null)
  const [url, setUrl] = useState<string | null>(null)
  const [replay, setReplay] = useState(true)
  const [, tick] = useState(0)
  useEffect(() => {
    if (!props.recording) return
    const id = window.setInterval(() => tick((x) => x + 1), 500)
    return () => window.clearInterval(id)
  }, [props.recording])
  const open = async (r: Recording, at = 0) => {
    if (current?.id !== r.id) {
      const f = await getFile(r.fileId)
      if (!f) return
      if (url) URL.revokeObjectURL(url)
      setUrl(URL.createObjectURL(f.data))
      setCurrent(r)
    }
    requestAnimationFrame(() => {
      const a = audio.current
      if (!a) return
      a.currentTime = at / 1000
      void a.play()
    })
  }
  // Tapping ink asks to jump to the moment it was written.
  useEffect(() => {
    const s = props.seek
    if (!s) return
    const r = props.recordings.find((x) => x.id === s.id)
    if (r) void open(r, s.at)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [props.seek])
  useEffect(() => () => props.onPlayback(null), []) // eslint-disable-line react-hooks/exhaustive-deps
  const report = () => {
    const a = audio.current
    if (!current || !a) return
    props.onPlayback(replay && !a.paused ? { rec: current, at: current.startedAt + a.currentTime * 1000 } : null)
  }
  return (
    <div className="audio-panel" onPointerDown={(e) => e.stopPropagation()}>
      <div className="ep-head">
        <b>Recordings</b>
        <span className="spacer" />
        <button className="icon-btn" aria-label="Close recordings" onClick={props.onClose}>×</button>
      </div>
      {props.recording ? (
        <button className="btn danger rec-btn" onClick={props.onStop}>
          ■ Stop · {fmt(Date.now() - props.recStart)}
        </button>
      ) : (
        <button className="btn primary rec-btn" onClick={props.onRecord}>● Record</button>
      )}
      <p className="muted">While you play a recording, tap any ink to hear what was said when you wrote it.</p>
      <label className="row muted">
        <input type="checkbox" checked={replay} onChange={(e) => setReplay(e.target.checked)} /> Replay ink with the audio
      </label>
      <div className="rec-list">
        {props.recordings.length === 0 && <span className="muted">No recordings yet.</span>}
        {props.recordings.map((r) => (
          <div key={r.id} className={`rec-item ${current?.id === r.id ? 'on' : ''}`}>
            <button className="rec-play" onClick={() => void open(r)} aria-label={`Play ${r.name}`}>▶</button>
            <span>{r.name}</span>
            <span className="muted">{fmt(r.duration)}</span>
            {props.onTranscribe && (
              <button className="chip rec-ai" title="Transcript and meeting notes (AI)" onClick={() => props.onTranscribe!(r)}>
                Notes
              </button>
            )}
            <button className="ep-del" aria-label={`Delete ${r.name}`} onClick={() => props.onDelete(r)}>×</button>
          </div>
        ))}
      </div>
      {url && <audio ref={audio} src={url} controls onTimeUpdate={report} onPause={report} onPlay={report} onEnded={() => props.onPlayback(null)} />}
    </div>
  )
}

// ---------- Flashcards ----------
const DAY = 86_400_000
const BOX_DAYS = [0, 1, 3, 7, 16]

export function CardEditor(props: { initial?: Partial<Flashcard>; onSave: (c: Flashcard) => void; onClose: () => void }) {
  const [front, setFront] = useState(props.initial?.front ?? '')
  const [back, setBack] = useState(props.initial?.back ?? '')
  const img = props.initial?.frontImg
  const ok = (front.trim() || img) && back.trim()
  return (
    <Modal
      title="New flashcard"
      onClose={props.onClose}
      footer={
        <>
          <button className="btn" onClick={props.onClose}>Cancel</button>
          <button
            className="btn primary"
            disabled={!ok}
            onClick={() => props.onSave({ id: newId(), front: front.trim(), back: back.trim(), frontImg: img, box: 0, due: Date.now() })}
          >
            Add card
          </button>
        </>
      }
    >
      {img && <img className="card-img" src={img} alt="Front of the card" />}
      <label className="field">
        <span>Front{img ? ' (optional text)' : ''}</span>
        <textarea className="text-input" rows={2} autoFocus value={front} onChange={(e) => setFront(e.target.value)} />
      </label>
      <label className="field">
        <span>Back</span>
        <textarea className="text-input" rows={3} value={back} onChange={(e) => setBack(e.target.value)} />
      </label>
    </Modal>
  )
}

/** Review with a simple Leitner system: right answers come back later, wrong ones tomorrow. */
export function StudyDialog(props: { cards: Flashcard[]; onUpdate: (cards: Flashcard[]) => void; onDelete: (id: string) => void; onClose: () => void }) {
  const now = Date.now()
  const [queue, setQueue] = useState(() => {
    const due = props.cards.filter((c) => c.due <= now)
    return (due.length ? due : props.cards).map((c) => c.id)
  })
  const [flipped, setFlipped] = useState(false)
  const [done, setDone] = useState(0)
  const card = props.cards.find((c) => c.id === queue[0])
  const answer = (right: boolean) => {
    if (!card) return
    const box = right ? Math.min(4, card.box + 1) : 0
    props.onUpdate(props.cards.map((c) => (c.id === card.id ? { ...c, box, due: Date.now() + BOX_DAYS[box] * DAY } : c)))
    setQueue((q) => (right ? q.slice(1) : [...q.slice(1), card.id]))
    if (right) setDone((d) => d + 1)
    setFlipped(false)
  }
  return (
    <Modal title="Study flashcards" onClose={props.onClose}>
      {!card ? (
        <div className="study-done">
          <p>All done for now: {done} {done === 1 ? 'card' : 'cards'} reviewed.</p>
          <button className="btn primary" onClick={props.onClose}>Close</button>
        </div>
      ) : (
        <>
          <p className="muted">{queue.length} left · box {card.box + 1} of 5</p>
          <button className={`flashcard ${flipped ? 'flipped' : ''}`} onClick={() => setFlipped((f) => !f)} aria-label={flipped ? 'Show front' : 'Show answer'}>
            {!flipped ? (
              <>
                {card.frontImg && <img src={card.frontImg} alt="" />}
                {card.front && <span>{card.front}</span>}
              </>
            ) : (
              <span>{card.back}</span>
            )}
          </button>
          {!flipped ? (
            <div className="row center">
              <button className="btn primary" onClick={() => setFlipped(true)}>Show answer</button>
            </div>
          ) : (
            <div className="row center">
              <button className="btn" onClick={() => answer(false)}>Again</button>
              <button className="btn primary" onClick={() => answer(true)}>Got it</button>
            </div>
          )}
          <div className="row center">
            <button className="btn link danger-text" onClick={() => (props.onDelete(card.id), setQueue((q) => q.slice(1)))}>Delete this card</button>
          </div>
        </>
      )}
    </Modal>
  )
}

// ---------- Document tabs ----------
const TABS_KEY = 'gutnotes.tabs'
export const readTabs = (): string[] => {
  try {
    return JSON.parse(localStorage.getItem(TABS_KEY) ?? '[]')
  } catch {
    return []
  }
}
export const writeTabs = (ids: string[]) => localStorage.setItem(TABS_KEY, JSON.stringify(ids.slice(-8)))

/** Remembers where a notebook was scrolled to, so tabs reopen in place. */
export const savePosition = (id: string, pageId: string, offset: number) =>
  localStorage.setItem(`gutnotes.pos.${id}`, JSON.stringify({ pageId, offset }))
export const readPosition = (id: string): { pageId: string; offset: number } | null => {
  try {
    return JSON.parse(localStorage.getItem(`gutnotes.pos.${id}`) ?? 'null')
  } catch {
    return null
  }
}

export function TabStrip({ current }: { current: string }) {
  const [tabs, setTabs] = useState<Notebook[]>([])
  useEffect(() => {
    let alive = true
    const ids = readTabs()
    const next = ids.includes(current) ? ids : [...ids, current]
    writeTabs(next)
    void Promise.all(next.map((id) => store.getNotebook(id))).then((nbs) => {
      if (!alive) return
      const ok = nbs.filter((n): n is Notebook => !!n && !n.trashedAt)
      writeTabs(ok.map((n) => n.id))
      setTabs(ok)
    })
    return () => {
      alive = false
    }
  }, [current])
  if (tabs.length < 2) return null
  const close = (id: string) => {
    const rest = tabs.filter((t) => t.id !== id)
    writeTabs(rest.map((t) => t.id))
    setTabs(rest)
    if (id === current) {
      if (rest.length) go.notebook(rest[rest.length - 1].id)
      else go.library()
    }
  }
  return (
    <div className="tab-strip" role="tablist" aria-label="Open notebooks">
      {tabs.map((t) => (
        <div key={t.id} className={`doc-tab ${t.id === current ? 'on' : ''}`} role="tab" aria-selected={t.id === current}>
          <button className="doc-tab-title" onClick={() => t.id !== current && go.notebook(t.id)}>
            <span className="dot" style={{ background: t.cover }} />
            {t.title}
          </button>
          <button className="doc-tab-close" aria-label={`Close ${t.title}`} onClick={() => close(t.id)}>×</button>
        </div>
      ))}
    </div>
  )
}
