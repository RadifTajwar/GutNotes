/** Thin fetch wrapper for the GutNotes API. */
export class ApiError extends Error {
  status: number
  /** The share link needs its passcode first. */
  needPasscode: boolean
  constructor(status: number, message: string, needPasscode = false) {
    super(message)
    this.status = status
    this.needPasscode = needPasscode
  }
}

/**
 * The key a share link's passcode unlocked, sent with every request while
 * that shared notebook is open. Kept for this browser tab only.
 */
let shareUnlock = ''
const unlockKey = (token: string) => `gutnotes.unlock.${token}`
export function activateShareUnlock(token: string | null) {
  shareUnlock = (token && sessionStorage.getItem(unlockKey(token))) || ''
}
export function saveShareUnlock(token: string, key: string) {
  sessionStorage.setItem(unlockKey(token), key)
  shareUnlock = key
}

export async function api<T>(path: string, init: { method?: string; body?: unknown } = {}): Promise<T> {
  let res: Response
  try {
    res = await fetch(`/api${path}`, {
      method: init.method ?? 'GET',
      credentials: 'same-origin',
      headers: {
        // Required by the server's CSRF check.
        'X-GutNotes': '1',
        ...(init.body === undefined ? {} : { 'Content-Type': 'application/json' }),
        ...(shareUnlock ? { 'X-Share-Unlock': shareUnlock } : {}),
      },
      body: init.body === undefined ? undefined : JSON.stringify(init.body),
    })
  } catch {
    throw new ApiError(0, 'You appear to be offline.')
  }
  const data = await res.json().catch(() => ({}))
  if (!res.ok) {
    const d = data as { error?: string; needPasscode?: boolean }
    throw new ApiError(res.status, d.error ?? `Request failed (${res.status})`, !!d.needPasscode)
  }
  return data as T
}
