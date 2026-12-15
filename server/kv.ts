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

/** In-process stand-in for local development and tests. */
export function memoryKV(): KV {
  const m = new Map<string, { v: unknown; exp: number }>()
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
    set: async (k, v, ttl) => void m.set(k, { v: structuredClone(v), exp: Date.now() + ttl * 1000 }),
    del: async (...k) => k.forEach((x) => m.delete(x)),
    incr: async (k, ttl) => {
      const e = live(k)
      const n = ((e?.v as number) ?? 0) + 1
      m.set(k, { v: n, exp: e?.exp ?? Date.now() + ttl * 1000 })
      return n
    },
    expire: async (k, ttl) => {
      const e = live(k)
      if (e) e.exp = Date.now() + ttl * 1000
    },
    sadd: async (k, v) => void setSet(k).add(v),
    srem: async (k, v) => void setSet(k).delete(v),
    smembers: async (k) => [...setSet(k)],
  }
}

let instance: KV | null = null
export function kv(): KV {
  if (!instance) instance = env.UPSTASH_REDIS_REST_URL ? upstash() : memoryKV()
  return instance
}
export function setKV(k: KV) {
  instance = k
}
