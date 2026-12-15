import { useEffect, useRef, useState, type FormEvent } from 'react'
import { t as tr } from '../lib/i18n'
import { requestCode, verifyCode } from '../lib/auth'
import { Logo } from '../components/Icons'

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

  return (
    <div className="auth">
      <div className="auth-card">
        <div className="auth-brand">
          <Logo />
          <span>{tr('GutNotes')}</span>
        </div>

        {step === 'email' ? (
          <form onSubmit={send}>
            <div className="auth-tabs" role="tablist">
              <button type="button" role="tab" aria-selected={mode === 'signin'} className={mode === 'signin' ? 'on' : ''} onClick={() => setMode('signin')}>
                {tr('Sign in')}
              </button>
              <button type="button" role="tab" aria-selected={mode === 'signup'} className={mode === 'signup' ? 'on' : ''} onClick={() => setMode('signup')}>
                {tr('Create account')}
              </button>
            </div>
            <p className="auth-lead">
              {mode === 'signin'
                ? tr('Enter your email and we’ll send you a 6-digit code. No password needed.')
                : tr('Your notebooks will sync across all your devices.')}
            </p>
            {mode === 'signup' && (
              <label className="field">
                <span>{tr('Name')}</span>
                <input value={name} onChange={(e) => setName(e.target.value)} autoComplete="name" maxLength={80} required />
              </label>
            )}
            <label className="field">
              <span>{tr('Email')}</span>
              <input
                type="email"
                value={email}
                onChange={(e) => setEmail(e.target.value)}
                autoComplete="email"
                inputMode="email"
                required
                autoFocus
              />
            </label>
            {error && <p className="auth-error">{error}</p>}
            <button className="btn primary block" disabled={busy}>
              {busy ? tr('Sending…') : tr('Email me a code')}
            </button>
          </form>
        ) : (
          <form
            onSubmit={(e) => {
              e.preventDefault()
              verify()
            }}
          >
            <p className="auth-lead">
              We sent a code to <strong>{email.trim()}</strong>. It expires in 10 minutes.
            </p>
            <label className="field">
              <span>6-digit code</span>
              <input
                ref={codeRef}
                className="otp"
                value={code}
                inputMode="numeric"
                autoComplete="one-time-code"
                maxLength={6}
                onChange={(e) => {
                  const v = e.target.value.replace(/\D/g, '').slice(0, 6)
                  setCode(v)
                  if (v.length === 6) verify(v)
                }}
              />
            </label>
            {error && <p className="auth-error">{error}</p>}
            <button className="btn primary block" disabled={busy || code.length !== 6}>
              {busy ? tr('Checking…') : tr('Continue')}
            </button>
            <div className="auth-links">
              <button type="button" onClick={() => setStep('email')}>
                {tr('Use a different email')}
              </button>
              <button type="button" disabled={wait > 0 || busy} onClick={() => send()}>
                {wait > 0 ? tr('Resend in {n}s', { n: wait }) : tr('Resend code')}
              </button>
            </div>
          </form>
        )}
      </div>
    </div>
  )
}
