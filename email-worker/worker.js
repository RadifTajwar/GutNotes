// GutNotes email-in: a Cloudflare Email Worker (free plan).
// Mail to <token>@<your inbound domain> lands here. Attachments are saved to
// the same R2 bucket the app uses, then the API is told about them.
// Setup steps are in email-worker/README.md.
import PostalMime from 'postal-mime'

const MAX_BYTES = 25 * 1024 * 1024
const ALLOWED = /\.(pdf|docx|pptx|png|jpe?g|webp|gutnotes)$/i

export default {
  async email(message, env) {
    const token = message.to.split('@')[0].toLowerCase().replace(/[^a-z0-9]/g, '')
    if (!token) return message.setReject('Unknown address')
    const mail = await PostalMime.parse(message.raw)
    const files = []
    for (const a of mail.attachments ?? []) {
      const name = (a.filename || 'attachment').replace(/[^\w .()-]+/g, '_').slice(0, 120)
      const size = a.content.byteLength ?? a.content.length
      if (!ALLOWED.test(name) || size > MAX_BYTES || files.length >= 10) continue
      const key = `inbox/${token}/${crypto.randomUUID()}-${name}`
      await env.BUCKET.put(key, a.content, { httpMetadata: { contentType: a.mimeType || 'application/octet-stream' } })
      files.push({ key, filename: name, contentType: a.mimeType || 'application/octet-stream', size })
    }
    const res = await fetch(`${env.APP_ORIGIN}/api/inbox/deliver`, {
      method: 'POST',
      headers: { 'content-type': 'application/json', 'x-gutnotes': '1', 'x-inbound-secret': env.INBOUND_SECRET },
      body: JSON.stringify({ token, from: mail.from?.address, subject: mail.subject, text: (mail.text || '').slice(0, 100000), files }),
    })
    if (res.status === 404) {
      for (const f of files) await env.BUCKET.delete(f.key)
      return message.setReject('Unknown address')
    }
    if (!res.ok) throw new Error(`GutNotes API answered ${res.status}`)
  },
}
