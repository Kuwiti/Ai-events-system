# AI Club Events System

An Arabic and English web application for student event registration, email verification, QR tickets, staffed entry and exit, walk-ins, attendance exports and certificate delivery.

This snapshot uses a fictional event, a generic mark and substitute Noto Bold fonts. The application is licensed under the [MIT License](LICENSE). Font terms are included under `assets/fonts`.

## Try it locally

Use Node.js 22 or newer, npm, and Chrome or Chromium for PDF rendering. Run as a regular user in a clean directory without production configuration.

```sh
npm ci --ignore-scripts
npm run local
```

Open [the local site](http://127.0.0.1:3000). The launcher starts embedded PostgreSQL, applies migrations, and prints generated staff credentials. Keep terminal output private. Local keys and records persist in `.local/`. Stop with Ctrl+C.

| Path | Purpose |
| --- | --- |
| /staff | Sign in with the local account |
| /admin | Configure the sample draft and attendance rules |
| /events/sample-event | Register after opening the event |
| /local-mail | Read captured verification messages as the local administrator |
| /desk | Check tickets and confirm attendance |

Use a fictional address such as `student@example.test`. Registration and attendance are separate. Check the event’s entry and exit policy before approving certificates.

## Verification

```sh
npm test
npm run check
npm run build
npm run test:local
```

The last command starts a temporary database and the built app on loopback. It checks the sample draft and access restrictions. These are new smoke tests. They do not cover email delivery, scanning hardware or PDF layout.

## Architecture and isolated staging

Automatic Vercel Git deployments are disabled in `vercel.json`. Keep this setting when publishing changes. Use a separate staging project for manual deployments.

Next.js and React serve the interface. The API under `app/api` calls server modules under `lib`. PostgreSQL migrations live in `db`. Supabase provides hosted authentication and private object storage. Use a new staging project with synthetic data.

1. Use `.env.example` as a key inventory. Set a separate HTTPS origin and generate independent APP_SECRET and CRON_SECRET values with two runs of `openssl rand -hex 32`. Keep the application key stable for encrypted jobs and QR credentials.
2. Use a fresh database. Run `npm run db:migrate` with the migration connection set in a private administrative environment. Grant a separate runtime login membership in club_runtime. Only use that login for DATABASE_URL. Keep migration credentials out of the web runtime.
3. Configure Supabase Auth, disable public staff signup and use a private club-private storage bucket. Set CLUB_OWNER_EMAIL to a verified mailbox under your control. Provision the confirmed account with `npm run staff:invite -- admin <user-uuid>`. Keep service keys server-side.
4. Configure Brevo or Resend with a verified sender. For Resend configure the signed webhook at /api/mail-webhook. Review scripts/worker-cron.mjs before scheduling any jobs. Use a controlled inbox and preview both Arabic and English certificates before sending.

Never point this snapshot at an existing event database. Its seed migrations differ from the original deployment.

Read [Contributing](CONTRIBUTING.md) and [Security](SECURITY.md) before sharing changes.
