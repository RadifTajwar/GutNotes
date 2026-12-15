# Email to GutNotes

Lets each account mail files to a private address such as `k7m2…@in.example.com`.
Every attachment (PDF, Word, PowerPoint, image, `.gutnotes` backup) becomes a notebook.
An email with no attachments becomes a notebook with the email's text.

All of this runs on Cloudflare's free plan. You need a domain whose DNS is on Cloudflare.

1. In the Cloudflare dashboard, open your domain → **Email** → **Email Routing** and turn it on.
   Use a subdomain such as `in.example.com` if the main domain already receives mail.
2. Deploy this worker:
   ```sh
   cd email-worker
   npm install
   # edit wrangler.toml: bucket_name (same as R2_BUCKET) and APP_ORIGIN (your Vercel URL)
   npx wrangler secret put INBOUND_SECRET   # paste a long random string, e.g. openssl rand -base64 48
   npx wrangler deploy
   ```
3. In **Email Routing → Routing rules**, set the **catch-all** rule to *Send to a Worker* → `gutnotes-email-in`.
4. In Vercel, add the environment variables `INBOUND_DOMAIN=in.example.com` and the same `INBOUND_SECRET`, then redeploy.

Each user finds their address under the account menu → **Email to GutNotes…**, and can make a new one if it leaks.
