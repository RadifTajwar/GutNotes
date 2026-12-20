/**
 * Plots equations for graph objects on a page: functions like y = x^2, implicit curves such as
 * x^2/9 - y^2/4 = 1 (any conic), x = f(y), polar r = f(θ), parametric (cos t, sin t) and points.
 * Pure TypeScript with no DOM, so it can be tested in Node and drawn as an SVG picture.
 */

export interface GraphExpr {
  /** What the person typed, e.g. "y = sin(x)" or "x^2/9 - y^2/4 = 1". */
  src: string
  color: string
  hidden?: boolean
}

export interface GraphSpec {
  exprs: GraphExpr[]
  /** The visible window: centre and the width of the x range. y uses the same scale. */
  view: { cx: number; cy: number; span: number }
  /** Grid and label colours for light or dark paper. */
  theme: 'light' | 'dark'
  grid?: boolean
}

export const GRAPH_COLORS = ['#1f6fd1', '#d1452f', '#1f8a55', '#8a3fd1', '#d18a1f', '#1d1d1f']

export const DEFAULT_VIEW = { cx: 0, cy: 0, span: 20 }

// ---------- parsing ----------

type Fn = (v: Vars) => number
export interface Vars {
  x: number
  y: number
  t: number
  [k: string]: number
}

const FUNCS: Record<string, (a: number) => number> = {
  sin: Math.sin, cos: Math.cos, tan: Math.tan,
  sec: (a) => 1 / Math.cos(a), csc: (a) => 1 / Math.sin(a), cot: (a) => 1 / Math.tan(a),
  asin: Math.asin, acos: Math.acos, atan: Math.atan, arcsin: Math.asin, arccos: Math.acos, arctan: Math.atan,
  sinh: Math.sinh, cosh: Math.cosh, tanh: Math.tanh,
  sqrt: Math.sqrt, cbrt: Math.cbrt, abs: Math.abs, exp: Math.exp,
  ln: Math.log, log: Math.log10, lg: Math.log10, log2: Math.log2,
  floor: Math.floor, ceil: Math.ceil, round: Math.round, sign: Math.sign, sgn: Math.sign,
}
const CONSTS: Record<string, number> = { pi: Math.PI, π: Math.PI, e: Math.E, tau: 2 * Math.PI, τ: 2 * Math.PI }
/** Longest names first so "sinh" wins over "sin" and "theta" over "t". */
const WORDS = [...Object.keys(FUNCS), 'pi', 'tau', 'theta'].sort((a, b) => b.length - a.length)

type Tok = { k: 'num'; v: number } | { k: 'id'; v: string } | { k: 'fn'; v: string } | { k: 'op'; v: string }

const SUPERS: Record<string, string> = { '⁰': '0', '¹': '1', '²': '2', '³': '3', '⁴': '4', '⁵': '5', '⁶': '6', '⁷': '7', '⁸': '8', '⁹': '9', '⁻': '-' }

/** Turns typed maths into plain ASCII: x² → x^(2), × → *, − → -, ≤ etc. stay as they are. */
export function normalize(src: string): string {
  let s = src
    .replace(/[−–]/g, '-')
    .replace(/[×·⋅]/g, '*')
    .replace(/÷/g, '/')
    .replace(/θ/g, 'theta')
    .replace(/√/g, 'sqrt')
    .replace(/\*\*/g, '^')
  s = s.replace(/[⁰¹²³⁴⁵⁶⁷⁸⁹⁻]+/g, (m) => `^(${[...m].map((c) => SUPERS[c]).join('')})`)
  return s
}

function tokenize(src: string): Tok[] {
  const s = normalize(src)
  const out: Tok[] = []
  let i = 0
  while (i < s.length) {
    const c = s[i]
    if (/\s/.test(c)) { i++; continue }
    const num = /^(\d+\.?\d*|\.\d+)(e[+-]?\d+)?/i.exec(s.slice(i))
    if (num && /[\d.]/.test(c)) {
      // "2e" is 2·e, not an exponent, unless digits follow.
      out.push({ k: 'num', v: Number(num[0]) })
      i += num[0].length
      continue
    }
    if (/[a-zA-Zπτ]/.test(c)) {
      const rest = s.slice(i).toLowerCase()
      const w = WORDS.find((x) => rest.startsWith(x))
      if (w) {
        out.push(w in FUNCS ? { k: 'fn', v: w } : { k: 'id', v: w })
        i += w.length
      } else {
        out.push({ k: 'id', v: c })
        i++
      }
      continue
    }
    if ('+-*/^(),|'.includes(c)) { out.push({ k: 'op', v: c }); i++; continue }
    throw new Error(`I don't understand "${c}"`)
  }
  return out
}

/** Recursive-descent parser with implicit multiplication (2x, 3sin x, (x+1)(x-1), xy). */
class Parser {
  private i = 0
  readonly ids = new Set<string>()
  private toks: Tok[]
  constructor(toks: Tok[]) {
    this.toks = toks
  }
  private peek() { return this.toks[this.i] }
  private isOp(v: string) { const t = this.peek(); return t?.k === 'op' && t.v === v }
  private eat(v: string) {
    if (!this.isOp(v)) throw new Error(this.peek() ? `Expected "${v}"` : `Missing "${v}"`)
    this.i++
  }
  parse(): Fn {
    const f = this.sum()
    if (this.peek()) throw new Error(`Unexpected "${(this.peek() as { v: unknown }).v}"`)
    return f
  }
  /** Comma-separated list, for (f(t), g(t)) pairs. */
  parseList(): Fn[] {
    const out = [this.sum()]
    while (this.isOp(',')) { this.i++; out.push(this.sum()) }
    if (this.peek()) throw new Error(`Unexpected "${(this.peek() as { v: unknown }).v}"`)
    return out
  }
  private sum(): Fn {
    let a = this.product()
    while (this.isOp('+') || this.isOp('-')) {
      const op = (this.toks[this.i++] as { v: string }).v
      const l = a, r = this.product()
      a = op === '+' ? (v) => l(v) + r(v) : (v) => l(v) - r(v)
    }
    return a
  }
  private startsFactor() {
    const t = this.peek()
    if (!t) return false
    return t.k === 'num' || t.k === 'id' || t.k === 'fn' || (t.k === 'op' && (t.v === '(' || t.v === '|'))
  }
  private product(): Fn {
    let a = this.unary()
    for (;;) {
      if (this.isOp('*') || this.isOp('/')) {
        const op = (this.toks[this.i++] as { v: string }).v
        const l = a, r = this.unary()
        a = op === '*' ? (v) => l(v) * r(v) : (v) => l(v) / r(v)
      } else if (this.startsFactor() && !(this.isOp('|') && this.inAbs > 0)) {
        const l = a, r = this.power()
        a = (v) => l(v) * r(v)
      } else return a
    }
  }
  private unary(): Fn {
    if (this.isOp('-')) { this.i++; const f = this.unary(); return (v) => -f(v) }
    if (this.isOp('+')) { this.i++; return this.unary() }
    return this.power()
  }
  private power(): Fn {
    const base = this.atom()
    if (this.isOp('^')) {
      this.i++
      const ex = this.unary() // right-associative, allows x^-1
      return (v) => pow(base(v), ex(v))
    }
    return base
  }
  private inAbs = 0
  private atom(): Fn {
    const t = this.peek()
    if (!t) throw new Error('The expression ends too soon')
    this.i++
    if (t.k === 'num') { const n = t.v; return () => n }
    if (t.k === 'id') {
      if (t.v in CONSTS) { const n = CONSTS[t.v]; return () => n }
      const name = t.v === 'theta' ? 't' : t.v
      this.ids.add(name)
      return (v) => (name in v ? v[name] : NaN)
    }
    if (t.k === 'fn') {
      const f = FUNCS[t.v]
      // sin x^2 means sin(x^2); sin(x) and sin^2 x both work.
      if (this.isOp('^')) {
        this.i++
        const ex = this.unary()
        const arg = this.power()
        return (v) => pow(f(arg(v)), ex(v))
      }
      const arg = this.isOp('(') ? this.atom() : this.power()
      return (v) => f(arg(v))
    }
    if (t.v === '(') { const f = this.sum(); this.eat(')'); return f }
    if (t.v === '|') {
      this.inAbs++
      const f = this.sum()
      this.inAbs--
      this.eat('|')
      return (v) => Math.abs(f(v))
    }
    throw new Error(`Unexpected "${t.v}"`)
  }
}

function pow(a: number, b: number) {
  // Odd roots of negatives, so x^(1/3) is drawn on both sides.
  if (a < 0 && !Number.isInteger(b)) {
    const inv = 1 / b
    if (Math.abs(inv - Math.round(inv)) < 1e-9 && Math.round(inv) % 2 !== 0) return -Math.pow(-a, b)
  }
  return Math.pow(a, b)
}

function compile(src: string) {
  const p = new Parser(tokenize(src))
  const f = p.parse()
  return { f, ids: p.ids }
}

/** Evaluates a plain expression, e.g. "2pi" or "sqrt(2)/2". Throws when it isn't a number. */
export function evaluate(src: string, vars: Partial<Vars> = {}): number {
  const { f } = compile(src)
  return f({ x: NaN, y: NaN, t: NaN, ...vars } as Vars)
}

// ---------- classifying a line ----------

export type Curve =
  | { kind: 'fx'; f: Fn } // y = f(x)
  | { kind: 'fy'; f: Fn } // x = f(y)
  | { kind: 'polar'; f: Fn; t0: number; t1: number }
  | { kind: 'param'; fx: Fn; fy: Fn; t0: number; t1: number }
  | { kind: 'implicit'; f: Fn }
  | { kind: 'point'; x: number; y: number }
  | { kind: 'const'; name: string; value: number }
  | { kind: 'empty' }

const RESERVED = new Set(['x', 'y', 'r', 't', 'theta'])

/** Splits off a trailing range like "for t in [0, 4pi]" or "0 <= t <= 2pi". */
function splitRange(src: string): { body: string; range?: [number, number] } {
  const m = /^(.*?)(?:,|;|\bfor\b)?\s*(?:t|θ|theta)\s*(?:in|∈)\s*\[([^,\]]+),([^\]]+)\]\s*$/i.exec(src)
  if (m) return { body: m[1].trim().replace(/[,;]$/, ''), range: [evaluate(m[2]), evaluate(m[3])] }
  const m2 = /^(.*?)[,;]\s*([^,;<]+?)\s*(?:<=|≤|<)\s*(?:t|θ|theta)\s*(?:<=|≤|<)\s*([^,;]+)$/i.exec(src)
  if (m2) return { body: m2[1].trim(), range: [evaluate(m2[2]), evaluate(m2[3])] }
  return { body: src }
}

/** Splits "a, b" at the top-level comma (not inside brackets). */
function splitComma(s: string): [string, string] | null {
  let depth = 0
  for (let i = 0; i < s.length; i++) {
    const c = s[i]
    if (c === '(' || c === '[') depth++
    else if (c === ')' || c === ']') depth--
    else if (c === ',' && depth === 0) return [s.slice(0, i), s.slice(i + 1)]
  }
  return null
}

/** Works out what kind of curve one typed line describes. Throws a readable error. */
export function classify(raw: string, consts: Record<string, number> = {}): Curve {
  const src = raw.trim()
  if (!src) return { kind: 'empty' }
  const names = Object.keys(consts)
  // Constants are copied onto the variables once per sampling run, not on every call.
  const bind = (f: Fn): Fn => (names.length ? (v) => {
    if (v[names[0]] !== consts[names[0]]) Object.assign(v, consts)
    return f(v)
  } : f)
  const { body, range } = splitRange(src)

  // Parametric pair or point: (f(t), g(t))
  const pair = /^\((.*)\)$/.exec(body)
  const inner = pair && splitComma(pair[1])
  if (pair && inner && isBalanced(pair[1])) {
    const a = compile(inner[0]), b = compile(inner[1])
    if (a.ids.has('t') || b.ids.has('t')) {
      const [t0, t1] = range ?? [0, 2 * Math.PI]
      return { kind: 'param', fx: bind(a.f), fy: bind(b.f), t0, t1 }
    }
    const v = { x: NaN, y: NaN, t: NaN, ...consts }
    const x = a.f(v), y = b.f(v)
    if (!Number.isFinite(x) || !Number.isFinite(y)) throw new Error('A point needs two numbers, like (2, 3)')
    return { kind: 'point', x, y }
  }

  // x = f(t), y = g(t)
  const xy = /^x\s*=\s*(.+?)\s*[,;]\s*y\s*=\s*(.+)$/i.exec(body)
  if (xy) {
    const a = compile(xy[1]), b = compile(xy[2])
    const [t0, t1] = range ?? [0, 2 * Math.PI]
    return { kind: 'param', fx: bind(a.f), fy: bind(b.f), t0, t1 }
  }

  const parts = body.split('=')
  if (parts.length > 2) throw new Error('Use one "=" per line')
  if (parts.length === 1) {
    const e = compile(body)
    if (e.ids.has('y')) throw new Error('Add "= 0" (or another side) to plot an equation with y')
    return { kind: 'fx', f: bind(e.f) }
  }
  const [l, r] = parts.map((s) => s.trim())
  if (!l || !r) throw new Error('Something is missing on one side of "="')

  // a = 3 defines a constant other lines can use.
  if (/^[a-zA-Z]$/.test(l) && !RESERVED.has(l.toLowerCase())) {
    const e = compile(r)
    if ([...e.ids].some((k) => !(k in consts))) throw new Error(`${l} must be a number, like ${l} = 3`)
    return { kind: 'const', name: l, value: e.f({ x: NaN, y: NaN, t: NaN, ...consts }) }
  }
  const R = compile(r)
  if (/^y$/i.test(l) && !R.ids.has('y')) return { kind: 'fx', f: bind(R.f) }
  if (/^x$/i.test(l) && !R.ids.has('x')) return { kind: 'fy', f: bind(R.f) }
  if (/^r$/i.test(l) && !R.ids.has('x') && !R.ids.has('y')) {
    const [t0, t1] = range ?? [0, 2 * Math.PI]
    return { kind: 'polar', f: bind(R.f), t0, t1 }
  }
  const L = compile(l)
  return { kind: 'implicit', f: bind((v) => L.f(v) - R.f(v)) }
}

function isBalanced(s: string) {
  let d = 0
  for (const c of s) {
    if (c === '(') d++
    else if (c === ')' && --d < 0) return false
  }
  return d === 0
}

/** Reads every line in order, so "a = 3" can be used by the lines after it. */
export function classifyAll(exprs: GraphExpr[]): { curve: Curve | null; error?: string }[] {
  const consts: Record<string, number> = {}
  // Constants first, so they can be listed anywhere.
  for (const e of exprs) {
    try {
      const c = classify(e.src, consts)
      if (c.kind === 'const') consts[c.name] = c.value
    } catch { /* reported below */ }
  }
  return exprs.map((e) => {
    try {
      return { curve: classify(e.src, consts) }
    } catch (err) {
      return { curve: null, error: (err as Error).message }
    }
  })
}

// ---------- sampling ----------

export interface Window { x0: number; x1: number; y0: number; y1: number }

export function windowOf(view: GraphSpec['view'], w: number, h: number): Window {
  const span = Math.max(1e-9, view.span)
  const hy = (span * h) / w / 2
  return { x0: view.cx - span / 2, x1: view.cx + span / 2, y0: view.cy - hy, y1: view.cy + hy }
}

type Pt = [number, number]

/** Polylines in maths coordinates, broken at gaps and asymptotes. */
export function sample(c: Curve, win: Window, res = 600): Pt[][] {
  const H = win.y1 - win.y0
  const W = win.x1 - win.x0
  const v: Vars = { x: 0, y: 0, t: 0 }
  switch (c.kind) {
    case 'fx':
    case 'fy': {
      const [a0, a1, b0, b1] = c.kind === 'fx' ? [win.x0, win.x1, win.y0, win.y1] : [win.y0, win.y1, win.x0, win.x1]
      const span = b1 - b0
      const out: Pt[][] = []
      let cur: Pt[] = []
      let prev = NaN
      for (let i = 0; i <= res; i++) {
        const a = a0 + ((a1 - a0) * i) / res
        if (c.kind === 'fx') v.x = a
        else v.y = a
        const b = c.f(v)
        const ok = Number.isFinite(b) && Math.abs(b) < 1e12
        // A big jump between neighbours that crosses the view is an asymptote, not a line.
        const jump = ok && Number.isFinite(prev) && Math.abs(b - prev) > span * 2 && (Math.max(b, prev) > b1 || Math.min(b, prev) < b0)
        if (!ok || jump) {
          if (cur.length > 1) out.push(cur)
          cur = []
        }
        if (ok) cur.push(c.kind === 'fx' ? [a, clampOut(b, b0, b1)] : [clampOut(b, b0, b1), a])
        prev = ok ? b : NaN
      }
      if (cur.length > 1) out.push(cur)
      return out
    }
    case 'polar':
    case 'param': {
      const n = Math.max(res * 2, 800)
      const out: Pt[][] = []
      let cur: Pt[] = []
      let last: Pt | null = null
      for (let i = 0; i <= n; i++) {
        v.t = c.t0 + ((c.t1 - c.t0) * i) / n
        let p: Pt
        if (c.kind === 'polar') {
          const r = c.f(v)
          p = [r * Math.cos(v.t), r * Math.sin(v.t)]
        } else p = [c.fx(v), c.fy(v)]
        const ok = Number.isFinite(p[0]) && Number.isFinite(p[1]) && Math.abs(p[0]) < 1e12 && Math.abs(p[1]) < 1e12
        const jump = ok && last && Math.hypot(p[0] - last[0], p[1] - last[1]) > Math.max(W, H)
        if (!ok || jump) {
          if (cur.length > 1) out.push(cur)
          cur = []
        }
        if (ok) cur.push(p)
        last = ok ? p : null
      }
      if (cur.length > 1) out.push(cur)
      return out
    }
    case 'implicit':
      return contour(c.f, win, Math.round(res / 3))
    default:
      return []
  }
}

/** Keeps far-off points just outside the view so steep lines still reach the edge. */
function clampOut(b: number, lo: number, hi: number) {
  const pad = (hi - lo) * 0.5
  return Math.max(lo - pad, Math.min(hi + pad, b))
}

/** Marching squares: the zero line of f(x, y) as joined polylines. */
export function contour(f: Fn, win: Window, cols = 200): Pt[][] {
  const W = win.x1 - win.x0
  const H = win.y1 - win.y0
  const rows = Math.max(2, Math.round((cols * H) / W))
  const dx = W / cols
  const dy = H / rows
  // Tiny offsets keep the grid off exact zeros such as x = 0 on symmetric curves.
  const ox = win.x0 + dx * 1e-3
  const oy = win.y0 + dy * 1.3e-3
  const v: Vars = { x: 0, y: 0, t: 0 }
  const val = new Float64Array((cols + 1) * (rows + 1))
  for (let j = 0; j <= rows; j++) {
    for (let i = 0; i <= cols; i++) {
      v.x = ox + i * dx
      v.y = oy + j * dy
      val[j * (cols + 1) + i] = f(v)
    }
  }
  const at = (i: number, j: number) => val[j * (cols + 1) + i]
  // Each crossing is named by the grid edge it sits on, so neighbouring cells join exactly.
  type Cross = { k: number; p: Pt }
  const segs: [Cross, Cross][] = []
  const lerp = (i0: number, j0: number, i1: number, j1: number): Cross => {
    const a = at(i0, j0), b = at(i1, j1)
    const k = a / (a - b)
    // Horizontal edges are even ids, vertical ones odd.
    const id = ((Math.min(j0, j1) * (cols + 1) + Math.min(i0, i1)) << 1) | (i0 === i1 ? 1 : 0)
    return { k: id, p: [ox + (i0 + (i1 - i0) * k) * dx, oy + (j0 + (j1 - j0) * k) * dy] }
  }
  for (let j = 0; j < rows; j++) {
    for (let i = 0; i < cols; i++) {
      const a = at(i, j), b = at(i + 1, j), c = at(i + 1, j + 1), d = at(i, j + 1)
      if (![a, b, c, d].every(Number.isFinite)) continue
      const sa = a > 0, sb = b > 0, sc = c > 0, sd = d > 0
      if (sa === sb && sb === sc && sc === sd) continue
      // Skip sign flips across a pole (like tan or 1/x): the middle is larger than the corners.
      v.x = ox + (i + 0.5) * dx
      v.y = oy + (j + 0.5) * dy
      const mid = f(v)
      if (Math.abs(mid) > 4 * Math.max(Math.abs(a), Math.abs(b), Math.abs(c), Math.abs(d))) continue
      const e: Cross[] = []
      if (sa !== sb) e.push(lerp(i, j, i + 1, j))
      if (sb !== sc) e.push(lerp(i + 1, j, i + 1, j + 1))
      if (sc !== sd) e.push(lerp(i, j + 1, i + 1, j + 1))
      if (sd !== sa) e.push(lerp(i, j, i, j + 1))
      if (e.length === 2) segs.push([e[0], e[1]])
      else if (e.length === 4) {
        // Saddle: pair the edges by the sign at the centre.
        if ((mid > 0) === sa) segs.push([e[0], e[1]], [e[2], e[3]])
        else segs.push([e[0], e[3]], [e[1], e[2]])
      }
    }
  }
  return join(segs)
}

/** Chains segments that share a crossing into longer polylines so the picture stays small. */
function join(segs: [{ k: number; p: Pt }, { k: number; p: Pt }][]): Pt[][] {
  const ends = new Map<number, number[]>()
  segs.forEach(([a, b], i) => {
    for (const k of [a.k, b.k]) {
      const l = ends.get(k)
      if (l) l.push(i)
      else ends.set(k, [i])
    }
  })
  const used = new Uint8Array(segs.length)
  const out: Pt[][] = []
  const extend = (line: Pt[], tail: number) => {
    for (;;) {
      const next = ends.get(tail)?.find((i) => !used[i])
      if (next === undefined) return
      used[next] = 1
      const [a, b] = segs[next]
      const far = a.k === tail ? b : a
      line.push(far.p)
      tail = far.k
    }
  }
  for (let i = 0; i < segs.length; i++) {
    if (used[i]) continue
    used[i] = 1
    const [a, b] = segs[i]
    const line: Pt[] = [a.p, b.p]
    extend(line, b.k)
    line.reverse()
    extend(line, a.k)
    out.push(line)
  }
  return out
}

// ---------- drawing ----------

/** A tidy grid step (1, 2 or 5 × 10ⁿ) giving about `target` lines across. */
export function niceStep(span: number, target = 8) {
  const raw = span / target
  const p = Math.pow(10, Math.floor(Math.log10(raw)))
  const m = raw / p
  return (m < 1.5 ? 1 : m < 3.5 ? 2 : m < 7.5 ? 5 : 10) * p
}

function fmt(n: number, step: number) {
  const d = Math.max(0, -Math.floor(Math.log10(step) + 1e-9))
  const s = n.toFixed(Math.min(6, d))
  return s === '-0' ? '0' : s.replace('-', '−')
}

/** Up to two decimals, without trailing zeros. */
const short = (v: number) => String(+v.toFixed(2)).replace('-', '−')

const esc = (s: string) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;')

export interface GraphPalette { grid: string; minor: string; axis: string; label: string; bg: string }
export const PALETTES: Record<GraphSpec['theme'], GraphPalette> = {
  light: { grid: '#d5dae1', minor: '#eceff3', axis: '#4a5059', label: '#5b616b', bg: '#ffffff' },
  dark: { grid: '#454b54', minor: '#30353c', axis: '#c9ced6', label: '#aeb4bd', bg: '#1f2226' },
}

/** Draws the graph as an SVG string of size w×h (page units). */
export function graphSvg(spec: GraphSpec, w: number, h: number): string {
  const win = windowOf(spec.view, w, h)
  const pal = PALETTES[spec.theme] ?? PALETTES.light
  const sx = (x: number) => ((x - win.x0) / (win.x1 - win.x0)) * w
  const sy = (y: number) => h - ((y - win.y0) / (win.y1 - win.y0)) * h
  const n = (v: number) => (Math.round(v * 10) / 10).toString()
  const parts: string[] = []
  const step = niceStep(win.x1 - win.x0, Math.max(4, Math.round(w / 70)))
  const font = Math.max(9, Math.min(13, w / 40))

  if (spec.grid !== false) {
    const minor = step / 5
    const lines = (s: number, color: string, width: number) => {
      let d = ''
      for (let x = Math.ceil(win.x0 / s) * s; x <= win.x1; x += s) d += `M${n(sx(x))} 0V${n(h)}`
      for (let y = Math.ceil(win.y0 / s) * s; y <= win.y1; y += s) d += `M0 ${n(sy(y))}H${n(w)}`
      parts.push(`<path d="${d}" stroke="${color}" stroke-width="${width}" fill="none"/>`)
    }
    if ((w / (win.x1 - win.x0)) * minor > 6) lines(minor, pal.minor, 0.6)
    lines(step, pal.grid, 0.8)
  }

  // Axes, kept on screen at the edge when the origin is off view.
  const ax = Math.min(w - 1, Math.max(1, sx(0)))
  const ay = Math.min(h - 1, Math.max(1, sy(0)))
  parts.push(`<path d="M0 ${n(ay)}H${n(w)}M${n(ax)} 0V${n(h)}" stroke="${pal.axis}" stroke-width="1.3" fill="none"/>`)
  // Tick labels.
  const labels: string[] = []
  const lx = ay + font + 3 > h ? ay - 4 : ay + font + 2
  for (let x = Math.ceil(win.x0 / step) * step; x <= win.x1; x += step) {
    if (Math.abs(x) < step / 2) continue
    const px = sx(x)
    if (px < 8 || px > w - 8) continue
    labels.push(`<text x="${n(px)}" y="${n(lx)}" text-anchor="middle">${fmt(x, step)}</text>`)
  }
  const right = ax + 4 + font * 3 > w
  for (let y = Math.ceil(win.y0 / step) * step; y <= win.y1; y += step) {
    if (Math.abs(y) < step / 2) continue
    const py = sy(y)
    if (py < font || py > h - 4) continue
    labels.push(`<text x="${n(right ? ax - 4 : ax + 4)}" y="${n(py + font * 0.35)}" text-anchor="${right ? 'end' : 'start'}">${fmt(y, step)}</text>`)
  }
  if (sx(0) > 0 && sx(0) < w && sy(0) > 0 && sy(0) < h) labels.push(`<text x="${n(ax - 4)}" y="${n(ay + font + 2)}" text-anchor="end">0</text>`)
  parts.push(`<g fill="${pal.label}" font-size="${n(font)}" font-family="system-ui, -apple-system, Segoe UI, Roboto, sans-serif">${labels.join('')}</g>`)

  // Curves.
  const res = Math.max(300, Math.min(1200, Math.round(w * 1.5)))
  const curves = classifyAll(spec.exprs)
  curves.forEach(({ curve }, i) => {
    const e = spec.exprs[i]
    if (!curve || e.hidden) return
    if (curve.kind === 'point') {
      if (curve.x < win.x0 || curve.x > win.x1 || curve.y < win.y0 || curve.y > win.y1) return
      parts.push(`<circle cx="${n(sx(curve.x))}" cy="${n(sy(curve.y))}" r="4" fill="${esc(e.color)}"/>`)
      parts.push(`<text x="${n(sx(curve.x) + 6)}" y="${n(sy(curve.y) - 6)}" fill="${esc(e.color)}" font-size="${n(font)}" font-family="system-ui, sans-serif">(${short(curve.x)}, ${short(curve.y)})</text>`)
      return
    }
    let d = ''
    for (const line of sample(curve, win, res)) {
      d += `M${n(sx(line[0][0]))} ${n(sy(line[0][1]))}`
      for (let k = 1; k < line.length; k++) d += `L${n(sx(line[k][0]))} ${n(sy(line[k][1]))}`
    }
    if (d) parts.push(`<path d="${d}" stroke="${esc(e.color)}" stroke-width="2.4" fill="none" stroke-linecap="round" stroke-linejoin="round"/>`)
  })

  // Legend: each equation in its colour.
  const shown = spec.exprs.filter((e, i) => e.src.trim() && !e.hidden && curves[i].curve && curves[i].curve!.kind !== 'const')
  if (shown.length) {
    const lh = font + 5
    const boxW = Math.min(w - 12, Math.max(...shown.map((e) => e.src.length)) * font * 0.56 + 24)
    const bg = spec.theme === 'dark' ? 'rgba(30,33,38,0.85)' : 'rgba(255,255,255,0.85)'
    parts.push(`<rect x="6" y="6" width="${n(boxW)}" height="${n(shown.length * lh + 8)}" rx="6" fill="${bg}"/>`)
    shown.forEach((e, k) => {
      const y = 6 + 4 + lh * k + lh / 2
      parts.push(`<path d="M12 ${n(y)}h10" stroke="${esc(e.color)}" stroke-width="3" stroke-linecap="round"/>`)
      parts.push(`<text x="28" y="${n(y + font * 0.35)}" fill="${esc(e.color)}" font-size="${n(font)}" font-family="system-ui, sans-serif">${esc(pretty(e.src))}</text>`)
    })
  }

  return `<svg xmlns="http://www.w3.org/2000/svg" width="${n(w)}" height="${n(h)}" viewBox="0 0 ${n(w)} ${n(h)}"><rect x="0.5" y="0.5" width="${n(w - 1)}" height="${n(h - 1)}" rx="6" fill="${pal.bg}" stroke="${pal.grid}"/><svg x="1" y="1" width="${n(w - 2)}" height="${n(h - 2)}" viewBox="1 1 ${n(w - 2)} ${n(h - 2)}" overflow="hidden">${parts.join('')}</svg></svg>`
}

/** Shows ^2 and ^3 as superscripts in the legend. */
export function pretty(src: string) {
  return src.replace(/\^\(?([0-9])\)?(?![0-9.])/g, (_, d: string) => '⁰¹²³⁴⁵⁶⁷⁸⁹'[Number(d)]).replace(/\*/g, '·')
}

export function svgDataUrl(svg: string) {
  // UTF-8 safe base64 (θ, π and superscripts in labels).
  const bytes = new TextEncoder().encode(svg)
  let bin = ''
  for (let i = 0; i < bytes.length; i += 0x8000) bin += String.fromCharCode(...bytes.subarray(i, i + 0x8000))
  return `data:image/svg+xml;base64,${btoa(bin)}`
}

export function graphImage(spec: GraphSpec, w: number, h: number) {
  return svgDataUrl(graphSvg(spec, w, h))
}

/** Zooms about a point given in fractions of the box (0..1 from left/top). */
export function zoomView(view: GraphSpec['view'], factor: number, fx = 0.5, fy = 0.5, aspect = 1): GraphSpec['view'] {
  const span = Math.min(1e6, Math.max(1e-4, view.span * factor))
  const hx = view.span, hy = view.span * aspect
  // Keep the maths point under the finger fixed.
  const px = view.cx + (fx - 0.5) * hx
  const py = view.cy - (fy - 0.5) * hy
  const k = span / view.span
  return { cx: px - (px - view.cx) * k, cy: py - (py - view.cy) * k, span }
}

/** Ready-made examples for the graph dialog. */
export const GRAPH_EXAMPLES: { label: string; lines: string[] }[] = [
  { label: 'Parabola', lines: ['y = x^2 - 4x + 3'] },
  { label: 'Hyperbola', lines: ['x^2/a^2 - y^2/b^2 = 1', 'a = 3', 'b = 2'] },
  { label: 'Ellipse', lines: ['x^2/25 + y^2/9 = 1'] },
  { label: 'Circle', lines: ['(x - 1)^2 + (y + 2)^2 = 16'] },
  { label: 'Sine and cosine', lines: ['y = sin(x)', 'y = cos(x)'] },
  { label: 'Exp and log', lines: ['y = e^x', 'y = ln(x)', 'y = x'] },
  { label: 'Rose (polar)', lines: ['r = 4cos(3θ)'] },
  { label: 'Spiral (parametric)', lines: ['(t cos t, t sin t) for t in [0, 6pi]'] },
  { label: 'Lissajous', lines: ['(6sin(3t), 6sin(2t))'] },
  { label: 'Heart', lines: ['(x^2 + y^2 - 1)^3 = x^2 y^3'] },
]
