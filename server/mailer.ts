import { env } from './env.js'

export interface Mail {
  to: string
  subject: string
  text: string
  html: string
}

/** Sent mail, kept only for the console provider so tests can read codes. */
export const outbox: Mail[] = []

export async function sendMail(mail: Mail) {
  switch (env.EMAIL_PROVIDER) {
    case 'smtp': {
      const { createTransport } = await import('nodemailer')
      const t = createTransport({
        host: env.SMTP_HOST,
        port: env.SMTP_PORT,
        secure: env.SMTP_PORT === 465,
        auth: { user: env.SMTP_USER, pass: env.SMTP_PASS },
      })
      await t.sendMail({ from: env.EMAIL_FROM, ...mail })
      return
    }
    case 'resend': {
      const res = await fetch('https://api.resend.com/emails', {
        method: 'POST',
        headers: { Authorization: `Bearer ${env.RESEND_API_KEY}`, 'Content-Type': 'application/json' },
        body: JSON.stringify({ from: env.EMAIL_FROM, ...mail }),
      })
      if (!res.ok) throw new Error(`Resend failed: ${res.status} ${await res.text()}`)
      return
    }
    default:
      outbox.push(mail)
      if (process.env.NODE_ENV !== 'test') console.log(`[mail] to ${mail.to}: ${mail.subject}\n${mail.text}`)
  }
}

export function otpMail(to: string, code: string): Mail {
  const subject = `${code} is your GutNotes code`
  const text = `Your GutNotes sign-in code is ${code}.\n\nIt expires in 10 minutes. If you didn't ask for it, you can ignore this email.`
  const html = `<div style="font-family:system-ui,sans-serif;max-width:420px;margin:auto;padding:24px;color:#22252b">
  <h2 style="margin:0 0 12px">Your GutNotes code</h2>
  <p style="margin:0 0 16px">Enter this code to sign in. It expires in 10 minutes.</p>
  <div style="font-size:32px;font-weight:800;letter-spacing:8px;background:#f4f1ea;border-radius:12px;padding:16px;text-align:center">${code}</div>
  <p style="color:#6c7079;font-size:13px;margin-top:16px">If you didn't ask for this code, you can ignore this email.</p>
</div>`
  return { to, subject, text, html }
}
