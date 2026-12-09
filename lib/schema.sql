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
