import { zValidator } from '@hono/zod-validator'
import type { ZodType } from 'zod'

/** Validate a JSON body; answers 400 with a short message on bad input. */
export const json = <T extends ZodType>(schema: T) =>
  zValidator('json', schema, (r, c) => {
    if (!r.success) return c.json({ error: 'Invalid request', issues: r.error.issues.map((i) => i.message) }, 400)
  })

export const query = <T extends ZodType>(schema: T) =>
  zValidator('query', schema, (r, c) => {
    if (!r.success) return c.json({ error: 'Invalid request' }, 400)
  })
