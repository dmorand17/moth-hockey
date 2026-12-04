# Email / SMTP

This guide covers the two kinds of email the app sends: sign-in emails from Supabase Auth, and the "new signup" email to an admin. Read it to set up email for staging or prod, or to fix the "Email rate limit exceeded" error.

Locally you need none of this. The local stack sends every email to Mailpit (http://127.0.0.1:54324), which has no limit. See [`LOCAL-TESTING.md`](./LOCAL-TESTING.md).

| Email | Sent by | Configured in |
| --- | --- | --- |
| Sign-in and signup links | Supabase Auth | Supabase dashboard, per project |
| "New M.O.T.H signup" to an admin | The app (`app/api/hooks/new-user`) | Vercel env vars plus a Supabase Database Webhook |

## Fix "Email rate limit exceeded"

Supabase's built-in email service only sends a few emails an hour for the whole project. It isn't meant for production. Once a few people sign up or ask for sign-in links in the same hour, more sends fail with:

> Email rate limit exceeded

Every sign-in sends an email, so a burst of logins can hit the limit too. Prod (`fpvqzzkauhifixnzppwh`) is where this happens. Staging sees little traffic.

The fix is to send through your own SMTP provider, so its limits apply instead.

### 1. Pick a provider

Any provider that gives you an SMTP host, port, username and password works.

| Provider | Notes |
| --- | --- |
| Resend | Quickest to set up. Generous free tier. |
| Amazon SES | Cheapest at volume. Needs domain verification and a request to leave the SES sandbox. |
| Postmark | Strong deliverability for transactional email. |
| SendGrid | Widely supported. |

`.env.example` defaults `SMTP_HOST` to `smtp.hostinger.com`, for a Hostinger mailbox.

### 2. Verify your sending domain

In the provider, verify the domain you send from (for example `noreply@yourdomain`). Add the DNS records it gives you: SPF and DKIM, plus DMARC if offered. Mail from an unverified domain lands in spam or is rejected.

### 3. Turn on custom SMTP in Supabase

1. Open the Supabase dashboard for the project.
2. Go to **Authentication → Emails → SMTP Settings** and turn on **Custom SMTP**.
3. Fill in:

   | Field | Value |
   | --- | --- |
   | Sender email | Your verified address, such as `noreply@yourdomain` |
   | Sender name | `M.O.T.H Hockey` |
   | Host, Port | From the provider. Usually `465` (TLS) or `587` (STARTTLS). |
   | Username, Password | The provider's SMTP credentials or API key |

4. Save, then ask for a sign-in link from `/login` to test it.

### 4. Raise the email rate limit

Go to **Authentication → Rate Limits** and raise **Rate limit for sending emails**. With your own SMTP, the provider's limits are the real ceiling.

Staging and prod are set up separately. Repeat these steps for each project that needs it.

### Until SMTP is set up

- The built-in limit resets every hour. People can try again later.
- To let one person in right away, create them yourself: Supabase dashboard → **Authentication → Users → Add user**, and mark the email as confirmed. Then link them to their player on `/admin/players`.

## Set up the new-signup email

When someone signs up, the app emails an admin so they can link the new account to a roster player. This doesn't go through Supabase Auth. The app sends it over SMTP itself.

How it works:

1. Someone signs up, which adds a row to `auth.users`.
2. The `handle_new_auth_user` trigger (migration `0004_auth_roles.sql`) adds a `public.user_profiles` row with their email and name.
3. A Supabase Database Webhook on `INSERT` into `public.user_profiles` sends the new row to `/api/hooks/new-user`.
4. The route checks a shared secret, then emails `ADMIN_NOTIFY_EMAIL` with `nodemailer`. The email links to `/admin/players`.

The webhook watches `user_profiles`, not `auth.users`, because that row already carries the `email` and `full_name` the email needs.

### 1. Add the env vars in Vercel

Add these to each Vercel environment (Production, Preview) as server variables. Don't prefix them with `NEXT_PUBLIC_`. You can reuse the SMTP credentials from the Auth setup above.

| Variable | Value |
| --- | --- |
| `NEW_USER_WEBHOOK_SECRET` | A random string. The webhook sends the same value. |
| `ADMIN_NOTIFY_EMAIL` | Who gets the "new signup" email |
| `SMTP_HOST` | The provider's SMTP host |
| `SMTP_PORT` | `465` for TLS (the default) or `587` for STARTTLS |
| `SMTP_USER`, `SMTP_PASS` | The provider's SMTP credentials |
| `SMTP_FROM` | Your verified From address. Defaults to `SMTP_USER`. |

To add one from the terminal:

```bash
just vercel-env NEW_USER_WEBHOOK_SECRET prod
```

### 2. Create the Database Webhook

The webhook is set up in the dashboard, per project, not in a migration. It holds the secret, which must stay out of git, and its URL differs between staging and prod.

1. Open **Integrations → Webhooks → Create a new hook** (`https://supabase.com/dashboard/project/<project-ref>/integrations/webhooks/overview`).
2. Fill in:

   | Field | Value |
   | --- | --- |
   | Table | `public.user_profiles` |
   | Events | `INSERT` only |
   | Type | HTTP Request, method `POST` |
   | URL | `https://<your-domain>/api/hooks/new-user` |
   | HTTP Headers | `x-webhook-secret` set to the value of `NEW_USER_WEBHOOK_SECRET` |

Webhooks need the `pg_net` extension. If the option is missing or the hook never fires, turn on `pg_net` under **Database → Extensions**.

### 3. Test it

Create a user: sign up at `/signup`, or use **Authentication → Users → Add user** in the dashboard. The admin address should get a "New M.O.T.H signup" email.

If it doesn't arrive, check the webhook's delivery log in Supabase and the function logs in Vercel. The route returns:

| Status | Meaning |
| --- | --- |
| `401` | The secret is missing or doesn't match. |
| `500 email_not_configured` | `SMTP_HOST`, `SMTP_USER`, `SMTP_PASS` or `ADMIN_NOTIFY_EMAIL` is unset. |
| `502 send_failed` | The SMTP server rejected the email. Check host, port and credentials. |

The webhook isn't set up on the local stack, so test this on staging.

## Keep secrets safe

- The publishable key is safe to share.
- The SMTP password and the Supabase secret key are not. Keep them in the Supabase and Vercel dashboards. Never put them in `NEXT_PUBLIC_*` variables or in git.
