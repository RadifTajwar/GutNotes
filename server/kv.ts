import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { dirname } from 'node:path'
import { Redis } from '@upstash/redis'
import { env } from './env.js'

/** The small slice of Redis the API needs. */
export interface KV {
  get<T>(key: string): Promise<T | null>
  set(key: string, value: unknown, ttlSeconds: number): Promise<void>
  del(...keys: string[]): Promise<void>
  /** Increment a counter, starting its TTL on first use. Returns the new value. */
  incr(key: string, ttlSeconds: number): Promise<number>
  expire(key: string, ttlSeconds: number): Promise<void>
  sadd(key: string, member: string): Promise<void>
  srem(key: string, member: string): Promise<void>
  smembers(key: string): Promise<string[]>
}

function upstash(): KV {
  const r = new Redis({ url: env.UPSTASH_REDIS_REST_URL!, token: env.UPSTASH_REDIS_REST_TOKEN! })
  return {
    get: (k) => r.get(k),
    set: async (k, v, ttl) => void (await r.set(k, v, { ex: ttl })),
    del: async (...k) => void (k.length && (await r.del(...k))),
    incr: async (k, ttl) => {
      const [n] = await r.pipeline().incr(k).expire(k, ttl, 'NX').exec<[number, number]>()
      return n
    },
    expire: async (k, ttl) => void (await r.expire(k, ttl)),
    sadd: async (k, m) => void (await r.sadd(k, m)),
    srem: async (k, m) => void (await r.srem(k, m)),
    smembers: (k) => r.smembers(k),
  }
}

/**
 * In-process stand-in for local development and tests. When `file` is given,
 * the data is saved there so sessions and codes survive dev-server restarts.
 */
export function memoryKV(file?: string): KV {
  type Entry = { v: unknown; exp: number }
  const m = new Map<string, Entry>()
  if (file && existsSync(file)) {
    try {
      const saved = JSON.parse(readFileSync(file, 'utf8')) as [string, { v: unknown; exp: number | null; set?: boolean }][]
      for (const [k, e] of saved) m.set(k, { v: e.set ? new Set(e.v as string[]) : e.v, exp: e.exp ?? Infinity })
    } catch {
      // A corrupt dev store just starts empty.
    }
  }
  const save = () => {
    if (!file) return
    const out = [...m].map(([k, e]) => [
      k,
      e.v instanceof Set ? { v: [...e.v], exp: e.exp === Infinity ? null : e.exp, set: true } : { v: e.v, exp: e.exp === Infinity ? null : e.exp },
    ])
    mkdirSync(dirname(file), { recursive: true })
    writeFileSync(file, JSON.stringify(out))
  }
  const live = (k: string) => {
    const e = m.get(k)
    if (e && e.exp < Date.now()) m.delete(k)
    return m.get(k)
  }
  const setSet = (k: string) => {
    const e = live(k)
    if (e) return e.v as Set<string>
    const s = new Set<string>()
    m.set(k, { v: s, exp: Infinity })
    return s
  }
  return {
    get: async <T,>(k: string) => (live(k)?.v as T) ?? null,
    set: async (k, v, ttl) => {
      m.set(k, { v: structuredClone(v), exp: Date.now() + ttl * 1000 })
      save()
    },
    del: async (...k) => {
      k.forEach((x) => m.delete(x))
      save()
    },
    incr: async (k, ttl) => {
      const e = live(k)
      const n = ((e?.v as number) ?? 0) + 1
      m.set(k, { v: n, exp: e?.exp ?? Date.now() + ttl * 1000 })
      save()
      return n
    },
    expire: async (k, ttl) => {
      const e = live(k)
      if (e) e.exp = Date.now() + ttl * 1000
      save()
    },
    sadd: async (k, v) => {
      setSet(k).add(v)
      save()
    },
    srem: async (k, v) => {
      setSet(k).delete(v)
      save()
    },
    smembers: async (k) => [...setSet(k)],
  }
}

let instance: KV | null = null
export function kv(): KV {
  if (!instance) instance = env.UPSTASH_REDIS_REST_URL ? upstash() : memoryKV(process.env.KV_FILE || undefined)
  return instance
}
export function setKV(k: KV) {
  instance = k
}
