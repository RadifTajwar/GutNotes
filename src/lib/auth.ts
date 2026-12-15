import { useSyncExternalStore } from 'react'
import { api, ApiError } from './api'
import { getMeta, setMeta, wipeLocal } from './db'
import { startSync, stopSync, syncNow } from './sync'

export interface User {
  id: string
  email: string
  name: string | null
}

export type AuthState = { status: 'loading' } | { status: 'signedOut' } | { status: 'signedIn'; user: User }

const CACHE = 'gutnotes.user'
let state: AuthState = { status: 'loading' }
const subs = new Set<() => void>()
const set = (s: AuthState) => {
  state = s
  subs.forEach((f) => f())
}

export function useAuth() {
  return useSyncExternalStore(
    (f) => {
      subs.add(f)
      return () => void subs.delete(f)
    },
    () => state,
  )
}

const cached = (): User | null => {
  try {
    return JSON.parse(localStorage.getItem(CACHE) ?? 'null')
  } catch {
    return null
  }
}

/** Local notebooks belong to one account; switching accounts clears them first. */
async function claimDevice(user: User) {
  const owner = await getMeta<string>('owner')
  if (owner && owner !== user.id) await wipeLocal()
  await setMeta('owner', user.id)
}

async function enter(user: User) {
  localStorage.setItem(CACHE, JSON.stringify(user))
  await claimDevice(user)
  set({ status: 'signedIn', user })
  startSync(() => void signOutLocally())
}

/** Called once at startup. Works offline if the user signed in before. */
let initialised = false
export async function initAuth() {
  if (initialised) return
  initialised = true
  try {
    const { user } = await api<{ user: User | null }>('/auth/me')
    if (user) await enter(user)
    else await signOutLocally()
  } catch (e) {
    const c = cached()
    if (e instanceof ApiError && e.status === 0 && c) await enter(c)
    else set({ status: 'signedOut' })
  }
}

export async function requestCode(email: string) {
  return api<{ ok: true; resendAfter: number }>('/auth/otp/request', { method: 'POST', body: { email } })
}

export async function verifyCode(email: string, code: string, name?: string) {
  const { user } = await api<{ user: User; created: boolean }>('/auth/otp/verify', {
    method: 'POST',
    body: { email, code, name: name || undefined },
  })
  await enter(user)
}

/**
 * Session gone (expired or revoked): show the sign-in screen but keep local
 * notes, so unsynced work isn't lost if the same person signs back in.
 */
async function signOutLocally() {
  stopSync()
  localStorage.removeItem(CACHE)
  set({ status: 'signedOut' })
}

/** Sign out on this device: upload what's left, then clear local notes. */
export async function signOut(everywhere = false) {
  await syncNow().catch(() => {})
  await api(everywhere ? '/auth/logout-all' : '/auth/logout', { method: 'POST' }).catch(() => {})
  stopSync()
  await wipeLocal()
  localStorage.removeItem(CACHE)
  set({ status: 'signedOut' })
}

export async function deleteAccount() {
  await api('/auth/me', { method: 'DELETE' })
  stopSync()
  await wipeLocal()
  localStorage.removeItem(CACHE)
  set({ status: 'signedOut' })
}
