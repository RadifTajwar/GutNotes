import { test } from 'node:test'
import assert from 'node:assert/strict'
import {
  classify, classifyAll, contour, evaluate, graphSvg, niceStep, normalize, sample, windowOf, zoomView,
  DEFAULT_VIEW, GRAPH_COLORS, GRAPH_EXAMPLES, type Curve, type GraphSpec,
} from '../src/lib/graph.js'
import { latexToImage } from '../src/lib/math.js'

const near = (a: number, b: number, eps = 1e-9) => assert.ok(Math.abs(a - b) < eps, `${a} ≈ ${b}`)
const win = windowOf(DEFAULT_VIEW, 480, 360)

test('expressions: precedence, implicit multiplication, functions and constants', () => {
  near(evaluate('2 + 3 * 4'), 14)
  near(evaluate('2^3^2'), 512) // right-associative
  near(evaluate('-x^2', { x: 3 }), -9)
  near(evaluate('2x', { x: 4 }), 8)
  near(evaluate('3sin(x)', { x: Math.PI / 2 }), 3)
  near(evaluate('sin x^2', { x: 2 }), Math.sin(4))
  near(evaluate('sin^2 x + cos^2 x', { x: 0.7 }), 1)
  near(evaluate('(x + 1)(x - 1)', { x: 5 }), 24)
  near(evaluate('x y', { x: 2, y: 5 }), 10)
  near(evaluate('2pi'), 2 * Math.PI)
  near(evaluate('e^2'), Math.E ** 2)
  near(evaluate('|x - 5|', { x: 2 }), 3)
  near(evaluate('sqrt(16) + ln(e) + log(100)'), 7)
  near(evaluate('x^(1/3)', { x: -27 }), -3) // odd roots of negatives
  near(evaluate('x²', { x: 7 }), 49)
  near(evaluate('2 × 3 − 1'), 5)
  assert.equal(normalize('θ²'), 'theta^(2)')
})

test('lines are recognised as the right kind of curve', () => {
  const kind = (s: string) => classify(s).kind
  assert.equal(kind('y = x^2 - 4x + 3'), 'fx')
  assert.equal(kind('sin(x)'), 'fx')
  assert.equal(kind('x = y^2'), 'fy')
  assert.equal(kind('x^2/9 - y^2/4 = 1'), 'implicit')
  assert.equal(kind('y^2 = 4x'), 'implicit')
  assert.equal(kind('r = 4cos(3θ)'), 'polar')
  assert.equal(kind('(cos t, sin t)'), 'param')
  assert.equal(kind('x = 3cos(t), y = 2sin(t)'), 'param')
  assert.equal(kind('(2, -3)'), 'point')
  assert.equal(kind('a = 3'), 'const')
  assert.equal(kind('   '), 'empty')
  const spiral = classify('(t cos t, t sin t) for t in [0, 6pi]') as Extract<Curve, { kind: 'param' }>
  near(spiral.t1, 6 * Math.PI)
  const half = classify('(cos t, sin t), 0 <= t <= pi') as Extract<Curve, { kind: 'param' }>
  near(half.t1, Math.PI)
})

test('mistakes give a readable message instead of a crash', () => {
  assert.throws(() => classify('y = x +'), /ends too soon/)
  assert.throws(() => classify('y = = 1'), /one "="/)
  assert.throws(() => classify('x $ 2'), /understand "\$"/)
  assert.throws(() => classify('x + y'), /= 0/)
  assert.throws(() => classify('sin(x'), /Missing "\)"/)
  const out = classifyAll([{ src: 'y = (', color: '#000' }, { src: 'y = x', color: '#000' }])
  assert.ok(out[0].error)
  assert.equal(out[1].curve?.kind, 'fx')
})

test('a hyperbola with constants is drawn as two branches that satisfy the equation', () => {
  const [hyp] = classifyAll([
    { src: 'x^2/a^2 - y^2/b^2 = 1', color: '' },
    { src: 'a = 3', color: '' },
    { src: 'b = 2', color: '' },
  ])
  const lines = sample(hyp.curve!, win)
  assert.equal(lines.length, 2)
  for (const l of lines) {
    for (const [x, y] of l) near(x * x / 9 - y * y / 4, 1, 0.01)
    // One branch each side of the y axis.
    assert.ok(l.every(([x]) => x > 0) || l.every(([x]) => x < 0))
  }
})

test('ellipse and circle contours close on themselves', () => {
  for (const [src, check] of [
    ['x^2/25 + y^2/9 = 1', (x: number, y: number) => x * x / 25 + y * y / 9],
    ['(x - 1)^2 + (y + 2)^2 = 16', (x: number, y: number) => ((x - 1) ** 2 + (y + 2) ** 2) / 16],
  ] as const) {
    const lines = sample(classify(src), win)
    assert.equal(lines.length, 1, src)
    const l = lines[0]
    assert.ok(Math.hypot(l[0][0] - l.at(-1)![0], l[0][1] - l.at(-1)![1]) < 0.2, `${src} is closed`)
    for (const [x, y] of l) near(check(x, y), 1, 0.02)
  }
})

test('a parabola follows y = f(x) across the view', () => {
  const [line] = sample(classify('y = x^2 - 4x + 3'), win)
  assert.ok(line.length > 100)
  for (const [x, y] of line) if (y > win.y0 && y < win.y1) near(y, x * x - 4 * x + 3, 1e-6)
})

test('tan x is broken at its asymptotes instead of drawing vertical lines', () => {
  const pieces = sample(classify('y = tan x'), win)
  // −10..10 holds 6 asymptotes, so 7 pieces.
  assert.equal(pieces.length, 7)
  const implicitTan = contour((v) => Math.tan(v.x) - v.y, win)
  for (const l of implicitTan) for (const [x] of l) assert.ok(Math.abs(Math.cos(x)) > 1e-3)
})

test('polar and parametric curves land on their equations', () => {
  const [rose] = sample(classify('r = 4cos(3θ)'), win)
  for (const [x, y] of rose) assert.ok(Math.hypot(x, y) <= 4 + 1e-9)
  const [circle] = sample(classify('(3cos t, 3sin t)'), win)
  for (const [x, y] of circle) near(Math.hypot(x, y), 3, 1e-9)
})

test('grid steps are tidy numbers', () => {
  assert.equal(niceStep(20, 8), 2)
  assert.equal(niceStep(100, 8), 10)
  near(niceStep(1, 8), 0.1)
  assert.equal(niceStep(7, 7), 1)
})

test('zooming keeps the point under the finger in place', () => {
  const v = { cx: 0, cy: 0, span: 20 }
  const z = zoomView(v, 0.5, 0.75, 0.25, 0.75)
  // The maths point at 75% across, 25% down stays at the same screen fraction.
  const before = { x: v.cx + 0.25 * v.span, y: v.cy + 0.25 * v.span * 0.75 }
  const after = { x: z.cx + 0.25 * z.span, y: z.cy + 0.25 * z.span * 0.75 }
  near(before.x, after.x)
  near(before.y, after.y)
  assert.equal(z.span, 10)
})

test('graph SVG: every example draws, colours show, typed text is escaped', () => {
  for (const ex of GRAPH_EXAMPLES) {
    const spec: GraphSpec = { exprs: ex.lines.map((src, i) => ({ src, color: GRAPH_COLORS[i] })), view: DEFAULT_VIEW, theme: 'light' }
    const svg = graphSvg(spec, 480, 360)
    assert.match(svg, /^<svg xmlns="http:\/\/www.w3.org\/2000\/svg" width="480" height="360"/, ex.label)
    assert.ok(svg.includes(`stroke="${GRAPH_COLORS[0]}"`), `${ex.label} draws its first curve`)
  }
  const evil = graphSvg({ exprs: [{ src: 'y = x <script>', color: '"/><script>' }], view: DEFAULT_VIEW, theme: 'dark' }, 300, 200)
  assert.ok(!evil.includes('<script>'))
  const dark = graphSvg({ exprs: [{ src: 'y = x', color: '#fff' }], view: DEFAULT_VIEW, theme: 'dark' }, 300, 200)
  assert.ok(dark.includes('#c9ced6'), 'light axes on dark paper')
  const noGrid = graphSvg({ exprs: [], view: DEFAULT_VIEW, theme: 'light', grid: false }, 300, 200)
  assert.ok(!noGrid.includes('#eceff3'))
})

test('typed LaTeX becomes a sized SVG picture; bad LaTeX is refused', async () => {
  const img = await latexToImage('\\sum_{i=1}^{n} i = \\frac{n(n+1)}{2}', '#1f4fbf', 28)
  assert.match(img.src, /^data:image\/svg\+xml;base64,/)
  const svg = Buffer.from(img.src.split(',')[1], 'base64').toString()
  assert.ok(svg.includes('#1f4fbf'))
  assert.ok(img.w > img.h && img.h > 28, `${img.w}×${img.h}`)
  const big = await latexToImage('x^2', '#000', 40)
  const small = await latexToImage('x^2', '#000', 20)
  near(big.w / small.w, 2, 1e-6)
  await assert.rejects(latexToImage('\\frac{1}{', '#000'))
})
