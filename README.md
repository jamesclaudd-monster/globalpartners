# GlobalPartners — Node.js / Next.js edition

Windows 11 development, no Docker, WSL, Python runtime or local database needed. The application is Next.js App Router + React + Node.js route handlers, PostgreSQL via `pg`, Nodemailer SMTP and Monaco. The participant language is Python; participant code is sent only to an external isolated Judge0-compatible service. **This is a development release, not a production security certification.**

## 1. Prerequisites

- Install a supported Node.js 22 or 24 LTS release from https://nodejs.org/ (includes npm). Internet access is required for npm and the editor CDN.
- Create an online PostgreSQL database, e.g. Neon or Supabase. For Supabase, use a direct connection or a session pooler that your network can reach. Use the provider's TLS connection string. Create a dedicated database/role; do not reuse the old local SQLite database or expose the database password to clients. The project does not create a cloud account or pay for hosting.
- Create/activate the mailbox `contact@globalpartners.business`, or authorize that exact sender in your SMTP provider. Ensure your provider permits that From address, and configure SPF, DKIM and DMARC for deliverability. The support destination is separately `contact@globalpartners.business`.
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
SMTP_USER=contact@globalpartners.business
SMTP_PASS=YOUR_MAILBOX_PASSWORD_OR_APP_PASSWORD
SMTP_FROM=contact@globalpartners.business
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

# GlobalPartners — room management & crypto entry update

Apply to the project with the previous open-ended contest and room notification updates. This ZIP contains only changed/new files; do not replace the entire project. Back up your local changes, database, and existing `.env` first. Never share or overwrite the real `.env` with `.env.example`.

## Install and run

1. Extract into the project root, preserving paths (including `app/api/[...path]/route.js`). Keep the already-working `lib/pyodideRunner.js` and `public/pyodide-worker.js`.
2. Stop Next.js. Run `npm install` to install the new `ethers` dependency and regenerate your local lockfile. Run `npm run db:init` to apply the additive migration. Existing rooms remain free, retain their dates and entries, and have no enforced capacity until replaced with a newly configured room. Their legacy network column is retained for compatibility but no longer determines the UI or the payment asset.
3. Keep your `ADMIN_USER_IDS` and other server settings. Add `CRYPTO_NETWORKS_JSON=[]` to your real `.env` to start with free rooms. Run `npm run dev`, sign in as an administrator and open `/admin`.
4. To enable paid rooms, configure real testnet RPC endpoints and your own receiving **public address** first, as described below. Restart Next.js after changing environment variables. Run `npm run payments:watch` in a separate terminal or persistent server process using the same `.env` and database. Do not run this as a short-lived serverless request. A participant's open payment dialog also checks periodically. The watcher is optional for open dialogs, but required for continued checking of recorded hashes while users are offline.
5. Run `npm test`. Test registration, login, free admission, simultaneous attempts for the final seat, pause/resume/end, notifications, submissions/reviews and payment recovery. Use testnet only until independent security and operational review is complete.

## Configure accepted EVM networks and tokens

This implementation uses MetaMask-compatible EVM wallets (Ethereum, BNB Smart Chain, Polygon, Arbitrum, Base and other _configured_ EVM chains). It does not discover every MetaMask network/token, support non-EVM networks, or accept arbitrary token contracts. Each network must be configured with a trusted HTTPS RPC endpoint, a verified chain ID, a receiving address you control, and a suitable confirmation policy. Recipients may differ per network. The chain ID is checked against the RPC during verification. RPC URLs remain server-only. The configuration below is an illustrative **Sepolia testnet** example, not usable as written. Replace both placeholders and choose a suitable test confirmation count before enabling a paid room:

```dotenv
CRYPTO_NETWORKS_JSON='[{"chainId":11155111,"name":"Sepolia testnet","rpcUrl":"https://YOUR_TRUSTED_SEPOLIA_RPC","recipient":"YOUR_PUBLIC_RECEIVING_ADDRESS","confirmations":3,"assets":[{"symbol":"ETH","decimals":18,"contract":null}]}]'
```

For an ERC-20 token, include another asset in that network's `assets` array with the verified official token's `symbol`, actual `decimals`, and `contract` address. For native EVM currency `contract` must be `null` and decimals must be 18. Do not trust token symbols alone. Only configure well-reviewed standard transfer tokens (no rebasing/fee-on-transfer tokens or arbitrary custom contracts). Do not store private keys or seed phrases. No wallet secrets are needed for receipt verification. Users must already have the chosen network configured in their wallet. They can approve a network switch, a plain-text wallet ownership signature, and an explicit direct transfer. This implementation supports EOAs, not smart contract wallet signatures or relayed/aggregated transfers.

## Admin categories

- **Create room:** title, requirements, starter code, benchmark stdin, schedule, participant limit, notification and free or paid entry. For paid entry, set an exact positive decimal amount per allowed network/token, and disclose fee/cancellation/refund terms. No automatic exchange-rate conversion. Paid configuration is fixed when the room is created.
- **Room management:** pause freezes the countdown and blocks new admissions and submissions; resume extends the deadline by the paused duration; end closes immediately. Existing drafts and submitted code are preserved. Already in-flight executions can finish. Existing members can view their workspace while paused/ended but cannot edit or submit. Client state refreshes periodically; the backend controls admission and official submissions.
- **Notifications:** edit saved room text independently of problem configuration.
- **Submissions & reviews:** inspect original source, runtime, memory, output and manual review scores; finalize reviewed results after ending.
- **Payments:** invoice status, sender, recipient, chain, token, base-unit amount, transaction hash, expiry, and review reason. No admin bypass of automatic payment confirmation and no automatic withdrawals or refunds.

## Payment flow

A participant chooses a configured network/token price, reads the terms, provides their public wallet address and reserves a seat. Each invoice reserves one seat for up to 20 minutes or until the scheduled end, whichever is earlier. The wallet signs a plain-text invoice-specific ownership message (not a token approval). To pay through MetaMask, the participant explicitly approves an exact native currency transfer or a standard ERC-20 `transfer` transaction. The browser automatically sends the resulting transaction hash to the authenticated server. If interrupted, they can recover the hash from their wallet and submit it against the same authorized invoice. An address alone is **not** proof of payment and is not enough to discover external transfers; this is transaction-hash-driven verification, not a full blockchain indexer or webhook subscription.

The server checks the chain, transaction sender, recipient, exact integer base-unit amount, successful receipt, token contract/transfer event (where applicable), invoice time window, canonical block and configured confirmations. A verified matching transfer is claimed once per chain/hash under a unique database constraint. Room-level database locking protects capacity and makes confirmed entry and receipt storage atomic. Underpayment, overpayment, failed, duplicate, late or otherwise unadmitted transfers are not automatically admitted; they are flagged for review when a mined receipt is available. Pending invoices without transaction hashes expire and release their seat; after an authorized invoice expires, do not send another payment without resolving the original through support. A submitted hash without a mined receipt remains pending for further checks. If a valid payment is confirmed while the room is paused, entry may be registered, but the workspace remains read-only until resume. If the room is ended or a reservation expired and no seat remains, a valid payment requires reconciliation rather than bypassing capacity. Publish clear refund policies and have an actual refund/support workflow; this update does not execute refunds or track their completion. Never encourage duplicate transfers. A fee does not guarantee employment, winnings or payouts.

## Production limitations and verification

This is a development update, not a production payment processor. Tested existing core tests and deterministic mocked native/ERC-20 payment matching tests; JavaScript/JSX parsed. No live RPC, wallet signature, Next.js build, Neon migration, concurrent admissions, browser or transaction confirmation was tested. Network confirmation counts are operator-defined and do not guarantee finality; choose appropriate finality/reorg policy and reconciliation procedures per chain. Test retries, interrupted approvals, pending/replaced/reverted transfers, RPC downtime and expired reservations. Use independent monitoring and reconcile receipts against the actual receiving wallet. Before real-money operation, isolate untrusted Pyodide from the authenticated application origin, perform security review, test wallet flows, implement durable monitoring and refunds, and verify applicable paid-contest, consumer-protection and payment rules. Do not use real funds in this development release.

# Manual stablecoin tickets — incremental update

Based on the Payment Tickets & Wallet Settings update plus the Payment Password Gate update. Back up source and Neon before replacing files. This package is an incremental update, not a complete application.

1. Stop Next.js and the payment watcher. Extract the ZIP at the project root (where package.json is).
2. Run `npm run db:init` to add manual invoice metadata and an index. Existing invoices, wallets, financial records and admin password protection remain intact.
3. **Do not overwrite your live .env with .env.example.** `CRYPTO-MAINNET-OPTIONS.txt` contains the exact replacement `CRYPTO_NETWORKS_JSON` line for the four requested assets. Preserve `PAYMENT_ADMIN_PASSWORD`, database and SMTP values. Keep paid entry disabled (`[]`) until testnet verification is complete. Keep any old asset configuration needed to verify outstanding invoices; removing an asset stops verification for its outstanding invoices. Do not delete old payment records. The example uses Ethereum chain 1 (USDC and USDT, 6 decimals) and BNB Smart Chain chain 56 (Binance-Peg USDC and BSC-USD/USDT, 18 decimals). These are specific contracts, not every token carrying the same symbol. Verify contracts, RPC trust and appropriate finality before use. The sample confirmation counts are illustrative, not a guarantee of finality.
4. Start `npm run dev` and `npm run payments:watch` in separate terminals. Open Admin > Payment settings, unlock using your existing password and save a verified receiving address for each of the four assets. A receiving address is never needed in .env. Create a paid room and add the desired tickets. Use the exact base token price (for example, 5 USDC). No USD exchange-rate conversion is performed.
5. The participant chooses a ticket, types their actual public sending address, agrees to terms, and creates an invoice. No browser wallet connection, personal signature or browser-initiated transaction is used. They copy the displayed destination and amount into their own self-custody wallet, send a direct token transfer, and submit the transaction hash. The server automatically verifies that hash and admits the user only after a successful matching transaction and sufficient confirmations. No automatic transfer discovery, QR generation, exchange withdrawal support, batched transfers, or automatic refunds is included. A public wallet address alone is not proof of ownership or payment.
6. The invoice is assigned a small random discount (no more than 1% of the ticket and strictly less than 0.1 token) to distinguish otherwise identical transfers to a shared address. The amount must be sent exactly, without rounding. Invoice amounts cannot overlap for the same chain/token/receiver during concurrent payment windows, even across rooms, using a database transaction and advisory lock. Amounts are generated before payment, and transactions mined before the invoice was issued are rejected. This reduces ambiguity but is not a cryptographic proof of sender ownership. Do not describe it as one. A participant can recover an earlier authorized invoice with its hash; expired invoices without a hash require support rather than prompting users to pay again. Old unsigned wallet invoices cannot use manual checkout; wait until expiry or reconcile through support. Only new token tickets qualify for manual checkout; existing native-token rooms must be replaced with token-priced rooms for new admissions.
7. The existing verifier checks chain ID, sender, receiver, token contract, exact integer amount, success receipt, canonical block, confirmation count, invoice window, one-time transaction claim and room capacity. Manual verification is hash-driven; it does not watch for unspecified transfers. Expired or invalid payments and full/ended rooms require human reconciliation. Maintain clear refund terms, a working refund process and independent on-chain reconciliation. The operator must not rely on public RPC alone for production finality. Never collect private keys or seed phrases.

## Contract references

- Ethereum USDC: https://www.circle.com/multi-chain-usdc/ethereum
- Ethereum USDT: https://etherscan.io/token/0xdac17f958d2ee523a2206206994597c13d831ec7
- BNB Smart Chain USDC (Binance-Peg): https://bscscan.com/token/0x8ac76a51cc950d9822d68b83fe1ad97b32cd580d
- BNB Smart Chain USDT (Binance-Peg BSC-USD): https://bscscan.com/token/0x55d398326f99059ff775485246999027b3197955
- BNB RPC: https://docs.bnbchain.org/bnb-smart-chain/developers/wallet-configuration/

## Validation

Ten pure Node unit tests passed (five existing settings tests and five new manual payment tests). The modified JSX is syntax checked. Live Neon, browser, RPC, payment watcher, race/concurrency behavior and transaction verification have not been tested. Test with supported testnet ERC-20 tokens with at least six decimals, then independently review security and paid contest obligations before enabling real money. No dependencies were added.
