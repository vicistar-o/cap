-- Migration 0010: Referral system hardening, anti-fraud bank history, idempotency & performance indexes

-- 1. Historical bank links per member (detects bank-swap-and-restore, sibling farms, and multi-hop rings)
CREATE TABLE IF NOT EXISTS member_bank_history (
  id TEXT PRIMARY KEY,
  member_id TEXT NOT NULL REFERENCES members(id) ON DELETE CASCADE,
  bank_code TEXT NOT NULL,
  account_number TEXT NOT NULL,
  account_name TEXT,
  account_name_norm TEXT,
  linked_at TEXT NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_member_bank_history_member ON member_bank_history(member_id, linked_at);
CREATE INDEX IF NOT EXISTS idx_member_bank_history_acct ON member_bank_history(bank_code, account_number);
CREATE INDEX IF NOT EXISTS idx_member_bank_history_nuban ON member_bank_history(account_number);
CREATE INDEX IF NOT EXISTS idx_member_bank_history_name_norm ON member_bank_history(account_name_norm);

-- Backfill existing verified bank links into history
INSERT OR IGNORE INTO member_bank_history (id, member_id, bank_code, account_number, account_name, account_name_norm, linked_at)
SELECT
  'mbh-init-' || id,
  id,
  TRIM(bank_code),
  TRIM(account_number),
  account_name,
  UPPER(REPLACE(TRIM(COALESCE(account_name, '')), ' ', '')),
  COALESCE(updated_at, created_at)
FROM members
WHERE bank_verified = 1 AND bank_code IS NOT NULL AND account_number IS NOT NULL;

-- 2. Snapshot activity_min_contributions at referral activation so mid-week config edits never retroactively break friends
ALTER TABLE referrals ADD COLUMN activity_min_contributions INTEGER NOT NULL DEFAULT 3;

-- 3. Enforce strict case-insensitive uniqueness on referral_code
DROP INDEX IF EXISTS idx_members_ref_code_nocase;
CREATE UNIQUE INDEX IF NOT EXISTS idx_members_ref_code_nocase_unique ON members(referral_code COLLATE NOCASE);

-- 4. Enforce idempotency on team_drip credit_ledger entries (prevents duplicate payouts on retries)
CREATE UNIQUE INDEX IF NOT EXISTS idx_credit_ledger_team_drip_unique
  ON credit_ledger(member_id, entry_type, reference_id)
  WHERE entry_type = 'team_drip' AND reference_id IS NOT NULL;

-- 5. Composite ledger indexes for /dashboard and /circle aggregations
CREATE INDEX IF NOT EXISTS idx_cash_ledger_member_type ON cash_ledger(member_id, entry_type, created_at);
CREATE INDEX IF NOT EXISTS idx_credit_ledger_member_type ON credit_ledger(member_id, entry_type, created_at);
