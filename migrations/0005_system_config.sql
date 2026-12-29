-- Migration 0005: Move all program money rules, tier economics, daily rewards, and credit store costs into D1.

CREATE TABLE IF NOT EXISTS system_config (
  id TEXT PRIMARY KEY CHECK (id = 'default'),
  elder_max_slots INTEGER NOT NULL CHECK (elder_max_slots > 0),
  min_payout_ngn INTEGER NOT NULL CHECK (min_payout_ngn >= 0),
  manual_review_threshold_ngn INTEGER NOT NULL CHECK (manual_review_threshold_ngn >= 0),
  activity_bonus_window_days INTEGER NOT NULL CHECK (activity_bonus_window_days > 0),
  activity_bonus_min_contributions INTEGER NOT NULL CHECK (activity_bonus_min_contributions > 0),
  weekly_draw_min_contributions INTEGER NOT NULL CHECK (weekly_draw_min_contributions > 0),
  weekly_draw_prize_1_ngn INTEGER NOT NULL CHECK (weekly_draw_prize_1_ngn >= 0),
  weekly_draw_prize_2_ngn INTEGER NOT NULL CHECK (weekly_draw_prize_2_ngn >= 0),
  weekly_draw_prize_3_ngn INTEGER NOT NULL CHECK (weekly_draw_prize_3_ngn >= 0),
  monthly_grand_prize_ngn INTEGER NOT NULL CHECK (monthly_grand_prize_ngn >= 0),
  growth_lock_days INTEGER NOT NULL CHECK (growth_lock_days > 0),
  growth_lock_bonus_rate REAL NOT NULL CHECK (growth_lock_bonus_rate >= 0 AND growth_lock_bonus_rate <= 1),
  min_growth_lock_ngn INTEGER NOT NULL CHECK (min_growth_lock_ngn >= 0),
  capital_refund_days INTEGER NOT NULL CHECK (capital_refund_days >= 0),
  capital_refund_fee_ngn INTEGER NOT NULL CHECK (capital_refund_fee_ngn >= 0),
  updated_at TEXT NOT NULL,
  updated_by TEXT
);

INSERT OR IGNORE INTO system_config (
  id,
  elder_max_slots,
  min_payout_ngn,
  manual_review_threshold_ngn,
  activity_bonus_window_days,
  activity_bonus_min_contributions,
  weekly_draw_min_contributions,
  weekly_draw_prize_1_ngn,
  weekly_draw_prize_2_ngn,
  weekly_draw_prize_3_ngn,
  monthly_grand_prize_ngn,
  growth_lock_days,
  growth_lock_bonus_rate,
  min_growth_lock_ngn,
  capital_refund_days,
  capital_refund_fee_ngn,
  updated_at,
  updated_by
) VALUES (
  'default',
  200,
  2000,
  20000,
  7,
  3,
  3,
  25000,
  10000,
  5000,
  50000,
  30,
  0.1,
  2000,
  90,
  0,
  '2026-12-28T00:00:00.000Z',
  NULL
);

CREATE TABLE IF NOT EXISTS tier_configs (
  id TEXT PRIMARY KEY CHECK (id IN ('starter', 'agent', 'elder')),
  sort_order INTEGER NOT NULL,
  name TEXT NOT NULL,
  tagline TEXT NOT NULL,
  credential TEXT NOT NULL,
  stake_ngn INTEGER NOT NULL CHECK (stake_ngn > 0),
  referral_instant_cash_ngn INTEGER NOT NULL CHECK (referral_instant_cash_ngn >= 0),
  referral_activity_credits_ngn INTEGER NOT NULL CHECK (referral_activity_credits_ngn >= 0),
  recovery_referrals INTEGER NOT NULL CHECK (recovery_referrals > 0),
  daily_slots INTEGER NOT NULL CHECK (daily_slots > 0),
  draw_weight INTEGER NOT NULL CHECK (draw_weight > 0),
  draw_label TEXT NOT NULL,
  growth_lock_min_referrals INTEGER NOT NULL CHECK (growth_lock_min_referrals >= 0),
  growth_lock_label TEXT NOT NULL,
  team_drip_credits_ngn INTEGER NOT NULL CHECK (team_drip_credits_ngn >= 0),
  max_slots INTEGER,
  stake_flow_draw_pct INTEGER NOT NULL CHECK (stake_flow_draw_pct >= 0),
  stake_flow_reserve_pct INTEGER NOT NULL CHECK (stake_flow_reserve_pct >= 0),
  stake_flow_ops_pct INTEGER NOT NULL CHECK (stake_flow_ops_pct >= 0),
  updated_at TEXT NOT NULL
);

INSERT OR IGNORE INTO tier_configs (
  id, sort_order, name, tagline, credential,
  stake_ngn, referral_instant_cash_ngn, referral_activity_credits_ngn,
  recovery_referrals, daily_slots, draw_weight, draw_label,
  growth_lock_min_referrals, growth_lock_label, team_drip_credits_ngn,
  max_slots, stake_flow_draw_pct, stake_flow_reserve_pct, stake_flow_ops_pct, updated_at
) VALUES
  ('starter', 1, 'Starter', 'Begin your circle with dignity', 'Digital card',
   15000, 4500, 1500, 3, 1, 1, 'Standard', 3, 'At 3+ referrals', 0,
   NULL, 35, 45, 20, '2026-12-28T00:00:00.000Z'),
  ('agent', 2, 'Agent', 'Lead your circle and coach your downline', 'Digital card + certificate',
   45000, 9000, 3000, 4, 3, 2, 'Priority', 1, 'At 1+ referral', 1000,
   NULL, 35, 45, 20, '2026-12-28T00:00:00.000Z'),
  ('elder', 3, 'Elder', 'Founding honor. Priority rotation. Limited to 200.', 'Physical card + certificate',
   90000, 12000, 6000, 5, 6, 3, 'Elder seat (rotates first)', 0, 'Immediate', 1000,
   200, 35, 45, 20, '2026-12-28T00:00:00.000Z');

CREATE TABLE IF NOT EXISTS contribution_action_configs (
  id TEXT PRIMARY KEY CHECK (id IN ('checkin', 'share', 'refer_action')),
  sort_order INTEGER NOT NULL,
  label TEXT NOT NULL,
  description TEXT NOT NULL,
  credits_ngn INTEGER NOT NULL CHECK (credits_ngn >= 0),
  updated_at TEXT NOT NULL
);

INSERT OR IGNORE INTO contribution_action_configs (id, sort_order, label, description, credits_ngn, updated_at) VALUES
  ('checkin', 1, 'Daily Check-In', 'Mark your presence with the circle today.', 150, '2026-12-28T00:00:00.000Z'),
  ('share', 2, 'Share WhatsApp Poster', 'Share your invitation card or weekly proof with your circle.', 200, '2026-12-28T00:00:00.000Z'),
  ('refer_action', 3, 'Follow Up With a Friend', 'Introduce a trusted friend, church member, or trader.', 250, '2026-12-28T00:00:00.000Z');

CREATE TABLE IF NOT EXISTS credit_store_configs (
  id TEXT PRIMARY KEY CHECK (id IN ('draw_entry', 'slot_boost', 'directory_boost')),
  sort_order INTEGER NOT NULL,
  name TEXT NOT NULL,
  description TEXT NOT NULL,
  effect_label TEXT NOT NULL,
  cost_credits_ngn INTEGER NOT NULL CHECK (cost_credits_ngn >= 0),
  updated_at TEXT NOT NULL
);

INSERT OR IGNORE INTO credit_store_configs (id, sort_order, name, description, effect_label, cost_credits_ngn, updated_at) VALUES
  ('draw_entry', 1, 'Extra Weekly Draw Entry', 'Adds 1 extra ticket to this week''s community draw.', '+1 ticket this week', 500, '2026-12-28T00:00:00.000Z'),
  ('slot_boost', 2, 'Contribution Slot Boost', 'Adds 2 extra contribution slots for today.', '+2 slots today', 500, '2026-12-28T00:00:00.000Z'),
  ('directory_boost', 3, 'Directory Shop Boost', 'Features your name or shop at the top of the directory for 7 days.', 'Featured for 7 days', 1000, '2026-12-28T00:00:00.000Z');
