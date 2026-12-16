import { useEffect, useRef, useState, type FormEvent } from 'react'
import { t as tr } from '../lib/i18n'
import { requestCode, verifyCode } from '../lib/auth'
import { IconBack, IconPen, IconShare, Logo } from '../components/Icons'

type Mode = 'signin' | 'signup'

export function Auth() {
  const [mode, setMode] = useState<Mode>('signin')
  const [step, setStep] = useState<'email' | 'code'>('email')
  const [email, setEmail] = useState('')
  const [name, setName] = useState('')
  const [code, setCode] = useState('')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const [wait, setWait] = useState(0)
  const codeRef = useRef<HTMLInputElement>(null)

  useEffect(() => {
    if (wait <= 0) return
    const t = setTimeout(() => setWait((w) => w - 1), 1000)
    return () => clearTimeout(t)
  }, [wait])

  const send = async (e?: FormEvent) => {
    e?.preventDefault()
    setBusy(true)
    setError('')
    try {
      const r = await requestCode(email.trim())
      setStep('code')
      setCode('')
      setWait(r.resendAfter)
      setTimeout(() => codeRef.current?.focus(), 0)
    } catch (err) {
      setError((err as Error).message)
    } finally {
      setBusy(false)
    }
  }

  const verify = async (value = code) => {
    if (value.length !== 6 || busy) return
    setBusy(true)
    setError('')
    try {
      await verifyCode(email.trim(), value, mode === 'signup' ? name.trim() : undefined)
    } catch (err) {
      setError((err as Error).message)
      setCode('')
      setBusy(false)
    }
  }

  const signup = mode === 'signup'
  const switchMode = (m: Mode) => {
    setMode(m)
    setError('')
  }

  return (
    <div className="auth">
      <AuthArt />
      <main className="auth-panel">
        <div className="auth-form-wrap">
          <div className="brand auth-brand">
            <Logo />
            <span>{tr('GutNotes')}</span>
          </div>

          {step === 'email' ? (
            <form className="auth-form" onSubmit={send} key={mode}>
              <h1 className="auth-title">{tr(signup ? 'Create your account' : 'Welcome back')}</h1>
              <p className="auth-lead">
                {signup
                  ? tr('Your notebooks will sync across all your devices.')
                  : tr('Enter your email and we’ll send you a 6-digit code. No password needed.')}
              </p>
              {signup && (
                <label className="field">
                  <span>{tr('Name')}</span>
                  <input
                    className="text-input"
                    value={name}
                    onChange={(e) => setName(e.target.value)}
                    autoComplete="name"
                    placeholder={tr('What should we call you?')}
                    maxLength={80}
                    required
                    autoFocus
                  />
                </label>
              )}
              <label className="field">
                <span>{tr('Email')}</span>
                <input
                  className="text-input"
                  type="email"
                  value={email}
                  onChange={(e) => setEmail(e.target.value)}
                  autoComplete="email"
                  inputMode="email"
                  placeholder="you@example.com"
                  required
                  autoFocus={!signup}
                />
              </label>
              {error && <p className="auth-error" role="alert">{error}</p>}
              <button type="submit" className="btn primary block" disabled={busy}>
                {busy ? tr('Sending…') : tr(signup ? 'Create account' : 'Email me a code')}
                {!busy && <IconArrowRight />}
              </button>
              <p className="auth-switch">
                {signup ? tr('Already have an account?') : tr('New to GutNotes?')}{' '}
                <button type="button" onClick={() => switchMode(signup ? 'signin' : 'signup')}>
                  {tr(signup ? 'Sign in' : 'Create an account')}
                </button>
              </p>
            </form>
          ) : (
            <form
              className="auth-form"
              onSubmit={(e) => {
                e.preventDefault()
                verify()
              }}
            >
              <button type="button" className="auth-back" onClick={() => (setStep('email'), setError(''))}>
                <IconBack width={18} height={18} /> {tr('Use a different email')}
              </button>
              <div className="auth-mail" aria-hidden>
                <IconMail />
              </div>
              <h1 className="auth-title">{tr('Check your email')}</h1>
              <p className="auth-lead">
                {tr('We sent a code to')} <strong>{email.trim()}</strong>. {tr('It expires in 10 minutes.')}
              </p>
              <label className="otp-wrap">
                <span className="sr-only">{tr('6-digit code')}</span>
                <input
                  ref={codeRef}
                  className="otp"
                  value={code}
                  inputMode="numeric"
                  autoComplete="one-time-code"
                  maxLength={6}
                  disabled={busy}
                  onChange={(e) => {
                    const v = e.target.value.replace(/\D/g, '').slice(0, 6)
                    setCode(v)
                    if (v.length === 6) verify(v)
                  }}
                />
                <span className="otp-boxes" aria-hidden>
                  {Array.from({ length: 6 }, (_, i) => (
                    <span key={i} className={`otp-box ${i === Math.min(code.length, 5) ? 'cur' : ''} ${code[i] ? 'filled' : ''}`}>
                      {code[i] ?? ''}
                    </span>
                  ))}
                </span>
              </label>
              {error && <p className="auth-error" role="alert">{error}</p>}
              <button type="submit" className="btn primary block" disabled={busy || code.length !== 6}>
                {busy ? tr('Checking…') : tr('Continue')}
              </button>
              <p className="auth-switch">
                {tr('Didn’t get it? Check spam, or')}{' '}
                <button type="button" disabled={wait > 0 || busy} onClick={() => send()}>
                  {wait > 0 ? tr('Resend in {n}s', { n: wait }) : tr('Resend code')}
                </button>
              </p>
            </form>
          )}
        </div>
        <p className="auth-foot">{tr('No passwords. Sign in with a one-time code sent to your email.')}</p>
      </main>
    </div>
  )
}

/** The brand side of the sign-in screen: a page of notes being written. Decorative only. */
function AuthArt() {
  return (
    <aside className="auth-art" aria-hidden>
      <div className="auth-art-inner">
        <div className="brand auth-art-brand">
          <Logo />
          <span>{tr('GutNotes')}</span>
        </div>
        <div className="auth-copy">
          <h2 className="auth-hero">
            {tr('Think on paper.')}
            <br />
            <span>{tr('Keep it everywhere.')}</span>
          </h2>
          <p className="auth-sub">{tr('Handwritten notebooks that sync between your iPad, phone and computer.')}</p>
        </div>
        <div className="auth-sheet">
          <svg viewBox="0 0 320 220" className="auth-ink">
            <path className="rules" d="M0 34 H320 M0 68 H320 M0 102 H320 M0 136 H320 M0 170 H320 M0 204 H320" />
            <path className="hl" d="M34 61 H85" />
            <path className="w w1" d="M36.0 66.0 L37.3 65.8 L38.7 65.4 L40.0 64.7 L41.2 63.8 L42.2 62.7 L43.0 61.7 L43.6 60.7 L43.9 59.9 L44.0 59.3 L44.0 59.0 L43.8 59.0 L43.6 59.4 L43.4 60.0 L43.2 60.8 L43.3 61.8 L43.5 62.8 L44.0 63.8 L44.7 64.7 L45.6 65.4 L46.7 65.9 L48.0 66.0 L49.3 65.8 L50.7 65.4 L52.0 64.6 L53.2 63.7 L54.2 62.7 L55.0 61.6 L55.6 60.7 L55.9 59.9 L56.0 59.3 L55.9 59.0 L55.7 59.1 L55.5 59.4 L55.3 60.0 L55.2 60.8 L55.2 61.8 L55.5 62.9 L55.9 63.9 L56.6 64.8 L57.6 65.5 L58.7 65.9 L60.0 66.0 L61.3 65.8 L62.7 65.4 L64.0 64.8 L65.1 64.0 L66.1 63.1 L66.8 62.2 L67.3 61.4 L67.6 60.7 L67.6 60.2 L67.6 60.0 L67.4 60.1 L67.1 60.4 L67.0 60.9 L66.9 61.6 L67.0 62.5 L67.3 63.4 L67.8 64.2 L68.6 65.0 L69.6 65.6 L70.7 65.9 L72.0 66.0 L73.4 65.6 L74.9 64.6 L76.4 63.1 L77.9 61.2 L79.1 59.1 L80.2 57.1 L81.0 55.2 L81.5 53.6 L81.7 52.5 L81.7 52.0 L81.5 52.2 L81.2 52.9 L80.8 54.2 L80.5 55.9 L80.2 57.9 L80.2 60.0 L80.4 62.0 L80.9 63.7 L81.7 65.0 M99.7 66.0 L101.0 65.8 L102.4 65.4 L103.7 64.7 L104.9 63.8 L105.9 62.7 L106.7 61.7 L107.3 60.7 L107.6 59.9 L107.7 59.3 L107.7 59.0 L107.5 59.0 L107.3 59.4 L107.1 60.0 L106.9 60.8 L107.0 61.8 L107.2 62.8 L107.7 63.8 L108.4 64.7 L109.3 65.4 L110.4 65.9 L111.7 66.0 L113.0 65.9 L114.4 65.4 L115.7 64.8 L116.8 64.0 L117.8 63.2 L118.5 62.3 L119.1 61.4 L119.3 60.8 L119.4 60.3 L119.3 60.0 L119.2 60.0 L118.9 60.3 L118.8 60.9 L118.7 61.6 L118.8 62.4 L119.0 63.3 L119.6 64.2 L120.3 64.9 L121.3 65.5 L122.4 65.9 L123.7 66.0 L125.1 65.6 L126.6 64.6 L128.1 63.2 L129.6 61.3 L130.9 59.3 L131.9 57.2 L132.7 55.3 L133.3 53.7 L133.5 52.6 L133.5 52.0 L133.3 52.1 L133.0 52.8 L132.6 54.1 L132.2 55.8 L132.0 57.8 L132.0 59.8 L132.2 61.9 L132.7 63.6 L133.4 65.0 M151.4 66.0 L152.8 65.8 L154.1 65.4 L155.4 64.7 L156.6 63.8 L157.7 62.7 L158.5 61.7 L159.0 60.7 L159.4 59.9 L159.5 59.3 L159.4 59.0 L159.2 59.0 L159.0 59.4 L158.8 60.0 L158.7 60.8 L158.7 61.8 L158.9 62.8 L159.4 63.8 L160.1 64.7 L161.0 65.4 L162.1 65.9 L163.4 66.0 L164.8 65.7 L166.3 64.7 L167.8 63.3 L169.3 61.4 L170.6 59.4 L171.7 57.3 L172.5 55.4 L173.0 53.8 L173.3 52.6 L173.3 52.1 L173.1 52.1 L172.8 52.8 L172.4 54.0 L172.0 55.7 L171.8 57.6 L171.8 59.7 L172.0 61.8 L172.4 63.5 L173.2 64.9 L174.2 65.8 L175.4 66.0 L176.8 65.6 L178.4 64.5 L179.9 63.0 L181.4 61.0 L182.7 58.8 L183.8 56.6 L184.7 54.5 L185.2 52.8 L185.5 51.6 L185.5 51.0 L185.3 51.1 L185.0 51.9 L184.5 53.2 L184.2 55.0 L183.9 57.2 L183.8 59.4 L184.0 61.6 L184.4 63.5 L185.2 64.9 L186.2 65.8 L187.4 66.0 L188.8 65.8 L190.2 65.2 L191.5 64.3 L192.7 63.3 L193.8 62.1 L194.6 60.9 L195.1 59.8 L195.4 58.9 L195.6 58.3 L195.5 58.0 L195.3 58.1 L195.0 58.5 L194.8 59.2 L194.7 60.2 L194.7 61.4 L194.9 62.6 L195.4 63.7 L196.1 64.7 L197.0 65.4" />
            <path className="w w2" d="M36.0 100.0 L37.3 99.8 L38.7 99.3 L40.1 98.5 L41.3 97.4 L42.4 96.3 L43.2 95.1 L43.8 94.0 L44.2 93.1 L44.3 92.4 L44.3 92.0 L44.1 92.1 L43.8 92.4 L43.6 93.1 L43.4 94.0 L43.4 95.2 L43.6 96.3 L44.0 97.5 L44.7 98.5 L45.6 99.3 L46.7 99.8 L48.0 100.0 L49.3 99.8 L50.7 99.4 L52.0 98.6 L53.2 97.7 L54.2 96.7 L55.0 95.6 L55.6 94.7 L55.9 93.9 L56.0 93.3 L55.9 93.0 L55.7 93.1 L55.5 93.4 L55.3 94.0 L55.2 94.8 L55.2 95.8 L55.5 96.9 L55.9 97.9 L56.6 98.8 L57.6 99.5 L58.7 99.9 L60.0 100.0 L61.3 99.8 L62.7 99.4 L64.0 98.8 L65.1 98.0 L66.1 97.1 L66.8 96.2 L67.3 95.4 L67.6 94.7 L67.6 94.2 L67.6 94.0 L67.4 94.1 L67.1 94.4 L67.0 94.9 L66.9 95.6 L67.0 96.5 L67.3 97.4 L67.8 98.2 L68.6 99.0 L69.6 99.6 M87.5 100.0 L88.9 99.8 L90.2 99.4 L91.6 98.7 L92.8 97.8 L93.8 96.7 L94.6 95.7 L95.1 94.7 L95.5 93.9 L95.6 93.3 L95.5 93.0 L95.3 93.0 L95.1 93.4 L94.9 94.0 L94.8 94.8 L94.8 95.8 L95.0 96.8 L95.5 97.8 L96.2 98.7 L97.1 99.4 L98.3 99.9 L99.5 100.0 L100.9 99.7 L102.4 98.7 L104.0 97.3 L105.4 95.4 L106.7 93.4 L107.8 91.3 L108.6 89.4 L109.1 87.8 L109.4 86.6 L109.4 86.1 L109.2 86.1 L108.9 86.8 L108.5 88.0 L108.2 89.7 L107.9 91.6 L107.9 93.7 L108.1 95.8 L108.5 97.5 L109.3 98.9 L110.3 99.8 L111.6 100.0 L113.0 99.6 L114.5 98.6 L116.0 97.2 L117.4 95.3 L118.7 93.3 L119.8 91.2 L120.6 89.3 L121.1 87.7 L121.3 86.6 L121.3 86.0 L121.1 86.1 L120.8 86.8 L120.4 88.1 L120.1 89.8 L119.9 91.8 L119.8 93.8 L120.0 95.9 L120.5 97.6 L121.3 99.0 L122.3 99.8 L123.6 100.0 L124.9 99.8 L126.3 99.3 L127.6 98.5 L128.8 97.6 L129.7 96.6 L130.5 95.5 L131.0 94.6 L131.3 93.8 L131.4 93.3 L131.3 93.0 L131.1 93.1 L130.9 93.4 L130.7 94.1 L130.6 94.9 L130.7 95.9 L130.9 97.0 L131.4 98.0 L132.2 98.9 L133.1 99.5 L134.3 99.9 L135.6 100.0 L136.9 99.8 L138.3 99.2 L139.6 98.5 L140.8 97.5 L141.7 96.5 L142.5 95.5 L143.0 94.5 L143.3 93.8 L143.3 93.2 L143.2 93.0 L143.1 93.1 L142.8 93.5 L142.6 94.1 L142.5 95.0 L142.6 96.0 L142.9 97.0 L143.4 98.0 L144.2 98.9 L145.1 99.5 L146.3 99.9 L147.6 100.0 L149.0 99.7 L150.3 99.1 L151.7 98.2 L152.9 97.1 L153.9 95.9 L154.6 94.8 L155.2 93.7 L155.5 92.8 L155.6 92.3 L155.5 92.0 L155.3 92.1 L155.0 92.6 L154.8 93.3 L154.7 94.3 L154.7 95.5 L155.0 96.7 L155.5 97.8 L156.2 98.8 L157.1 99.5 M175.1 100.0 L176.5 99.8 L177.8 99.4 L179.2 98.7 L180.3 97.8 L181.4 96.7 L182.2 95.7 L182.7 94.7 L183.1 93.9 L183.2 93.3 L183.1 93.0 L182.9 93.0 L182.7 93.4 L182.5 94.0 L182.4 94.8 L182.4 95.8 L182.6 96.8 L183.1 97.8 L183.8 98.7 L184.7 99.4 L185.9 99.9 L187.1 100.0 L188.5 99.7 L190.0 98.7 L191.5 97.3 L193.0 95.4 L194.3 93.4 L195.4 91.3 L196.2 89.4 L196.7 87.8 L197.0 86.6 L197.0 86.1 L196.8 86.1 L196.5 86.8 L196.1 88.0 L195.8 89.7 L195.5 91.6 L195.5 93.7 L195.7 95.8 L196.1 97.5 L196.9 98.9 M214.8 100.0 L216.2 99.8 L217.6 99.4 L218.9 98.7 L220.1 97.8 L221.1 96.7 L221.9 95.7 L222.5 94.7 L222.8 93.9 L222.9 93.3 L222.9 93.0 L222.7 93.0 L222.4 93.4 L222.2 94.0 L222.1 94.8 L222.1 95.8 L222.4 96.8 L222.8 97.8 L223.5 98.7 L224.5 99.4 L225.6 99.9 L226.9 100.0 L228.3 99.6 L229.8 98.6 L231.3 97.1 L232.8 95.1 L234.2 92.9 L235.3 90.7 L236.1 88.6 L236.7 86.9 L237.0 85.7 L237.0 85.1 L236.8 85.1 L236.5 85.8 L236.1 87.1 L235.7 88.9 L235.4 91.0 L235.3 93.3 L235.5 95.5 L235.9 97.4 L236.6 98.8 L237.6 99.7 L238.9 100.0 L240.2 99.8 L241.6 99.3 L242.9 98.6 L244.1 97.7 L245.1 96.6 L245.9 95.6 L246.4 94.6 L246.7 93.8 L246.8 93.3 L246.7 93.0 L246.5 93.1 L246.3 93.4 L246.1 94.0 L246.0 94.9 L246.0 95.9 L246.3 96.9 L246.8 97.9 L247.5 98.8 L248.5 99.5 L249.6 99.9 L250.9 100.0 L252.2 99.8 L253.6 99.3 L254.9 98.5 L256.1 97.6 L257.1 96.6 L257.8 95.5 L258.4 94.6 L258.6 93.8 L258.7 93.3 L258.6 93.0 L258.4 93.1 L258.2 93.4 L258.0 94.1 L257.9 94.9 L258.0 95.9 L258.2 97.0 L258.7 98.0 L259.5 98.9 L260.5 99.5" />
            <path className="w w3" d="M36.0 134.0 L37.3 133.8 L38.7 133.3 L40.1 132.5 L41.3 131.4 L42.4 130.3 L43.2 129.1 L43.8 128.0 L44.2 127.1 L44.3 126.4 L44.3 126.0 L44.1 126.1 L43.8 126.4 L43.6 127.1 L43.4 128.0 L43.4 129.2 L43.6 130.3 L44.0 131.5 L44.7 132.5 L45.6 133.3 L46.7 133.8 L48.0 134.0 L49.3 133.8 L50.7 133.4 L52.0 132.6 L53.2 131.7 L54.2 130.7 L55.0 129.6 L55.6 128.7 L55.9 127.9 L56.0 127.3 L55.9 127.0 L55.7 127.1 L55.5 127.4 L55.3 128.0 L55.2 128.8 L55.2 129.8 L55.5 130.9 L55.9 131.9 L56.6 132.8 L57.6 133.5 L58.7 133.9 L60.0 134.0 L61.4 133.8 L62.7 133.3 L64.0 132.6 L65.2 131.7 L66.2 130.6 L67.0 129.6 L67.5 128.6 L67.8 127.8 L67.9 127.3 L67.8 127.0 L67.6 127.1 L67.4 127.4 L67.2 128.0 L67.1 128.9 L67.2 129.9 L67.4 130.9 L67.9 131.9 L68.6 132.8 L69.6 133.5 L70.7 133.9 L72.0 134.0 L73.4 133.8 L74.8 133.2 L76.1 132.3 L77.3 131.3 L78.3 130.1 L79.1 128.9 L79.7 127.8 L80.0 126.9 L80.1 126.3 L80.0 126.0 L79.8 126.1 L79.6 126.5 L79.4 127.2 L79.2 128.2 L79.3 129.4 L79.5 130.6 L79.9 131.7 L80.7 132.7 L81.6 133.4 L82.7 133.9 L84.0 134.0 L85.4 133.7 L86.8 133.1 L88.1 132.3 L89.3 131.2 L90.3 130.0 L91.1 128.8 L91.7 127.8 L92.0 126.9 L92.1 126.3 L92.0 126.0 L91.8 126.1 L91.5 126.5 L91.3 127.3 L91.2 128.3 L91.2 129.4 L91.4 130.6 L91.9 131.8 L92.6 132.7 L93.6 133.5 M111.6 134.0 L112.9 133.8 L114.3 133.4 L115.6 132.7 L116.8 131.8 L117.8 130.7 L118.6 129.7 L119.2 128.7 L119.5 127.9 L119.6 127.3 L119.6 127.0 L119.4 127.0 L119.2 127.4 L118.9 128.0 L118.8 128.8 L118.9 129.8 L119.1 130.8 L119.5 131.8 L120.2 132.7 L121.2 133.4 L122.3 133.9 L123.6 134.0 L124.9 133.8 L126.3 133.4 L127.6 132.6 L128.8 131.7 L129.8 130.7 L130.6 129.6 L131.1 128.7 L131.5 127.9 L131.6 127.3 L131.5 127.0 L131.3 127.1 L131.1 127.4 L130.9 128.0 L130.8 128.8 L130.8 129.8 L131.0 130.9 L131.5 131.9 L132.2 132.8 L133.2 133.5 L134.3 133.9 L135.6 134.0 L136.9 133.8 L138.3 133.4 L139.6 132.8 L140.7 132.0 L141.7 131.1 L142.4 130.2 L142.9 129.4 L143.2 128.7 L143.2 128.2 L143.1 128.0 L143.0 128.1 L142.7 128.4 L142.6 128.9 L142.5 129.6 L142.6 130.5 L142.9 131.4 L143.4 132.2 L144.2 133.0 L145.1 133.6 L146.3 133.9 L147.6 134.0 L148.9 133.8 L150.3 133.4 L151.6 132.7 L152.7 131.9 L153.6 131.1 L154.4 130.2 L154.9 129.4 L155.1 128.7 L155.2 128.2 L155.1 128.0 L154.9 128.1 L154.7 128.4 L154.5 128.9 L154.4 129.7 L154.5 130.5 L154.8 131.4 L155.4 132.3 L156.2 133.0 L157.1 133.6 M175.1 134.0 L176.5 133.8 L177.8 133.4 L179.2 132.7 L180.4 131.8 L181.4 130.7 L182.2 129.7 L182.7 128.7 L183.1 127.9 L183.2 127.3 L183.1 127.0 L182.9 127.0 L182.7 127.4 L182.5 128.0 L182.4 128.8 L182.4 129.8 L182.6 130.8 L183.1 131.8 L183.8 132.7 L184.7 133.4 L185.9 133.9 L187.1 134.0 L188.5 133.8 L189.9 133.4 L191.2 132.6 L192.4 131.7 L193.4 130.7 L194.1 129.6 L194.7 128.7 L195.0 127.9 L195.1 127.3 L195.0 127.0 L194.9 127.1 L194.6 127.4 L194.4 128.0 L194.3 128.8 L194.4 129.8 L194.6 130.9 L195.1 131.9 L195.8 132.8 L196.7 133.5 L197.9 133.9 L199.1 134.0 L200.6 133.6 L202.1 132.5 L203.6 131.0 L205.1 129.0 L206.4 126.8 L207.5 124.6 L208.4 122.5 L208.9 120.8 L209.2 119.6 L209.2 119.0 L209.0 119.1 L208.7 119.9 L208.3 121.2 L207.9 123.0 L207.6 125.2 L207.5 127.4 L207.7 129.6 L208.2 131.5 L208.9 132.9 M226.9 134.0 L228.3 133.7 L229.8 132.7 L231.3 131.2 L232.8 129.2 L234.2 127.0 L235.3 124.8 L236.2 122.7 L236.8 121.0 L237.1 119.7 L237.1 119.1 L236.9 119.1 L236.6 119.8 L236.2 121.1 L235.8 122.8 L235.5 124.9 L235.4 127.2 L235.5 129.3 L236.0 131.3 L236.7 132.8 L237.6 133.7 L238.9 134.0 L240.2 133.8 L241.6 133.4 L242.9 132.6 L244.1 131.7 L245.1 130.7 L245.9 129.6 L246.4 128.7 L246.8 127.9 L246.9 127.3 L246.8 127.0 L246.6 127.1 L246.4 127.4 L246.2 128.0 L246.1 128.8 L246.1 129.8 L246.3 130.9 L246.8 131.9 L247.5 132.8 L248.5 133.5" />
            <path className="w w4" d="M36.0 168.0 L37.4 167.7 L38.9 166.8 L40.4 165.4 L41.8 163.5 L43.1 161.5 L44.2 159.4 L45.1 157.5 L45.6 155.8 L45.9 154.7 L45.9 154.1 L45.7 154.1 L45.4 154.7 L45.0 155.9 L44.7 157.6 L44.4 159.5 L44.4 161.6 L44.6 163.6 L45.0 165.4 L45.7 166.8 L46.7 167.7 L48.0 168.0 L49.3 167.8 L50.7 167.3 L52.1 166.4 L53.3 165.4 L54.3 164.2 L55.2 163.0 L55.8 161.9 L56.1 161.0 L56.2 160.4 L56.2 160.0 L56.0 160.1 L55.8 160.4 L55.5 161.1 L55.4 162.1 L55.4 163.2 L55.6 164.4 L56.0 165.6 L56.7 166.6 L57.6 167.4 L58.7 167.9 L60.0 168.0 L61.4 167.6 L62.9 166.6 L64.4 165.2 L65.9 163.3 L67.1 161.3 L68.2 159.2 L69.0 157.3 L69.5 155.7 L69.8 154.6 L69.8 154.0 L69.6 154.1 L69.3 154.8 L68.9 156.1 L68.5 157.8 L68.3 159.8 L68.3 161.8 L68.5 163.9 L69.0 165.6 L69.7 167.0 M87.7 168.0 L89.0 167.8 L90.4 167.3 L91.8 166.5 L93.0 165.4 L94.1 164.3 L94.9 163.1 L95.5 162.0 L95.9 161.1 L96.0 160.4 L96.0 160.0 L95.8 160.1 L95.5 160.4 L95.3 161.1 L95.2 162.0 L95.2 163.2 L95.3 164.3 L95.8 165.5 L96.4 166.5 L97.3 167.3 L98.4 167.8 L99.7 168.0 L101.1 167.9 L102.4 167.4 L103.7 166.8 L104.8 166.0 L105.8 165.2 L106.6 164.3 L107.1 163.4 L107.3 162.8 L107.4 162.3 L107.3 162.0 L107.2 162.0 L106.9 162.3 L106.8 162.9 L106.7 163.6 L106.8 164.4 L107.0 165.3 L107.6 166.2 L108.3 166.9 L109.3 167.5 M127.2 168.0 L128.6 167.8 L130.0 167.4 L131.3 166.7 L132.5 165.8 L133.5 164.7 L134.3 163.7 L134.9 162.7 L135.2 161.9 L135.3 161.3 L135.3 161.0 L135.1 161.0 L134.8 161.4 L134.6 162.0 L134.5 162.8 L134.5 163.8 L134.8 164.8 L135.2 165.8 L135.9 166.7 L136.9 167.4 L138.0 167.9 L139.3 168.0 L140.7 167.6 L142.2 166.6 L143.7 165.1 L145.2 163.1 L146.6 160.9 L147.7 158.7 L148.5 156.6 L149.1 154.9 L149.4 153.7 L149.4 153.1 L149.2 153.1 L148.9 153.8 L148.5 155.1 L148.1 156.9 L147.8 159.0 L147.7 161.3 L147.9 163.5 L148.3 165.4 L149.0 166.8 L150.0 167.7 L151.3 168.0 L152.6 167.8 L154.0 167.2 L155.4 166.4 L156.6 165.3 L157.6 164.1 L158.4 163.0 L159.0 161.9 L159.3 161.0 L159.5 160.3 L159.4 160.0 L159.2 160.1 L159.0 160.5 L158.7 161.2 L158.6 162.2 L158.6 163.3 L158.8 164.5 L159.3 165.6 L160.0 166.6 L160.9 167.4 L162.0 167.9 L163.3 168.0 L164.7 167.6 L166.2 166.6 L167.7 165.1 L169.2 163.2 L170.4 161.1 L171.5 159.1 L172.3 157.2 L172.8 155.6 L173.0 154.5 L173.0 154.0 L172.8 154.2 L172.5 154.9 L172.1 156.2 L171.7 157.9 L171.5 159.9 L171.5 162.0 L171.7 164.0 L172.2 165.7 L173.0 167.0" />
            <path className="circ" d="M237.7 80.0 L240.7 79.8 L243.7 79.7 L246.8 79.8 L249.8 80.2 L252.6 80.7 L255.1 81.5 L257.2 82.4 L259.0 83.4 L260.5 84.5 L261.9 85.5 L263.1 86.5 L264.4 87.6 L265.7 88.6 L267.1 89.6 L268.4 90.7 L269.5 91.8 L270.4 93.0 L270.8 94.3 L270.7 95.5 L270.1 96.8 L268.8 97.9 L267.1 99.0 L265.1 99.9 L262.8 100.8 L260.4 101.5 L258.0 102.1 L255.7 102.8 L253.4 103.4 L251.1 104.1 L248.8 104.7 L246.3 105.4 L243.6 106.0 L240.7 106.4 L237.7 106.7 L234.5 106.7 L231.5 106.5 L228.5 106.1 L225.8 105.5 L223.4 104.7 L221.2 103.9 L219.2 103.0 L217.4 102.1 L215.6 101.2 L213.7 100.4 L211.8 99.5 L209.9 98.6 L208.1 97.7 L206.4 96.6 L205.1 95.5 L204.2 94.3 L203.9 93.0 L204.2 91.7 L205.1 90.5 L206.4 89.4 L208.0 88.3 L209.9 87.3 L211.8 86.5 L213.7 85.6 L215.6 84.8 L217.4 83.9 L219.3 83.0 L221.2 82.2 L223.4 81.3 L225.9 80.6 L228.6 79.9 L231.5 79.5 L234.5 79.3 L237.7 79.3 L240.7 79.6 L243.6 80.0 L246.3 80.6 L248.8 81.2 L251.1 81.9" />
            <path className="under" d="M36 139 C56 141 74 137 98 140" />
            <path className="check" d="M185 160 l5 6 l11 -15" />
          </svg>
          <span className="auth-sticky">{tr('Exam Friday!')}</span>
        </div>
        <ul className="auth-points">
          <li><IconPen width={18} height={18} /> {tr('Natural ink for Apple Pencil, stylus or mouse')}</li>
          <li><IconSync /> {tr('Works offline, syncs everywhere')}</li>
          <li><IconShare width={18} height={18} /> {tr('Share and write together, live')}</li>
        </ul>
      </div>
    </aside>
  )
}

const svg = { width: 18, height: 18, viewBox: '0 0 24 24', fill: 'none', stroke: 'currentColor', strokeWidth: 1.8, strokeLinecap: 'round' as const, strokeLinejoin: 'round' as const }
const IconArrowRight = () => (
  <svg {...svg}>
    <path d="M5 12h14M13 6l6 6-6 6" />
  </svg>
)
const IconSync = () => (
  <svg {...svg}>
    <path d="M20 11a8 8 0 00-14.3-4.9L4 8M4 4v4h4M4 13a8 8 0 0014.3 4.9L20 16m0 4v-4h-4" />
  </svg>
)
const IconMail = () => (
  <svg {...svg} width={26} height={26}>
    <rect x="3" y="5" width="18" height="14" rx="3" />
    <path d="M4 7l8 6 8-6" />
  </svg>
)
