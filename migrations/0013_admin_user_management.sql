-- Migration 0013: Admin user management notes & query performance indexes

CREATE TABLE IF NOT EXISTS operator_member_notes (
  id TEXT PRIMARY KEY,
  member_id TEXT NOT NULL REFERENCES members(id) ON DELETE CASCADE,
  operator_id TEXT NOT NULL REFERENCES members(id),
  category TEXT NOT NULL DEFAULT 'general' CHECK (category IN ('general', 'support', 'verification', 'payout', 'fraud_review')),
  note TEXT NOT NULL,
  created_at TEXT NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_operator_notes_member ON operator_member_notes(member_id, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_operator_audit_target ON operator_audit_log(target_id, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_members_created_at ON members(created_at DESC);
CREATE INDEX IF NOT EXISTS idx_members_status_tier ON members(status, tier, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_members_state ON members(state_of_residence);
CREATE INDEX IF NOT EXISTS idx_members_role ON members(role);
CREATE INDEX IF NOT EXISTS idx_members_bank_verified ON members(bank_verified);
CREATE INDEX IF NOT EXISTS idx_growth_locks_member_status ON growth_locks(member_id, status);
CREATE INDEX IF NOT EXISTS idx_payouts_member_status ON payout_requests(member_id, status);
