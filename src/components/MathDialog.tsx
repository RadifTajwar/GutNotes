import { useEffect, useRef, useState } from 'react'
import { Modal } from './Modal'
import { t as tr } from '../lib/i18n'
import { latexToImage, type MathImage } from '../lib/math'
import type { MathSource } from '../lib/types'

/** Buttons that type LaTeX at the cursor. `|` marks where the cursor lands. */
const GROUPS: { name: string; items: { label: string; tex: string; title: string }[] }[] = [
  {
    name: 'Structures',
    items: [
      { label: 'a⁄b', tex: '\\frac{|}{}', title: 'Fraction' },
      { label: 'xⁿ', tex: '^{|}', title: 'Power' },
      { label: 'xₙ', tex: '_{|}', title: 'Subscript' },
      { label: '√x', tex: '\\sqrt{|}', title: 'Square root' },
      { label: 'ⁿ√x', tex: '\\sqrt[|]{}', title: 'nth root' },
      { label: 'Σ', tex: '\\sum_{i=1}^{n} |', title: 'Summation' },
      { label: 'Π', tex: '\\prod_{i=1}^{n} |', title: 'Product' },
      { label: '∫', tex: '\\int_{a}^{b} | \\,dx', title: 'Integral' },
      { label: '∬', tex: '\\iint_{D} | \\,dA', title: 'Double integral' },
      { label: '∮', tex: '\\oint_{C} | \\,ds', title: 'Contour integral' },
      { label: 'lim', tex: '\\lim_{x \\to \\infty} |', title: 'Limit' },
      { label: 'd/dx', tex: '\\frac{d}{dx} |', title: 'Derivative' },
      { label: '∂/∂x', tex: '\\frac{\\partial |}{\\partial x}', title: 'Partial derivative' },
      { label: '(ⁿₖ)', tex: '\\binom{n}{k}|', title: 'Binomial' },
      { label: '[▦]', tex: '\\begin{pmatrix} | & b \\\\ c & d \\end{pmatrix}', title: 'Matrix' },
      { label: '{⋮', tex: 'f(x) = \\begin{cases} | & x \\ge 0 \\\\ -x & x < 0 \\end{cases}', title: 'Cases' },
      { label: 'v⃗', tex: '\\vec{|}', title: 'Vector' },
      { label: 'x̄', tex: '\\overline{|}', title: 'Bar' },
      { label: '|x|', tex: '\\left| | \\right|', title: 'Absolute value' },
      { label: '( )', tex: '\\left( | \\right)', title: 'Brackets that grow' },
    ],
  },
  {
    name: 'Symbols',
    items: [
      ['±', '\\pm'], ['×', '\\times'], ['÷', '\\div'], ['·', '\\cdot'], ['≤', '\\le'], ['≥', '\\ge'], ['≠', '\\ne'], ['≈', '\\approx'],
      ['≡', '\\equiv'], ['∝', '\\propto'], ['∞', '\\infty'], ['→', '\\to'], ['⇒', '\\Rightarrow'], ['⇔', '\\iff'], ['∈', '\\in'], ['∉', '\\notin'],
      ['⊂', '\\subset'], ['∪', '\\cup'], ['∩', '\\cap'], ['∅', '\\emptyset'], ['∀', '\\forall'], ['∃', '\\exists'], ['∴', '\\therefore'], ['∂', '\\partial'],
      ['∇', '\\nabla'], ['°', '^{\\circ}'], ['∠', '\\angle'], ['⊥', '\\perp'], ['∥', '\\parallel'], ['△', '\\triangle'], ['ℝ', '\\mathbb{R}'], ['ℕ', '\\mathbb{N}'],
    ].map(([label, tex]) => ({ label, tex: `${tex} `, title: tex })),
  },
  {
    name: 'Greek',
    items: [
      ['α', 'alpha'], ['β', 'beta'], ['γ', 'gamma'], ['δ', 'delta'], ['ε', 'epsilon'], ['θ', 'theta'], ['λ', 'lambda'], ['μ', 'mu'],
      ['π', 'pi'], ['ρ', 'rho'], ['σ', 'sigma'], ['τ', 'tau'], ['φ', 'phi'], ['ω', 'omega'], ['Δ', 'Delta'], ['Σ', 'Sigma'], ['Ω', 'Omega'], ['Φ', 'Phi'],
    ].map(([label, name]) => ({ label, tex: `\\${name} `, title: `\\${name}` })),
  },
]

const MATH_EXAMPLES: { label: string; tex: string }[] = [
  { label: 'Sum', tex: '\\sum_{i=1}^{n} i = \\frac{n(n+1)}{2}' },
  { label: 'Quadratic formula', tex: 'x = \\frac{-b \\pm \\sqrt{b^2 - 4ac}}{2a}' },
  { label: 'Integral', tex: '\\int_{-\\infty}^{\\infty} e^{-x^2}\\,dx = \\sqrt{\\pi}' },
  { label: 'Taylor series', tex: 'e^x = \\sum_{n=0}^{\\infty} \\frac{x^n}{n!}' },
  { label: 'Limit', tex: '\\lim_{x \\to 0} \\frac{\\sin x}{x} = 1' },
  { label: 'Hyperbola', tex: '\\frac{x^2}{a^2} - \\frac{y^2}{b^2} = 1' },
  { label: 'Matrix', tex: 'A = \\begin{pmatrix} 1 & 2 \\\\ 3 & 4 \\end{pmatrix}' },
  { label: 'Euler', tex: 'e^{i\\pi} + 1 = 0' },
]

const SIZES = [
  { label: 'S', size: 20 },
  { label: 'M', size: 28 },
  { label: 'L', size: 40 },
]

export interface MathResult extends MathImage {
  math: MathSource
}

/** Type LaTeX (or tap the symbol buttons) and see the equation as it will look on the page. */
export function MathDialog(props: {
  initial?: MathSource
  colors: string[]
  defaultColor: string
  /** Show the preview on dark paper. */
  dark?: boolean
  onInsert: (r: MathResult) => void
  onClose: () => void
}) {
  const editing = !!props.initial
  const [tex, setTex] = useState(props.initial?.tex ?? '')
  const [color, setColor] = useState(props.initial?.color ?? props.defaultColor)
  const [size, setSize] = useState(props.initial?.size ?? 28)
  const [shown, setShown] = useState<MathImage | null>(null)
  const [err, setError] = useState('')
  // Nothing typed: nothing to show (an older preview may still be in state).
  const preview = tex.trim() ? shown : null
  const error = tex.trim() ? err : ''
  const [group, setGroup] = useState(0)
  const box = useRef<HTMLTextAreaElement>(null)

  useEffect(() => {
    const src = tex.trim()
    if (!src) return
    let live = true
    const timer = setTimeout(() => {
      latexToImage(src, color, size).then(
        (img) => live && (setShown(img), setError('')),
        (e: Error) => live && (setShown(null), setError(e.message)),
      )
    }, 180)
    return () => {
      live = false
      clearTimeout(timer)
    }
  }, [tex, color, size])

  /** Types a snippet at the cursor, replacing any selected text, and puts the cursor at its `|`. */
  const type = (snippet: string) => {
    const el = box.current
    const start = el?.selectionStart ?? tex.length
    const end = el?.selectionEnd ?? tex.length
    const picked = tex.slice(start, end)
    const at = snippet.indexOf('|')
    const plain = snippet.replace('|', picked)
    const next = tex.slice(0, start) + plain + tex.slice(end)
    setTex(next)
    const caret = start + (at < 0 ? plain.length : at + picked.length)
    requestAnimationFrame(() => {
      el?.focus()
      el?.setSelectionRange(caret, caret)
    })
  }

  const insert = () => {
    if (!preview || !tex.trim()) return
    props.onInsert({ ...preview, math: { tex: tex.trim(), color, size } })
  }

  return (
    <Modal
      title={editing ? 'Edit equation' : 'Insert equation'}
      className="modal-wide math-dialog"
      onClose={props.onClose}
      footer={
        <>
          <button className="btn" onClick={props.onClose}>
            {tr('Cancel')}
          </button>
          <button className="btn primary" disabled={!preview} onClick={insert}>
            {editing ? tr('Save') : tr('Insert')}
          </button>
        </>
      }
    >
      <div className={`math-preview ${props.dark ? 'dark' : ''}`} data-testid="math-preview" aria-live="polite">
        {preview ? (
          <img src={preview.src} alt={tex} style={{ width: preview.w, maxWidth: '100%' }} />
        ) : (
          <span className={error ? 'error-text' : 'muted'}>{error || tr('Your equation shows here as you type.')}</span>
        )}
      </div>
      {preview && error && <p className="error-text">{error}</p>}
      <textarea
        ref={box}
        className="text-input math-input"
        aria-label={tr('Equation in LaTeX')}
        placeholder={'\\sum_{i=1}^{n} i^2'}
        value={tex}
        rows={3}
        spellCheck={false}
        autoCapitalize="off"
        autoCorrect="off"
        autoFocus
        onChange={(e) => setTex(e.target.value)}
        onKeyDown={(e) => {
          if (e.key === 'Enter' && (e.metaKey || e.ctrlKey)) insert()
        }}
      />
      <div className="seg math-groups" role="tablist">
        {GROUPS.map((g, i) => (
          <button key={g.name} role="tab" aria-selected={i === group} className={i === group ? 'on' : ''} onClick={() => setGroup(i)}>
            {tr(g.name)}
          </button>
        ))}
        <button role="tab" aria-selected={group === GROUPS.length} className={group === GROUPS.length ? 'on' : ''} onClick={() => setGroup(GROUPS.length)}>
          {tr('Examples')}
        </button>
      </div>
      {group < GROUPS.length ? (
        <div className="math-keys">
          {GROUPS[group].items.map((k) => (
            <button key={k.title} className="math-key" title={tr(k.title)} aria-label={tr(k.title)} onClick={() => type(k.tex)}>
              {k.label}
            </button>
          ))}
        </div>
      ) : (
        <div className="math-examples">
          {MATH_EXAMPLES.map((x) => (
            <button key={x.label} className="chip" onClick={() => setTex(x.tex)}>
              {tr(x.label)}
            </button>
          ))}
        </div>
      )}
      <div className="math-style">
        <div className="swatches" role="radiogroup" aria-label={tr('Colour')}>
          {props.colors.map((c) => (
            <button
              key={c}
              role="radio"
              aria-checked={c === color}
              aria-label={c}
              className={`swatch ${c === color ? 'on' : ''}`}
              style={{ background: c }}
              onClick={() => setColor(c)}
            />
          ))}
        </div>
        <div className="seg" role="radiogroup" aria-label={tr('Size')}>
          {SIZES.map((s) => (
            <button key={s.label} role="radio" aria-checked={s.size === size} className={s.size === size ? 'on' : ''} onClick={() => setSize(s.size)}>
              {s.label}
            </button>
          ))}
        </div>
      </div>
    </Modal>
  )
}
