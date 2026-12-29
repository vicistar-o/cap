-- Community Agent Program (CAP) Initial D1 Schema

CREATE TABLE IF NOT EXISTS members (
  id TEXT PRIMARY KEY,
  member_code TEXT UNIQUE NOT NULL,
  phone_e164 TEXT UNIQUE NOT NULL,
  phone_verified_at TEXT,
  pin_hash TEXT NOT NULL,
  full_name TEXT NOT NULL,
  email TEXT,
  age_bracket TEXT NOT NULL CHECK (age_bracket IN ('51-59', '60-69', '70+')),
  city_state TEXT NOT NULL,
  circle_type TEXT NOT NULL CHECK (circle_type IN ('church', 'market', 'retiree', 'trade', 'community')),
  circle_name TEXT,
  business_name TEXT,
  business_category TEXT,
  directory_listed INTEGER NOT NULL DEFAULT 1,
  directory_boost_until TEXT,
  tier TEXT NOT NULL CHECK (tier IN ('starter', 'agent', 'elder')),
  status TEXT NOT NULL CHECK (status IN ('pending_payment', 'active', 'refunded', 'suspended')),
  role TEXT NOT NULL DEFAULT 'member' CHECK (role IN ('member', 'operator')),
  capital_stake_ngn INTEGER NOT NULL DEFAULT 0,
  referral_code TEXT UNIQUE NOT NULL,
  referred_by_id TEXT REFERENCES members(id),
  cash_balance_ngn INTEGER NOT NULL DEFAULT 0,
  locked_cash_ngn INTEGER NOT NULL DEFAULT 0,
  credit_balance_ngn INTEGER NOT NULL DEFAULT 0,
  bank_code TEXT,
  bank_name TEXT,
  account_number TEXT,
  account_name TEXT,
  bank_verified INTEGER NOT NULL DEFAULT 0,
  physical_card_status TEXT NOT NULL DEFAULT 'not_applicable' CHECK (physical_card_status IN ('not_applicable', 'eligible', 'requested', 'dispatched', 'delivered')),
  physical_card_address TEXT,
  activated_at TEXT,
  refund_eligible_at TEXT,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_members_referred_by ON members(referred_by_id);
CREATE INDEX IF NOT EXISTS idx_members_tier_status ON members(tier, status);
CREATE INDEX IF NOT EXISTS idx_members_bank_account ON members(bank_code, account_number);
CREATE INDEX IF NOT EXISTS idx_members_directory ON members(status, directory_listed, directory_boost_until);

CREATE TABLE IF NOT EXISTS otp_codes (
  id TEXT PRIMARY KEY,
  phone_e164 TEXT NOT NULL,
  code_hash TEXT NOT NULL,
  purpose TEXT NOT NULL,
  expires_at TEXT NOT NULL,
  consumed_at TEXT,
  created_at TEXT NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_otp_phone ON otp_codes(phone_e164, purpose, created_at);

CREATE TABLE IF NOT EXISTS sessions (
  id TEXT PRIMARY KEY,
  member_id TEXT NOT NULL REFERENCES members(id),
  token_hash TEXT UNIQUE NOT NULL,
  expires_at TEXT NOT NULL,
  created_at TEXT NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_sessions_member ON sessions(member_id);

CREATE TABLE IF NOT EXISTS payment_transactions (
  id TEXT PRIMARY KEY,
  member_id TEXT NOT NULL REFERENCES members(id),
  reference TEXT UNIQUE NOT NULL,
  purpose TEXT NOT NULL CHECK (purpose IN ('initial_stake', 'tier_upgrade')),
  from_tier TEXT,
  target_tier TEXT NOT NULL CHECK (target_tier IN ('starter', 'agent', 'elder')),
  amount_ngn INTEGER NOT NULL,
  status TEXT NOT NULL CHECK (status IN ('initialized', 'success', 'failed')),
  korapay_checkout_url TEXT,
  korapay_payload TEXT,
  verified_at TEXT,
  created_at TEXT NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_payments_member ON payment_transactions(member_id, created_at);

CREATE TABLE IF NOT EXISTS referrals (
  id TEXT PRIMARY KEY,
  referrer_id TEXT NOT NULL REFERENCES members(id),
  referred_id TEXT UNIQUE NOT NULL REFERENCES members(id),
  referrer_tier TEXT NOT NULL CHECK (referrer_tier IN ('starter', 'agent', 'elder')),
  referred_tier TEXT NOT NULL CHECK (referred_tier IN ('starter', 'agent', 'elder')),
  is_self_referral INTEGER NOT NULL DEFAULT 0,
  self_referral_reason TEXT,
  instant_amount_ngn INTEGER NOT NULL,
  instant_paid_as TEXT NOT NULL CHECK (instant_paid_as IN ('cash', 'credits')),
  instant_released_at TEXT,
  activity_bonus_ngn INTEGER NOT NULL,
  activity_bonus_status TEXT NOT NULL CHECK (activity_bonus_status IN ('locked', 'released', 'expired')),
  activity_window_ends_at TEXT NOT NULL,
  activity_bonus_released_at TEXT,
  created_at TEXT NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_referrals_referrer ON referrals(referrer_id, created_at);
CREATE INDEX IF NOT EXISTS idx_referrals_bonus_status ON referrals(activity_bonus_status, activity_window_ends_at);

CREATE TABLE IF NOT EXISTS daily_contributions (
  id TEXT PRIMARY KEY,
  member_id TEXT NOT NULL REFERENCES members(id),
  action_type TEXT NOT NULL CHECK (action_type IN ('checkin', 'share', 'refer_action')),
  wat_date TEXT NOT NULL,
  wat_week TEXT NOT NULL,
  credits_earned_ngn INTEGER NOT NULL,
  note TEXT,
  created_at TEXT NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_contrib_member_date ON daily_contributions(member_id, wat_date);
CREATE INDEX IF NOT EXISTS idx_contrib_member_week ON daily_contributions(member_id, wat_week);

CREATE TABLE IF NOT EXISTS daily_slot_boosts (
  id TEXT PRIMARY KEY,
  member_id TEXT NOT NULL REFERENCES members(id),
  wat_date TEXT NOT NULL,
  extra_slots INTEGER NOT NULL,
  credits_spent_ngn INTEGER NOT NULL,
  created_at TEXT NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_slot_boost_member_date ON daily_slot_boosts(member_id, wat_date);

CREATE TABLE IF NOT EXISTS credit_ledger (
  id TEXT PRIMARY KEY,
  member_id TEXT NOT NULL REFERENCES members(id),
  delta_ngn INTEGER NOT NULL,
  balance_after_ngn INTEGER NOT NULL,
  entry_type TEXT NOT NULL,
  reference_id TEXT,
  description TEXT NOT NULL,
  created_at TEXT NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_credit_ledger_member ON credit_ledger(member_id, created_at);

CREATE TABLE IF NOT EXISTS cash_ledger (
  id TEXT PRIMARY KEY,
  member_id TEXT NOT NULL REFERENCES members(id),
  delta_ngn INTEGER NOT NULL,
  balance_after_ngn INTEGER NOT NULL,
  entry_type TEXT NOT NULL,
  reference_id TEXT,
  description TEXT NOT NULL,
  created_at TEXT NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_cash_ledger_member ON cash_ledger(member_id, created_at);

CREATE TABLE IF NOT EXISTS payout_requests (
  id TEXT PRIMARY KEY,
  member_id TEXT NOT NULL REFERENCES members(id),
  amount_ngn INTEGER NOT NULL,
  bank_code TEXT NOT NULL,
  bank_name TEXT NOT NULL,
  account_number TEXT NOT NULL,
  account_name TEXT NOT NULL,
  status TEXT NOT NULL CHECK (status IN ('queued_wednesday', 'pending_review', 'approved', 'processing', 'paid', 'failed', 'rejected')),
  requires_manual_review INTEGER NOT NULL DEFAULT 0,
  scheduled_batch_date TEXT NOT NULL,
  korapay_reference TEXT UNIQUE NOT NULL,
  korapay_response TEXT,
  reviewed_by TEXT REFERENCES members(id),
  reviewed_at TEXT,
  review_note TEXT,
  paid_at TEXT,
  created_at TEXT NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_payouts_status_batch ON payout_requests(status, scheduled_batch_date);
CREATE INDEX IF NOT EXISTS idx_payouts_member ON payout_requests(member_id, created_at);

CREATE TABLE IF NOT EXISTS growth_locks (
  id TEXT PRIMARY KEY,
  member_id TEXT NOT NULL REFERENCES members(id),
  principal_ngn INTEGER NOT NULL,
  bonus_credits_ngn INTEGER NOT NULL,
  status TEXT NOT NULL CHECK (status IN ('active', 'matured')),
  locked_at TEXT NOT NULL,
  unlocks_at TEXT NOT NULL,
  released_at TEXT,
  created_at TEXT NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_growth_locks_status ON growth_locks(status, unlocks_at);
CREATE INDEX IF NOT EXISTS idx_growth_locks_member ON growth_locks(member_id, created_at);

CREATE TABLE IF NOT EXISTS capital_refunds (
  id TEXT PRIMARY KEY,
  member_id TEXT NOT NULL REFERENCES members(id),
  amount_ngn INTEGER NOT NULL,
  fee_ngn INTEGER NOT NULL DEFAULT 0,
  bank_code TEXT NOT NULL,
  bank_name TEXT NOT NULL,
  account_number TEXT NOT NULL,
  account_name TEXT NOT NULL,
  status TEXT NOT NULL CHECK (status IN ('requested', 'processing', 'paid', 'failed')),
  korapay_reference TEXT UNIQUE NOT NULL,
  requested_at TEXT NOT NULL,
  paid_at TEXT
);

CREATE INDEX IF NOT EXISTS idx_refunds_member ON capital_refunds(member_id);

CREATE TABLE IF NOT EXISTS draws (
  id TEXT PRIMARY KEY,
  draw_type TEXT NOT NULL CHECK (draw_type IN ('weekly', 'monthly_grand')),
  period_key TEXT UNIQUE NOT NULL,
  title TEXT NOT NULL,
  prize_pool_ngn INTEGER NOT NULL,
  status TEXT NOT NULL CHECK (status IN ('open', 'completed')),
  executed_at TEXT,
  created_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS draw_extra_entries (
  id TEXT PRIMARY KEY,
  draw_period_key TEXT NOT NULL,
  member_id TEXT NOT NULL REFERENCES members(id),
  entries_count INTEGER NOT NULL,
  credits_spent_ngn INTEGER NOT NULL,
  created_at TEXT NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_draw_extra_period ON draw_extra_entries(draw_period_key, member_id);

CREATE TABLE IF NOT EXISTS draw_winners (
  id TEXT PRIMARY KEY,
  draw_id TEXT NOT NULL REFERENCES draws(id),
  member_id TEXT NOT NULL REFERENCES members(id),
  member_display_name TEXT NOT NULL,
  member_tier TEXT NOT NULL CHECK (member_tier IN ('starter', 'agent', 'elder')),
  member_city TEXT NOT NULL,
  rank INTEGER NOT NULL,
  prize_ngn INTEGER NOT NULL,
  payout_note TEXT,
  created_at TEXT NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_draw_winners_draw ON draw_winners(draw_id, rank);

CREATE TABLE IF NOT EXISTS webhook_events (
  id TEXT PRIMARY KEY,
  provider TEXT NOT NULL,
  event_type TEXT NOT NULL,
  reference TEXT,
  payload_hash TEXT UNIQUE NOT NULL,
  processed_at TEXT NOT NULL,
  raw_payload TEXT NOT NULL
);
