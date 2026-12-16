/**
 * Palm rejection for pen + touch screens (iPad with Apple Pencil).
 *
 * While a pen is touching the screen, hovering over it, or was used in the
 * last moment, touches are treated as the writing hand resting on the glass
 * and ignored. Once a pen has been seen, very large contacts are ignored too.
 * An ignored touch stays ignored until it lifts.
 */

/** How long after the pen was last down or hovering that touches are still ignored. */
export const PALM_MS = 1000
/** Contacts wider than this (CSS px) are a palm, not a fingertip, once a pen is in use. */
export const PALM_SIZE = 60

interface PointerLike {
  pointerId: number
  pointerType: string
  width?: number
  height?: number
}

export class PalmGuard {
  private pens = new Set<number>()
  private lastPen = -Infinity
  private ignored = new Set<number>()
  penSeen = false

  private now: () => number
  constructor(now: () => number = () => performance.now()) {
    this.now = now
  }

  /** A pen is down, hovering, or was a moment ago. */
  penActive() {
    return this.pens.size > 0 || this.now() - this.lastPen < PALM_MS
  }

  /** Call on pointerdown. Returns true when the pointer should be ignored. */
  down(e: PointerLike) {
    if (e.pointerType === 'pen') {
      this.pens.add(e.pointerId)
      this.lastPen = this.now()
      this.penSeen = true
      return false
    }
    if (e.pointerType !== 'touch') return false
    const big = this.penSeen && Math.max(e.width ?? 0, e.height ?? 0) > PALM_SIZE
    if (this.penActive() || big) {
      this.ignored.add(e.pointerId)
      return true
    }
    return false
  }

  /** Call on pointermove (including pen hover). Returns true when the pointer is ignored. */
  move(e: PointerLike) {
    if (e.pointerType === 'pen') {
      this.lastPen = this.now()
      this.penSeen = true
    }
    return this.ignored.has(e.pointerId)
  }

  /** Call on pointerup / pointercancel. Returns true when the pointer was ignored. */
  up(e: PointerLike) {
    if (e.pointerType === 'pen') {
      this.pens.delete(e.pointerId)
      this.lastPen = this.now()
    }
    return this.ignored.delete(e.pointerId)
  }

  /** Marks touches already in progress as palms (the pen just came down). */
  ignore(pointerId: number) {
    this.ignored.add(pointerId)
  }

  isIgnored(pointerId: number) {
    return this.ignored.has(pointerId)
  }
}

const EDITABLE = 'input, textarea, select, [contenteditable=""], [contenteditable="true"]'

/** True when a touch event comes from an Apple Pencil (Safari reports touchType). */
export const isStylusTouch = (e: TouchEvent) => [...e.changedTouches].some((t) => (t as Touch & { touchType?: string }).touchType === 'stylus')

/**
 * Stops iOS/iPadOS from treating a long press on a drawing surface as text
 * selection, the magnifier loupe, the copy/share callout or a context menu,
 * which also happens when a resting hand or the pencil stays still for a
 * moment. Form fields inside keep working, and `allowNative` can leave
 * touches alone (e.g. while typing, so tapping places a text box with the
 * keyboard). Returns a cleanup function.
 */
export function suppressPressAndHold(el: HTMLElement, allowNative: (e: TouchEvent) => boolean = () => false) {
  const editable = (t: EventTarget | null) => t instanceof Element && !!t.closest(EDITABLE)
  const block = (e: Event) => {
    if (!editable(e.target)) e.preventDefault()
  }
  // Only touches that land on the drawing surface itself (canvases, pages, the
  // empty scroller) have their default cancelled, so buttons and links inside
  // still get their clicks.
  const surface = (e: TouchEvent) => {
    const t = e.target
    if (!(t instanceof Element) || editable(t)) return
    // A moving Pencil is always writing: keep iPadOS (Scribble, scrolling) from taking the stroke,
    // whatever is under it.
    if (e.type === 'touchmove' && isStylusTouch(e)) {
      if (e.cancelable) e.preventDefault()
      return
    }
    if (allowNative(e)) return
    if (t === el || t.tagName === 'CANVAS' || t.classList.contains('page') || t.classList.contains('stack')) {
      if (e.cancelable) e.preventDefault()
    }
  }
  el.addEventListener('contextmenu', block)
  el.addEventListener('selectstart', block)
  el.addEventListener('dragstart', block)
  el.addEventListener('touchstart', surface, { passive: false })
  el.addEventListener('touchmove', surface, { passive: false })
  // Safari's own pinch-to-zoom of the whole web page.
  el.addEventListener('gesturestart', block)
  return () => {
    el.removeEventListener('contextmenu', block)
    el.removeEventListener('selectstart', block)
    el.removeEventListener('dragstart', block)
    el.removeEventListener('touchstart', surface)
    el.removeEventListener('touchmove', surface)
    el.removeEventListener('gesturestart', block)
  }
}
