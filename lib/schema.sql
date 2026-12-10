CREATE TABLE IF NOT EXISTS users (
 id uuid PRIMARY KEY, username varchar(32) NOT NULL, email varchar(254) NOT NULL,
 password_hash text NOT NULL, verified boolean NOT NULL DEFAULT false,
 created_at timestamptz NOT NULL DEFAULT now());
CREATE UNIQUE INDEX IF NOT EXISTS users_username_ci ON users(lower(username));
CREATE UNIQUE INDEX IF NOT EXISTS users_email_ci ON users(lower(email));
CREATE TABLE IF NOT EXISTS verification_codes (
 user_id uuid PRIMARY KEY REFERENCES users(id) ON DELETE CASCADE, code_hash text NOT NULL,
 expires_at timestamptz NOT NULL, attempts integer NOT NULL DEFAULT 0, sent_at timestamptz NOT NULL DEFAULT now());
CREATE TABLE IF NOT EXISTS sessions (token_hash text PRIMARY KEY, user_id uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE, expires_at timestamptz NOT NULL);
CREATE TABLE IF NOT EXISTS contests (id uuid PRIMARY KEY, network text NOT NULL CHECK(network IN ('ERC20','BEP20')), title text NOT NULL, starts_at timestamptz NOT NULL, ends_at timestamptz NOT NULL CHECK(ends_at>starts_at));
CREATE TABLE IF NOT EXISTS entries (contest_id uuid REFERENCES contests(id), user_id uuid REFERENCES users(id), wallet text NOT NULL, code text NOT NULL DEFAULT '', revision integer NOT NULL DEFAULT 0, joined_at timestamptz NOT NULL DEFAULT now(), saved_at timestamptz NOT NULL DEFAULT now(), publish_consent boolean NOT NULL DEFAULT false, PRIMARY KEY(contest_id,user_id));
CREATE TABLE IF NOT EXISTS submissions (id uuid PRIMARY KEY, contest_id uuid NOT NULL, user_id uuid NOT NULL, code text NOT NULL, passed integer NOT NULL DEFAULT 0, total integer NOT NULL DEFAULT 0, runtime_ms integer, output text NOT NULL DEFAULT '', kind text NOT NULL CHECK(kind IN ('run','submit')), status text NOT NULL CHECK(status IN ('pending','complete','failed')), created_at timestamptz NOT NULL DEFAULT now(), FOREIGN KEY(contest_id,user_id) REFERENCES entries(contest_id,user_id));
CREATE INDEX IF NOT EXISTS submissions_rank ON submissions(contest_id,kind,status,passed DESC,runtime_ms,created_at);
CREATE TABLE IF NOT EXISTS support_messages (id uuid PRIMARY KEY,user_id uuid NOT NULL REFERENCES users(id), subject text NOT NULL, message text NOT NULL, created_at timestamptz NOT NULL DEFAULT now(), sent_at timestamptz);
CREATE TABLE IF NOT EXISTS rate_limits (key text PRIMARY KEY, hits integer NOT NULL, expires_at timestamptz NOT NULL);
-- Additive migration: preserves every existing account, draft and submission.
ALTER TABLE contests ADD COLUMN IF NOT EXISTS requirements text;
ALTER TABLE contests ADD COLUMN IF NOT EXISTS starter_code text;
ALTER TABLE contests ADD COLUMN IF NOT EXISTS benchmark_input text NOT NULL DEFAULT '';
ALTER TABLE contests ADD COLUMN IF NOT EXISTS finalized_at timestamptz;
-- Room-specific notification, independent of the contest's scoring configuration.
ALTER TABLE contests ADD COLUMN IF NOT EXISTS notification text NOT NULL DEFAULT 'Only submit your own code. Execution is subject to time and memory limits.';
ALTER TABLE submissions ADD COLUMN IF NOT EXISTS evaluation_mode text NOT NULL DEFAULT 'legacy';
ALTER TABLE submissions ADD COLUMN IF NOT EXISTS memory_kb integer;
ALTER TABLE submissions ADD COLUMN IF NOT EXISTS exit_code integer;
ALTER TABLE submissions ADD COLUMN IF NOT EXISTS review_accuracy integer CHECK(review_accuracy BETWEEN 0 AND 100);
ALTER TABLE submissions ADD COLUMN IF NOT EXISTS review_speed integer CHECK(review_speed BETWEEN 0 AND 100);
ALTER TABLE submissions ADD COLUMN IF NOT EXISTS review_memory integer CHECK(review_memory BETWEEN 0 AND 100);
ALTER TABLE submissions ADD COLUMN IF NOT EXISTS review_quality integer CHECK(review_quality BETWEEN 0 AND 100);
ALTER TABLE submissions ADD COLUMN IF NOT EXISTS review_notes text;
ALTER TABLE submissions ADD COLUMN IF NOT EXISTS reviewed_at timestamptz;
ALTER TABLE submissions ADD COLUMN IF NOT EXISTS reviewed_by uuid REFERENCES users(id);
ALTER TABLE submissions ADD COLUMN IF NOT EXISTS final_score numeric(5,2) CHECK(final_score BETWEEN 0 AND 100);
CREATE INDEX IF NOT EXISTS submissions_open_rank ON submissions(contest_id,user_id,final_score DESC,created_at) WHERE evaluation_mode='open' AND kind='submit' AND status='complete';

-- General-purpose rooms and confirmed on-chain admissions (additive migration).
ALTER TABLE contests DROP CONSTRAINT IF EXISTS contests_network_check;
ALTER TABLE contests ALTER COLUMN network SET DEFAULT 'GENERAL';
ALTER TABLE contests ADD COLUMN IF NOT EXISTS max_participants integer CHECK(max_participants BETWEEN 1 AND 100000);
ALTER TABLE contests ADD COLUMN IF NOT EXISTS paused_at timestamptz;
ALTER TABLE contests ADD COLUMN IF NOT EXISTS closed_at timestamptz;
ALTER TABLE contests ADD COLUMN IF NOT EXISTS payment_options jsonb NOT NULL DEFAULT '[]'::jsonb;
ALTER TABLE contests ADD COLUMN IF NOT EXISTS payment_terms text NOT NULL DEFAULT '';
ALTER TABLE entries ADD COLUMN IF NOT EXISTS wallet_chain_id bigint;
ALTER TABLE entries ADD COLUMN IF NOT EXISTS payment_invoice_id uuid;
CREATE TABLE IF NOT EXISTS entry_payments (
 id uuid PRIMARY KEY, contest_id uuid NOT NULL REFERENCES contests(id), user_id uuid NOT NULL REFERENCES users(id),
 sender text NOT NULL, recipient text NOT NULL, chain_id bigint NOT NULL, asset_key text NOT NULL,
 symbol text NOT NULL, token_contract text, decimals integer NOT NULL, amount_units numeric(78,0) NOT NULL CHECK(amount_units>0),
 confirmations_required integer NOT NULL CHECK(confirmations_required>0),
 publish_consent boolean NOT NULL DEFAULT true, terms text NOT NULL,
 created_at timestamptz NOT NULL DEFAULT now(), expires_at timestamptz NOT NULL,
 authorized_at timestamptz, tx_hash text, status text NOT NULL DEFAULT 'pending' CHECK(status IN ('pending','confirmed','needs_review')),
 confirmed_at timestamptz, block_number bigint, detail text NOT NULL DEFAULT '',
 UNIQUE(chain_id,tx_hash)
);
CREATE INDEX IF NOT EXISTS entry_payments_room ON entry_payments(contest_id,status,expires_at);
CREATE INDEX IF NOT EXISTS entry_payments_user ON entry_payments(user_id,contest_id,created_at DESC);
ALTER TABLE entry_payments ADD COLUMN IF NOT EXISTS last_checked_at timestamptz;
-- Only a verified matching transfer can claim a transaction. Unverified hash submissions
-- must not let another participant reserve a public hash and deny legitimate admission.
ALTER TABLE entry_payments DROP CONSTRAINT IF EXISTS entry_payments_chain_id_tx_hash_key;
CREATE TABLE IF NOT EXISTS entry_payment_claims (
 chain_id bigint NOT NULL, tx_hash text NOT NULL, invoice_id uuid NOT NULL UNIQUE REFERENCES entry_payments(id),
 PRIMARY KEY(chain_id,tx_hash)
);
INSERT INTO entry_payment_claims(chain_id,tx_hash,invoice_id)
 SELECT chain_id,tx_hash,id FROM entry_payments WHERE status='confirmed' AND tx_hash IS NOT NULL ON CONFLICT DO NOTHING;


-- Site-wide notifications, independent of rooms. Keep legacy room fields intact.
CREATE TABLE IF NOT EXISTS site_notifications (
 id uuid PRIMARY KEY,
 kind text NOT NULL CHECK(kind IN ('global','urgent')),
 title text NOT NULL CHECK(char_length(title) BETWEEN 1 AND 120),
 message text NOT NULL CHECK(char_length(message) BETWEEN 1 AND 4000),
 created_at timestamptz NOT NULL DEFAULT clock_timestamp(),
 created_by uuid REFERENCES users(id) ON DELETE SET NULL
);
CREATE INDEX IF NOT EXISTS site_notifications_created ON site_notifications(created_at DESC,id DESC);
CREATE INDEX IF NOT EXISTS site_notifications_kind_created ON site_notifications(kind,created_at DESC,id DESC);
CREATE TABLE IF NOT EXISTS site_notification_receipts (
 notification_id uuid NOT NULL REFERENCES site_notifications(id) ON DELETE CASCADE,
 user_id uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
 recorded_at timestamptz NOT NULL DEFAULT clock_timestamp(),
 PRIMARY KEY(notification_id,user_id)
);

-- Receiving wallets are per network/token, independent of room tickets.
CREATE TABLE IF NOT EXISTS payment_wallets (
 asset_key text PRIMARY KEY, recipient text NOT NULL CHECK(recipient ~ '^0x[0-9a-f]{40}$' AND recipient <> '0x0000000000000000000000000000000000000000'),
 updated_by uuid REFERENCES users(id) ON DELETE SET NULL, updated_at timestamptz NOT NULL DEFAULT now()
);
CREATE TABLE IF NOT EXISTS payment_wallet_audit (
 id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY, asset_key text NOT NULL, old_recipient text, new_recipient text NOT NULL,
 changed_by uuid REFERENCES users(id) ON DELETE SET NULL, changed_at timestamptz NOT NULL DEFAULT now()
);

-- Manual checkout invoices retain the advertised fee separately from the exact discounted amount.
ALTER TABLE entry_payments ADD COLUMN IF NOT EXISTS payment_method text NOT NULL DEFAULT 'wallet_signature' CHECK(payment_method IN ('wallet_signature','manual'));
ALTER TABLE entry_payments ADD COLUMN IF NOT EXISTS ticket_amount_units numeric(78,0);
CREATE INDEX IF NOT EXISTS entry_payments_manual_amount_lookup ON entry_payments(chain_id,lower(recipient),lower(token_contract),expires_at);

-- Hide removed rooms while retaining payment history.
ALTER TABLE contests ADD COLUMN IF NOT EXISTS archived_at timestamptz;

ALTER TABLE contests ADD COLUMN IF NOT EXISTS reward_label text NOT NULL DEFAULT '' CHECK (char_length(reward_label) <= 100);

-- Password recovery uses codes separate from signup verification.
CREATE TABLE IF NOT EXISTS password_reset_codes (
 user_id uuid PRIMARY KEY REFERENCES users(id) ON DELETE CASCADE,
 code_hash text NOT NULL, expires_at timestamptz NOT NULL,
 attempts integer NOT NULL DEFAULT 0
);
