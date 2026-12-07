# GlobalPartners — Node.js / Next.js edition

Windows 11 development, no Docker, WSL, Python runtime or local database needed. The application is Next.js App Router + React + Node.js route handlers, PostgreSQL via `pg`, Nodemailer SMTP and Monaco. The participant language is Python; participant code is sent only to an external isolated Judge0-compatible service. **This is a development release, not a production security certification.**

## 1. Prerequisites

- Install a supported Node.js 22 or 24 LTS release from https://nodejs.org/ (includes npm). Internet access is required for npm and the editor CDN.
- Create an online PostgreSQL database, e.g. Neon or Supabase. For Supabase, use a direct connection or a session pooler that your network can reach. Use the provider's TLS connection string. Create a dedicated database/role; do not reuse the old local SQLite database or expose the database password to clients. The project does not create a cloud account or pay for hosting.
- Create/activate the mailbox `contract@globalpartners.business`, or authorize that exact sender in your SMTP provider. Ensure your provider permits that From address, and configure SPF, DKIM and DMARC for deliverability. The support destination is separately `contact@globalpartners.business`.
- Provision a trusted private or managed Judge0-compatible HTTPS endpoint supporting Python 3, base64 submissions and polling. This is optional for account and draft testing but mandatory for Run/Submit. Disable networking at the judge itself; enforce CPU, memory, wall-time, process, filesystem and output limits at the service, irrespective of user code. Do not use a public demo endpoint for confidential code. Your Windows host never executes participant Python.

## 2. Set up on Windows 11

1. Extract the ZIP to a folder such as `C:\Projects\globalpartners-node`.
2. Double-click `setup.bat`. It runs `npm install` and copies `.env.example` to `.env` if needed. Alternatively run `npm install` in PowerShell or cmd.
3. Edit `.env` in a text editor. Fill in:

```dotenv
DATABASE_URL=postgresql://USERNAME:PASSWORD@HOST/DATABASE?sslmode=require
APP_ORIGIN=http://localhost:3000
APP_SECRET=REPLACE_WITH_RANDOM_SECRET
SMTP_HOST=YOUR_PROVIDER_SMTP_HOST
SMTP_PORT=465
SMTP_SECURE=true
SMTP_USER=contract@globalpartners.business
SMTP_PASS=YOUR_MAILBOX_PASSWORD_OR_APP_PASSWORD
SMTP_FROM=contract@globalpartners.business
SUPPORT_TO=contact@globalpartners.business
JUDGE_URL=https://YOUR_PRIVATE_JUDGE_ENDPOINT
JUDGE_TOKEN=YOUR_JUDGE_TOKEN
JUDGE_TOKEN_HEADER=X-Auth-Token
JUDGE_LANGUAGE_ID=71
```

Use the database provider's exact connection string and URL-encoded password, not these placeholders. For authenticated TLS SMTP on port 587 use `SMTP_SECURE=false` (STARTTLS required). Confirm your actual SMTP host and credentials with your provider. Generate APP_SECRET locally with:

```cmd
node -e "console.log(require('crypto').randomBytes(32).toString('hex'))"
```

Never commit or share `.env`. All credentials are server-side. No real email or database credentials are bundled.

4. Double-click `init-database.bat` or run `npm run db:init`. It creates all required tables in the hosted database. Use a migration-capable database role for initialization; use a restricted application role in production.
5. Create scheduled contests in a terminal at the project root. Replace the example UTC timestamps with your actual future start and end times. The same times apply to everyone.

```cmd
npm run contest:create -- ERC20 2026-12-07T15:00:00Z 2026-12-07T16:00:00Z
npm run contest:create -- BEP20 2026-12-07T15:00:00Z 2026-12-07T16:00:00Z
```

You can create further rooms whenever needed. No sample fake users, rankings or payouts are preloaded.

6. Double-click `start.bat` (development) and visit http://localhost:3000. Stop with Ctrl+C. To test a production build, use `production-start.bat` or `npm run build` then `npm start`.

## 3. Implemented source flows

- Signup by username/email/password, salted scrypt password hash, six-digit cryptographic verification code sent by SMTP, ten-minute expiration, limited attempts and resend requests. Username/password signin; hashed session tokens in PostgreSQL and HttpOnly cookies.
- Dashboard with ERC20 and BEP20 rooms; separate schedules. First join asks only for a public EVM wallet address and consent to publish winning code. No private keys, seed phrases, wallet connections, payment signing or automatic transfers. Resume restores the saved draft and most recent judging output.
- Browser editor, automatic drafts (roughly every two seconds), manual save, revision conflict detection, shared server deadline, right-side username-only ranking, server-side submission acceptance window, external judging, visible output for public tests, hidden-test pass/fail results, end-of-contest winner modal.
- Ranking uses best judged submission per participant: passed cases descending, measured total execution time ascending, then earliest submission. Run-only checks do not change rank. An entry with zero passed cases cannot win; pending submissions get a three-minute completion window. The winning code is disclosed to other room participants only after the contest closes, with prior consent.
- Support form saves the message before attempting delivery to the support mailbox. A delivery error is shown rather than pretending the message was sent.
- Database stores account data, verification hashes, sessions, rooms, entry wallet addresses, draft text and revision, submissions, test output, scores, support messages and rate limits. Data persists across restarts and across devices. Raw passwords and raw verification codes are not persisted. The API returns only the signed-in user's private entry and the public ranking/winner data. Database is not automatically populated with previous SQLite data; migration is not included.

## 4. Benchmark and judging limitations

The included problem is a synthetic SHA-256 feature-normalization challenge, not a real model-training pipeline, actual ERC20/BEP20 protocol hash, mining system or demonstrated speed improvement. Replace `lib/challenge.js` with your validated task definitions and scoring datasets. The included scoring checks two public examples and three randomized hidden examples. Randomized cases and judge timing are adequate for a demo, not a fair high-stakes benchmark; use versioned identical hidden datasets, repeated runs and reproducible scoring for a real contest. The regular-expression screen for sleep, obvious infinite loops and restricted names is heuristic; it can miss evasion and flag harmless code/comments. It is not a sandbox or plagiarism detector. A trusted judge must be independently hardened and load-tested. No AI training, payout execution, actual prize amounts, or admin UI is included. Contest creation is via CLI. No account recovery email flow is included.

## 5. Public deployment

Deploy this source to a Node.js host that supports Next.js server-side routes and outbound PostgreSQL, SMTP and HTTPS. A persistent Node process or suitably configured platform is preferred because judging may take time. Use HTTPS, set APP_ORIGIN to the exact public origin (e.g. https://arena.globalpartners.business), and configure proxy forwarding and server-side secrets. Do not expose the database or judge directly. If your existing domain serves another website, use a separate subdomain. Clients need only a modern browser and internet connection. Ensure hosting permits SMTP and the judge's request duration; use a durable background job queue in production instead of relying on request lifetime. Cloud database backup/restore, retention/deletion policies, abuse protection (trusted proxy IP handling and distributed rate limits), data encryption/access reviews, session cleanup, reliable mail retry, account recovery, accessibility and security review are required before public operation. Set a reasonable proxy body size, a concurrency limit and per-account judging budget. Do not put personal or secret material into contest submissions. Establish explicit contest terms, privacy notice and any prize/payment rules before recruitment.

## 6. Verification checklist

- `npm test`: dependency-free Node unit tests for password hashing, OTP, session tokens, wallet format and deterministic normalization.
- `npm run build`: must pass after dependencies are installed. Check dependency audit and lockfile; the supplied package uses semver ranges and no generated lockfile because npm access was unavailable in the creation environment.
- Check signup email delivery using a real mailbox; wrong/expired codes must fail; then sign in on another device.
- Open a contest from two different accounts. Confirm username-only ranking, separate drafts, correct resume, duplicate entry prevention, time locking, and no other participant's private wallet/email leakage.
- Submit known correct/incorrect Python code to the configured judge. Test timeouts and blocked network/filesystem access at the judge. Verify stored output and actual winner after expiration; verify SMTP support delivery.
- Confirm data survives app restart and sign-in on another browser. Test on Windows 11 and on your intended public host.

Validation in the authoring environment: five Node unit tests passed and non-JSX JavaScript syntax checks passed. npm registry access was unavailable; full dependency installation, Next.js build, browser UI, Windows scripts, real PostgreSQL/SMTP/Judge0 integration and public deployment have not been tested. No live database or mailbox has been created or connected.
