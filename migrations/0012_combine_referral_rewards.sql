-- Migration 0012: Combine split referral rewards into 100% direct cash (₦6,000 / ₦12,000 / ₦18,000)
-- and retire weekly/monthly draw allocations from tier stake-flow and credit store.

UPDATE tier_configs
SET
  referral_instant_cash_ngn = referral_instant_cash_ngn + referral_activity_credits_ngn,
  referral_activity_credits_ngn = 0,
  stake_flow_reserve_pct = stake_flow_reserve_pct + stake_flow_draw_pct,
  stake_flow_draw_pct = 0,
  draw_label = CASE id
    WHEN 'elder' THEN 'Elder Priority Standing'
    WHEN 'agent' THEN 'Circle Leader Standing'
    ELSE 'Community Member Standing'
  END,
  updated_at = '2026-12-29T13:00:00.000Z'
WHERE referral_activity_credits_ngn > 0 OR stake_flow_draw_pct > 0;

UPDATE system_config
SET
  weekly_draw_prize_1_ngn = 0,
  weekly_draw_prize_2_ngn = 0,
  weekly_draw_prize_3_ngn = 0,
  monthly_grand_prize_ngn = 0,
  updated_at = '2026-12-29T13:00:00.000Z'
WHERE id = 'default';

DELETE FROM credit_store_configs WHERE id = 'draw_entry';
