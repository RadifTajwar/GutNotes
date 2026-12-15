import { useEffect, useState } from 'react'
import { Modal } from './Modal'
import { checkInbox, inboxAddress, rotateInboxAddress } from '../lib/emailin'

/** Shows the account's private email-in address. */
export function EmailInDialog({ onClose }: { onClose: () => void }) {
  const [state, setState] = useState<{ enabled: boolean; address: string | null } | null>(null)
  const [msg, setMsg] = useState('')
  const [copied, setCopied] = useState(false)
  useEffect(() => {
    inboxAddress()
      .then(setState)
      .catch((e: Error) => setMsg(e.message))
  }, [])
  return (
    <Modal title="Email to GutNotes" onClose={onClose} footer={<button className="btn" onClick={onClose}>Done</button>}>
      {!state ? (
        <p className="muted">{msg || 'Loading…'}</p>
      ) : !state.enabled ? (
        <p>Email-in isn't set up on this server yet.</p>
      ) : (
        <>
          <p style={{ marginBottom: 10 }}>
            Send or forward PDFs, Word or PowerPoint files, images or plain notes to this address. Each attachment becomes a new notebook in your
            library. Keep the address private: anyone who has it can send you files.
          </p>
          <div className="share-link">
            <input className="text-input" readOnly aria-label="Email-in address" value={state.address ?? ''} onFocus={(e) => e.target.select()} />
            <button
              className="btn primary"
              onClick={async () => {
                await navigator.clipboard?.writeText(state.address ?? '').catch(() => {})
                setCopied(true)
                setTimeout(() => setCopied(false), 1500)
              }}
            >
              {copied ? 'Copied' : 'Copy'}
            </button>
          </div>
          <div style={{ display: 'flex', gap: 8, marginTop: 10 }}>
            <button className="btn" onClick={async () => setMsg(`${await checkInbox(true)} new notebook(s) from email.`)}>
              Check now
            </button>
            <button
              className="btn"
              onClick={async () => {
                setState(await rotateInboxAddress())
                setMsg('New address made. Mail to the old one is now ignored.')
              }}
            >
              New address
            </button>
          </div>
        </>
      )}
      {msg && state && <p className="muted" style={{ marginTop: 8 }}>{msg}</p>}
    </Modal>
  )
}
