-- Migration 0003: Security hardening, atomic counters, audit log, payment reconciliation, indexes, drop dead otp_codes

-- 1. Rebuild payment_transactions to support 'needs_reconciliation' status
CREATE TABLE IF NOT EXISTS payment_transactions_new (
  id TEXT PRIMARY KEY,
  member_id TEXT NOT NULL REFERENCES members(id),
  reference TEXT UNIQUE NOT NULL,
  purpose TEXT NOT NULL CHECK (purpose IN ('initial_stake', 'tier_upgrade')),
  from_tier TEXT,
  target_tier TEXT NOT NULL CHECK (target_tier IN ('starter', 'agent', 'elder')),
  amount_ngn INTEGER NOT NULL,
  status TEXT NOT NULL CHECK (status IN ('initialized', 'success', 'failed', 'needs_reconciliation')),
  korapay_checkout_url TEXT,
  korapay_payload TEXT,
  verified_at TEXT,
  created_at TEXT NOT NULL
);

INSERT INTO payment_transactions_new (
  id, member_id, reference, purpose, from_tier, target_tier, amount_ngn,
  status, korapay_checkout_url, korapay_payload, verified_at, created_at
)
SELECT
  id, member_id, reference, purpose, from_tier, target_tier, amount_ngn,
  status, korapay_checkout_url, korapay_payload, verified_at, created_at
FROM payment_transactions;

DROP TABLE payment_transactions;
ALTER TABLE payment_transactions_new RENAME TO payment_transactions;
CREATE INDEX IF NOT EXISTS idx_payments_member ON payment_transactions(member_id, created_at);
CREATE INDEX IF NOT EXISTS idx_payments_status ON payment_transactions(status, created_at);

-- 2. PIN login brute-force protection table
CREATE TABLE IF NOT EXISTS login_attempts (
  phone_e164 TEXT PRIMARY KEY,
  failed_count INTEGER NOT NULL DEFAULT 0,
  locked_until TEXT,
  updated_at TEXT NOT NULL
);

-- 3. Atomic sequence counters (replaces COUNT(*) race for member_code)
CREATE TABLE IF NOT EXISTS counters (
  name TEXT PRIMARY KEY,
  value INTEGER NOT NULL DEFAULT 0
);

INSERT OR IGNORE INTO counters (name, value)
SELECT 'member_seq', COALESCE(COUNT(*), 0) FROM members;

-- 4. Operator audit log
CREATE TABLE IF NOT EXISTS operator_audit_log (
  id TEXT PRIMARY KEY,
  operator_id TEXT NOT NULL REFERENCES members(id),
  action TEXT NOT NULL,
  target_id TEXT,
  details_json TEXT,
  created_at TEXT NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_operator_audit_created ON operator_audit_log(created_at DESC);

-- 5. Drop unused otp_codes table
DROP TABLE IF EXISTS otp_codes;

-- 6. Missing performance & integrity indexes
CREATE INDEX IF NOT EXISTS idx_contrib_member_created ON daily_contributions(member_id, created_at);
CREATE INDEX IF NOT EXISTS idx_contrib_week_member ON daily_contributions(wat_week, member_id);
CREATE INDEX IF NOT EXISTS idx_payouts_status_paid ON payout_requests(status, paid_at);
CREATE INDEX IF NOT EXISTS idx_referrals_self_created ON referrals(is_self_referral, created_at);
CREATE INDEX IF NOT EXISTS idx_sessions_expires ON sessions(expires_at);
CREATE INDEX IF NOT EXISTS idx_draws_type_status_exec ON draws(draw_type, status, executed_at);
CREATE INDEX IF NOT EXISTS idx_draw_winners_member ON draw_winners(member_id);
CREATE INDEX IF NOT EXISTS idx_refunds_status_req ON capital_refunds(status, requested_at);
CREATE UNIQUE INDEX IF NOT EXISTS idx_capital_refunds_active_unique
  ON capital_refunds(member_id) WHERE status IN ('requested', 'processing', 'paid');
CREATE INDEX IF NOT EXISTS idx_members_ref_code_nocase ON members(referral_code COLLATE NOCASE);
