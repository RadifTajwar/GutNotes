import type { Notebook } from './types'

const enc = new TextEncoder()
const b64 = (b: ArrayBuffer | Uint8Array) => btoa(String.fromCharCode(...new Uint8Array(b)))
const unb64 = (s: string) => Uint8Array.from(atob(s), (c) => c.charCodeAt(0))

async function derive(password: string, salt: Uint8Array) {
  const key = await crypto.subtle.importKey('raw', enc.encode(password), 'PBKDF2', false, ['deriveBits'])
  const bits = await crypto.subtle.deriveBits({ name: 'PBKDF2', hash: 'SHA-256', salt: salt as Uint8Array<ArrayBuffer>, iterations: 210_000 }, key, 256)
  return b64(bits)
}

export async function makeLock(password: string): Promise<NonNullable<Notebook['lock']>> {
  const salt = crypto.getRandomValues(new Uint8Array(16))
  return { salt: b64(salt), hash: await derive(password, salt) }
}

export async function checkLock(lock: NonNullable<Notebook['lock']>, password: string) {
  return (await derive(password, unb64(lock.salt))) === lock.hash
}

// Unlocked notebooks stay open until the tab closes.
const KEY = 'gutnotes.unlocked'
const unlocked = () => new Set<string>(JSON.parse(sessionStorage.getItem(KEY) ?? '[]'))
export const isUnlocked = (id: string) => unlocked().has(id)
export function markUnlocked(id: string, on = true) {
  const s = unlocked()
  if (on) s.add(id)
  else s.delete(id)
  sessionStorage.setItem(KEY, JSON.stringify([...s]))
}
