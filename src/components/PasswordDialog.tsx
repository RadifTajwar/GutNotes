import { useState } from 'react'
import { Modal } from './Modal'

/** Asks for a password; onSubmit returns false when it's wrong. */
export function PasswordDialog(props: {
  title: string
  action: string
  note?: string
  confirm?: boolean
  onClose?: () => void
  onSubmit: (pw: string) => Promise<boolean>
}) {
  const [pw, setPw] = useState('')
  const [pw2, setPw2] = useState('')
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)
  const ok = pw.length >= 4 && (!props.confirm || pw === pw2)
  const submit = async () => {
    if (!ok || busy) return
    setBusy(true)
    const good = await props.onSubmit(pw)
    setBusy(false)
    if (!good) setError('That password is not right.')
  }
  return (
    <Modal
      title={props.title}
      onClose={props.onClose ?? (() => {})}
      footer={
        <>
          {props.onClose && (
            <button className="btn" onClick={props.onClose}>
              Cancel
            </button>
          )}
          <button className="btn primary" disabled={!ok || busy} onClick={() => void submit()}>
            {props.action}
          </button>
        </>
      }
    >
      {props.note && <p style={{ marginBottom: 12 }}>{props.note}</p>}
      <label className="field">
        <span>Password</span>
        <input className="text-input" type="password" autoFocus value={pw} onChange={(e) => (setPw(e.target.value), setError(''))} onKeyDown={(e) => e.key === 'Enter' && void submit()} />
      </label>
      {props.confirm && (
        <label className="field">
          <span>Repeat password</span>
          <input className="text-input" type="password" value={pw2} onChange={(e) => setPw2(e.target.value)} onKeyDown={(e) => e.key === 'Enter' && void submit()} />
        </label>
      )}
      {props.confirm && pw.length > 0 && pw.length < 4 && <p className="muted">Use at least 4 characters.</p>}
      {error && <p className="error-text">{error}</p>}
    </Modal>
  )
}

