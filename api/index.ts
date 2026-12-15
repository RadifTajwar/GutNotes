// Vercel serverless entry: every /api/* request is rewritten here (see vercel.json).
import { app } from '../server/app.js'

const handler = (req: Request) => app.fetch(req)
export const GET = handler
export const POST = handler
export const PATCH = handler
export const PUT = handler
export const DELETE = handler
