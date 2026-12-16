/**
 * Keeping Apple Pencil ink when iPad Safari loses part of a pointer sequence.
 *
 * Writing fast on an iPad (a word like "Radif" in under a second), Safari
 * sometimes hands a short Pencil stroke to the system (Scribble handwriting,
 * system gestures) and the page then sees a `pointercancel` instead of a
 * `pointerup`, or never sees the stroke's `pointerdown` or `pointerup` at all.
 * Dropping the stroke in those cases made letters vanish. A pen is never the
 * writing hand, so its ink is always kept:
 *
 * - a pen stroke ended by `pointercancel` is kept like a normal stroke;
 * - a pen moving with its tip down while no stroke is in progress lost its
 *   `pointerdown`, so the move starts the stroke;
 * - a new pen `pointerdown` while another pen stroke is still open (its
 *   `pointerup` was lost) finishes the open stroke first instead of
 *   throwing it away.
 *
 * Touch strokes are still dropped on cancel: a cancelled touch is usually the
 * palm or a gesture.
 */

export type InkPoint = [number, number, number]

export interface StrokePointer {
  pointerId: number
  pointerType: string
  buttons: number
}

/** True when a cancelled stroke from this pointer should still be saved. */
export const keepsInkOnCancel = (e: Pick<StrokePointer, 'pointerType'>) => e.pointerType === 'pen'

/** How long after a stroke ends a late move from the same pointer is still treated as part of it. */
export const LATE_MOVE_MS = 60

/** Remembers the last stroke end, so a stray move right after it doesn't start a new stroke. */
export interface LastEnd {
  pointerId: number
  at: number
}

/** A pen moving with its tip on the glass while no stroke is open: Safari lost the pointerdown. */
export const missedPenDown = (e: StrokePointer, strokeOpen: boolean, last?: LastEnd | null, now = performance.now()) =>
  !strokeOpen && e.pointerType === 'pen' && (e.buttons & 1) === 1 && !(last && last.pointerId === e.pointerId && now - last.at < LATE_MOVE_MS)

/** Follows one stroke at a time on a simple drawing surface. */
export class StrokeInput {
  owner: number | null = null
  private ownerType = ''
  pts: InkPoint[] | null = null
  private last: LastEnd | null = null
  private now: () => number
  constructor(now: () => number = () => performance.now()) {
    this.now = now
  }

  /**
   * Call on pointerdown. `ink` is false when the pointer doesn't draw (erasing).
   * Returns whether this pointer now owns the surface, and a stroke left open
   * by a pen whose pointerup never came, which should be saved.
   */
  down(e: StrokePointer, p: InkPoint, ink = true): { started: boolean; finished: InkPoint[] | null } {
    let finished: InkPoint[] | null = null
    if (this.owner !== null && this.owner !== e.pointerId) {
      if (e.pointerType !== 'pen') return { started: false, finished: null }
      // A touch stroke in progress was the palm: drop it. A pen stroke lost its pointerup: keep it.
      if (this.ownerType === 'pen' && this.pts?.length) finished = this.pts
    }
    this.owner = e.pointerId
    this.ownerType = e.pointerType
    this.pts = ink ? [p] : null
    return { started: true, finished }
  }

  /** Call on pointermove. Returns 'moved' when ink was added, 'started' when a lost pointerdown was recovered. */
  move(e: StrokePointer, p: InkPoint, ink = true): 'moved' | 'started' | null {
    if (this.owner === e.pointerId) {
      if (!this.pts) return null
      this.pts.push(p)
      return 'moved'
    }
    if (ink && missedPenDown(e, this.owner !== null, this.last, this.now())) {
      this.down(e, p)
      return 'started'
    }
    return null
  }

  /** Call on pointerup / pointercancel. Returns the points to save, if any. */
  end(e: Pick<StrokePointer, 'pointerId' | 'pointerType'>, cancelled: boolean): InkPoint[] | null {
    if (this.owner !== e.pointerId) return null
    const p = this.pts
    this.last = { pointerId: e.pointerId, at: this.now() }
    this.owner = null
    this.ownerType = ''
    this.pts = null
    if (cancelled && !keepsInkOnCancel(e)) return null
    return p?.length ? p : null
  }
}
