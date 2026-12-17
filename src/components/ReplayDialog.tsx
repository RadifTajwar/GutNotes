import { useCallback, useEffect, useRef, useState } from 'react'
import { t as tr } from '../lib/i18n'
import { buildTimeline, renderBase, ReplayPainter, videoFormat, type Timeline } from '../lib/replay'
import { pageW, type Page } from '../lib/types'
import { Modal } from './Modal'

/** Video width in pixels (height follows the page). */
const VIDEO_W = 1080

function drawBadge(ctx: CanvasRenderingContext2D, w: number, h: number) {
  const s = w / VIDEO_W
  const text = 'Made with GutNotes'
  ctx.save()
  ctx.setTransform(1, 0, 0, 1, 0, 0)
  ctx.font = `600 ${Math.round(26 * s)}px ui-rounded, system-ui, -apple-system, "Segoe UI", sans-serif`
  const tw = ctx.measureText(text).width
  const bw = tw + 76 * s
  const bh = 52 * s
  const x = w - bw - 28 * s
  const y = h - bh - 28 * s
  ctx.fillStyle = 'rgba(23, 25, 28, 0.82)'
  ctx.beginPath()
  ctx.roundRect(x, y, bw, bh, bh / 2)
  ctx.fill()
  // The notebook mark: a small teal book with a yellow squiggle.
  ctx.fillStyle = '#1f6f62'
  ctx.beginPath()
  ctx.roundRect(x + 16 * s, y + 12 * s, 22 * s, 28 * s, 4 * s)
  ctx.fill()
  ctx.strokeStyle = '#f6d77a'
  ctx.lineWidth = 2.4 * s
  ctx.lineCap = 'round'
  ctx.beginPath()
  ctx.moveTo(x + 20 * s, y + 30 * s)
  ctx.bezierCurveTo(x + 25 * s, y + 20 * s, x + 28 * s, y + 34 * s, x + 34 * s, y + 24 * s)
  ctx.stroke()
  ctx.fillStyle = '#fff'
  ctx.textBaseline = 'middle'
  ctx.fillText(text, x + 50 * s, y + bh / 2 + 1)
  ctx.restore()
}

const fmtTime = (ms: number) => {
  const s = Math.max(0, Math.round(ms / 1000))
  return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`
}

/** Plays back how a page was written, and saves it as a short video to share. */
export function ReplayDialog(props: { page: Page; title: string; onClose: () => void }) {
  const { page } = props
  const canvas = useRef<HTMLCanvasElement>(null)
  const painter = useRef<ReplayPainter | null>(null)
  const [tl, setTl] = useState<Timeline | null>(null)
  const [at, setAt] = useState(0)
  const [playing, setPlaying] = useState(false)
  const [speed, setSpeed] = useState(1)
  const [badge, setBadge] = useState(true)
  const [recording, setRecording] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const atRef = useRef(0)
  const format = videoFormat()

  useEffect(() => {
    let live = true
    const scale = VIDEO_W / pageW(page)
    const timeline = buildTimeline(page)
    void renderBase(page, scale).then((base) => {
      if (!live || !canvas.current) return
      canvas.current.width = base.width - (base.width % 2)
      canvas.current.height = base.height - (base.height % 2)
      painter.current = new ReplayPainter(page, timeline, base, scale)
      setTl(timeline)
      setPlaying(timeline.strokes.length > 0)
    })
    return () => {
      live = false
    }
  }, [page])

  const paint = useCallback(
    (t: number) => {
      const c = canvas.current
      if (!c || !painter.current) return
      const ctx = c.getContext('2d')!
      painter.current.paint(ctx, t)
      if (badge) drawBadge(ctx, c.width, c.height)
    },
    [badge],
  )

  useEffect(() => {
    if (!tl) return
    if (!playing) {
      paint(atRef.current)
      return
    }
    let raf = 0
    let last = performance.now()
    if (atRef.current >= tl.duration) atRef.current = 0
    const step = (now: number) => {
      atRef.current = Math.min(tl.duration, atRef.current + (now - last) * speed)
      last = now
      paint(atRef.current)
      setAt(atRef.current)
      if (atRef.current >= tl.duration) setPlaying(false)
      else raf = requestAnimationFrame(step)
    }
    raf = requestAnimationFrame(step)
    return () => cancelAnimationFrame(raf)
  }, [tl, playing, speed, paint])

  const seek = (t: number) => {
    atRef.current = t
    setAt(t)
    paint(t)
  }

  /** Records the replay in real time from the start, then downloads it. */
  const saveVideo = async () => {
    const c = canvas.current
    if (!c || !tl || !format) return
    setError(null)
    setPlaying(false)
    setRecording(true)
    try {
      const stream = c.captureStream(30)
      const rec = new MediaRecorder(stream, { mimeType: format.mime, videoBitsPerSecond: 6_000_000 })
      const chunks: Blob[] = []
      rec.ondataavailable = (e) => e.data.size && chunks.push(e.data)
      const stopped = new Promise<void>((r) => (rec.onstop = () => r()))
      seek(0)
      rec.start(250)
      // Twice normal speed keeps shared clips short.
      const rate = 2
      await new Promise<void>((resolve) => {
        let last = performance.now()
        const step = (now: number) => {
          atRef.current = Math.min(tl.duration, atRef.current + (now - last) * rate)
          last = now
          paint(atRef.current)
          setAt(atRef.current)
          if (atRef.current >= tl.duration) resolve()
          else requestAnimationFrame(step)
        }
        requestAnimationFrame(step)
      })
      rec.stop()
      await stopped
      stream.getTracks().forEach((t) => t.stop())
      const blob = new Blob(chunks, { type: format.mime.split(';')[0] })
      const a = document.createElement('a')
      a.href = URL.createObjectURL(blob)
      a.download = `${(props.title || 'GutNotes page').replace(/[\\/:*?"<>|]+/g, '-')} replay.${format.ext}`
      a.click()
      setTimeout(() => URL.revokeObjectURL(a.href), 10_000)
    } catch (e) {
      setError(e instanceof Error ? e.message : 'The video could not be saved.')
    } finally {
      setRecording(false)
    }
  }

  const empty = tl && !tl.strokes.length
  return (
    <Modal
      title="Replay page"
      onClose={() => !recording && props.onClose()}
      footer={
        <>
          <label className="row replay-badge">
            <input type="checkbox" checked={badge} disabled={recording} onChange={(e) => setBadge(e.target.checked)} /> {tr('GutNotes badge')}
          </label>
          <button className="btn" disabled={recording} onClick={props.onClose}>{tr('Close')}</button>
          <button className="btn primary" disabled={!tl || !!empty || recording || !format} title={format ? undefined : tr('This browser cannot record video')} onClick={() => void saveVideo()}>
            {recording ? `${tr('Recording…')} ${tl ? Math.round((at / tl.duration) * 100) : 0}%` : tr('Save video')}
          </button>
        </>
      }
    >
      <div className="replay">
        <div className="replay-stage">
          <canvas ref={canvas} className="replay-canvas" aria-label={tr('Replay of the page being written')} />
          {empty && <p className="replay-empty">{tr('There is no handwriting on this page to replay yet.')}</p>}
        </div>
        <div className="replay-bar">
          <button className="btn small replay-play" disabled={!tl || !!empty || recording} onClick={() => setPlaying((v) => !v)} aria-label={playing ? tr('Pause') : tr('Play')}>
            {playing ? '❚❚' : '▶'}
          </button>
          <input
            type="range"
            className="replay-seek"
            min={0}
            max={tl?.duration ?? 1}
            step={10}
            value={at}
            disabled={!tl || recording}
            onChange={(e) => (setPlaying(false), seek(Number(e.target.value)))}
            aria-label={tr('Position')}
          />
          <span className="replay-time">{fmtTime(at)} / {fmtTime(tl?.duration ?? 0)}</span>
          <div className="seg small">
            {[1, 2, 4].map((s) => (
              <button key={s} className={speed === s ? 'on' : ''} disabled={recording} onClick={() => setSpeed(s)}>{s}×</button>
            ))}
          </div>
        </div>
        {error && <p className="error">{error}</p>}
        <p className="muted replay-hint">{tr('Save a time-lapse of your handwriting to share on social media or send to your class.')}</p>
      </div>
    </Modal>
  )
}
