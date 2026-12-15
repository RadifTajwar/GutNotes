import { useEffect, useState } from 'react'
import { Modal } from './Modal'
import { autoBackupOn, backupNow, lastBackupAt, listBackups, restoreCloudBackup, setAutoBackup, type CloudBackup } from '../lib/cloudbackup'
import { storageConfigured } from '../lib/filesync'

const mb = (n: number) => `${(n / 1024 / 1024).toFixed(n < 1024 * 1024 ? 2 : 1)} MB`

export function CloudBackupsDialog({ onClose }: { onClose: () => void }) {
  const [list, setList] = useState<CloudBackup[] | null>(null)
  const [ready, setReady] = useState<boolean | null>(null)
  const [auto, setAuto] = useState(autoBackupOn)
  const [busy, setBusy] = useState('')
  const [msg, setMsg] = useState('')

  const load = () =>
    listBackups()
      .then(setList)
      .catch((e: Error) => (setList([]), setMsg(e.message)))
  useEffect(() => {
    void storageConfigured().then((ok) => {
      setReady(ok)
      if (ok) void load()
    })
  }, [])

  const run = async (label: string, fn: () => Promise<string>) => {
    setBusy(label)
    setMsg('')
    try {
      setMsg(await fn())
      await load()
    } catch (e) {
      setMsg((e as Error).message)
    } finally {
      setBusy('')
    }
  }

  return (
    <Modal title="Cloud backups" onClose={onClose} footer={<button className="btn" onClick={onClose}>Close</button>}>
      {ready === false ? (
        <p>Cloud storage isn't set up on this server yet, so backups stay on your device. Use “Back up everything” to save a file instead.</p>
      ) : (
        <>
          <label className="opt-check">
            <input type="checkbox" checked={auto} onChange={(e) => (setAuto(e.target.checked), setAutoBackup(e.target.checked))} />
            Back up my whole library automatically once a day
          </label>
          <p className="muted" style={{ margin: '4px 0 12px' }}>
            The newest 7 backups are kept. {lastBackupAt() ? `Last backup from this device: ${new Date(lastBackupAt()).toLocaleString()}.` : ''}
          </p>
          <button className="btn primary" disabled={!!busy} onClick={() => void run('Backing up…', async () => (await backupNow(), 'Backed up.'))}>
            {busy === 'Backing up…' ? busy : 'Back up now'}
          </button>
          <div className="backup-list">
            {list === null ? (
              <p className="muted">Loading…</p>
            ) : !list.length ? (
              <p className="muted">No cloud backups yet.</p>
            ) : (
              list.map((b) => (
                <div key={b.key} className="backup-row">
                  <span>
                    {new Date(b.createdAt).toLocaleString()} <span className="muted">· {mb(b.size)}</span>
                  </span>
                  <button
                    className="btn small"
                    disabled={!!busy}
                    onClick={() => void run('Restoring…', async () => `Restored ${await restoreCloudBackup(b.key)} notebooks as copies.`)}
                  >
                    Restore
                  </button>
                </div>
              ))
            )}
          </div>
          <p className="muted">Restoring adds the backed-up notebooks as copies, so nothing you have now is overwritten.</p>
        </>
      )}
      {busy && busy !== 'Backing up…' && <p className="muted">{busy}</p>}
      {msg && <p className={/fail|error|full|not/i.test(msg) ? 'error-text' : 'muted'}>{msg}</p>}
    </Modal>
  )
}
