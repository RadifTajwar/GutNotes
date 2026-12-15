import { useEffect, useState } from 'react'
import { Modal } from './Modal'
import { api } from '../lib/api'
import { syncNow } from '../lib/sync'
import { t as tr } from '../lib/i18n'

interface Key {
  id: string
  name: string
  canWrite: boolean
  createdAt: string
  lastUsedAt: string | null
}
interface Made {
  key: string
  endpoint: string
  urlWithKey: string
}

function Copy({ value, label }: { value: string; label: string }) {
  const [copied, setCopied] = useState(false)
  return (
    <div className="share-link">
      <input className="text-input" readOnly aria-label={label} value={value} onFocus={(e) => e.target.select()} />
      <button
        className="btn primary"
        onClick={async () => {
          await navigator.clipboard?.writeText(value).catch(() => {})
          setCopied(true)
          setTimeout(() => setCopied(false), 1500)
        }}
      >
        {copied ? tr('Copied') : tr('Copy')}
      </button>
    </div>
  )
}

/**
 * Personal access keys that let AI assistants (Claude, ChatGPT and other MCP
 * apps) read, search and add to the user's synced notes.
 */
export function AssistantDialog({ onClose }: { onClose: () => void }) {
  const [keys, setKeys] = useState<Key[] | null>(null)
  const [name, setName] = useState('Claude')
  const [canWrite, setCanWrite] = useState(true)
  const [made, setMade] = useState<Made | null>(null)
  const [msg, setMsg] = useState('')

  const load = () =>
    api<{ keys: Key[] }>('/connect-keys')
      .then((r) => setKeys(r.keys))
      .catch((e: Error) => setMsg(e.message))
  useEffect(() => {
    load()
    // Assistants only see synced notes, so send local changes up first.
    syncNow()
  }, [])

  const create = async () => {
    setMsg('')
    try {
      setMade(await api<Made>('/connect-keys', { method: 'POST', body: { name: name.trim() || 'Assistant', canWrite } }))
      await load()
    } catch (e) {
      setMsg((e as Error).message)
    }
  }
  const remove = async (k: Key) => {
    if (!confirm(tr('Remove this key? Apps using it lose access at once.'))) return
    await api(`/connect-keys/${k.id}`, { method: 'DELETE' }).catch((e: Error) => setMsg(e.message))
    await load()
  }

  return (
    <Modal title="AI assistant connector" onClose={onClose} footer={<button className="btn" onClick={onClose}>{tr('Done')}</button>}>
      <p className="muted" style={{ marginBottom: 10 }}>
        {tr('Let Claude, ChatGPT or another assistant that supports MCP connectors list, read and search your synced notes, create text documents and add typed pages. Handwriting is readable once GutNotes has recognised it. Locked notebooks stay private.')}
      </p>

      {made ? (
        <div className="ac-made">
          <p>
            <strong>{tr('Copy this now. It won’t be shown again.')}</strong>
          </p>
          <h4>{tr('Claude or ChatGPT (connector URL)')}</h4>
          <p className="muted">{tr('Claude: Settings, Connectors, Add custom connector. ChatGPT: Settings, Apps and connectors, Create (developer mode). Paste this URL; it contains the key, so keep it private.')}</p>
          <Copy value={made.urlWithKey} label="Connector URL" />
          <h4>{tr('Claude Code and apps that take a header')}</h4>
          <Copy value={`claude mcp add --transport http gutnotes ${made.endpoint} --header "Authorization: Bearer ${made.key}"`} label="Claude Code command" />
          <button className="btn" style={{ marginTop: 10 }} onClick={() => setMade(null)}>
            {tr('Done copying')}
          </button>
        </div>
      ) : (
        <div className="ac-new">
          <input className="text-input" aria-label={tr('Key name')} placeholder={tr('Key name')} value={name} maxLength={60} onChange={(e) => setName(e.target.value)} />
          <label className="ac-write">
            <input type="checkbox" checked={!canWrite} onChange={(e) => setCanWrite(!e.target.checked)} /> {tr('Read only')}
          </label>
          <button className="btn primary" onClick={create}>
            {tr('Make a key')}
          </button>
        </div>
      )}

      {keys && keys.length > 0 && (
        <ul className="ac-keys">
          {keys.map((k) => (
            <li key={k.id}>
              <div>
                <strong>{k.name}</strong>
                <span className="muted">
                  {k.canWrite ? tr('Read and write') : tr('Read only')} ·{' '}
                  {k.lastUsedAt ? `${tr('last used')} ${new Date(k.lastUsedAt).toLocaleDateString()}` : tr('never used')}
                </span>
              </div>
              <button className="btn danger" onClick={() => remove(k)}>
                {tr('Remove')}
              </button>
            </li>
          ))}
        </ul>
      )}
      {msg && <p className="error-text" style={{ marginTop: 8 }}>{msg}</p>}
    </Modal>
  )
}
