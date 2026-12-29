-- Community Agent Program (CAP) Launch Circle Seed Data
-- Demo PIN for seeded accounts is: 5151 (PBKDF2-SHA256 100k iterations)
-- Operator/Elder login: +2348030000001 / PIN 5151

INSERT OR IGNORE INTO members (
  id, member_code, phone_e164, phone_verified_at, pin_hash, full_name, email,
  age_bracket, city_state, circle_type, circle_name, business_name, business_category,
  directory_listed, directory_boost_until, tier, status, role, capital_stake_ngn,
  referral_code, referred_by_id, cash_balance_ngn, locked_cash_ngn, credit_balance_ngn,
  bank_code, bank_name, account_number, account_name, bank_verified,
  physical_card_status, physical_card_address, activated_at, refund_eligible_at, created_at, updated_at
) VALUES
(
  'm-babatunde-0001', 'CAP-2026-0001', '+2348030000001', '2026-09-15T09:00:00.000Z',
  'pbkdf2:100000:636170323032366c61756e636873616c7431:6fa3617e873cf624a9d40a17260f0f0dd06b4388f0edaaf4120f39dbb9e29b2c',
  'Elder Babatunde Okafor', 'babatunde@cap-circle.ng',
  '60-69', 'Surulere, Lagos', 'church', 'St. Jude''s Elders Fellowship',
  'Okafor & Sons Textiles', 'Fabrics & Lace', 1, '2027-01-15T00:00:00.000Z',
  'elder', 'active', 'operator', 90000,
  'ELDER-BABA', NULL, 42500, 10000, 14500,
  '058', 'Guaranty Trust Bank (GTBank)', '0123456789', 'BABATUNDE OKAFOR', 1,
  'delivered', '14 Adeniran Ogunsanya St, Surulere, Lagos',
  '2026-09-15T09:00:00.000Z', '2026-12-14T09:00:00.000Z', '2026-09-15T08:30:00.000Z', '2026-12-27T18:00:00.000Z'
),
(
  'm-folake-0002', 'CAP-2026-0002', '+2348030000002', '2026-09-20T10:00:00.000Z',
  'pbkdf2:100000:636170323032366c61756e636873616c7431:6fa3617e873cf624a9d40a17260f0f0dd06b4388f0edaaf4120f39dbb9e29b2c',
  'Chief Mrs. Folake Adeyemi', 'folake@cap-circle.ng',
  '51-59', 'Bodija, Ibadan', 'market', 'Bodija Market Leaders Circle',
  'Iya Folake Provisions', 'Wholesale Groceries', 1, '2027-01-05T00:00:00.000Z',
  'elder', 'active', 'member', 90000,
  'FOLAKE-IB', 'm-babatunde-0001', 27000, 0, 9500,
  '011', 'First Bank of Nigeria', '3011223344', 'FOLAKE ADEYEMI', 1,
  'dispatched', 'Shop 22, Bodija Market Plaza, Ibadan',
  '2026-09-20T10:00:00.000Z', '2026-12-19T10:00:00.000Z', '2026-09-20T09:15:00.000Z', '2026-12-27T16:00:00.000Z'
),
(
  'm-musa-0003', 'CAP-2026-0003', '+2348030000003', '2026-10-05T11:00:00.000Z',
  'pbkdf2:100000:636170323032366c61756e636873616c7431:6fa3617e873cf624a9d40a17260f0f0dd06b4388f0edaaf4120f39dbb9e29b2c',
  'Alhaji Musa Danjuma', 'musa@cap-circle.ng',
  '60-69', 'Nassarawa, Kano', 'trade', 'Kano Merchants Cooperative',
  'Danjuma Grains & Spice', 'Agricultural Trade', 1, '2027-01-02T00:00:00.000Z',
  'agent', 'active', 'member', 45000,
  'MUSA-KAN', 'm-babatunde-0001', 18000, 0, 7200,
  '033', 'United Bank for Africa (UBA)', '2044556677', 'MUSA DANJUMA', 1,
  'not_applicable', NULL,
  '2026-10-05T11:00:00.000Z', '2027-01-03T11:00:00.000Z', '2026-10-05T10:20:00.000Z', '2026-12-27T15:00:00.000Z'
),
(
  'm-ngozi-0004', 'CAP-2026-0004', '+2348030000004', '2026-10-12T12:00:00.000Z',
  'pbkdf2:100000:636170323032366c61756e636873616c7431:6fa3617e873cf624a9d40a17260f0f0dd06b4388f0edaaf4120f39dbb9e29b2c',
  'Deaconess Ngozi Eze', 'ngozi@cap-circle.ng',
  '51-59', 'Independence Layout, Enugu', 'church', 'Grace Chapel Women Guild',
  'Ngozi Catering & Events', 'Catering & Baking', 1, NULL,
  'agent', 'active', 'member', 45000,
  'NGOZI-ENU', 'm-folake-0002', 9000, 0, 4800,
  '057', 'Zenith Bank', '2155667788', 'NGOZI EZE', 1,
  'not_applicable', NULL,
  '2026-10-12T12:00:00.000Z', '2027-01-10T12:00:00.000Z', '2026-10-12T11:00:00.000Z', '2026-12-27T12:00:00.000Z'
),
(
  'm-samuel-0005', 'CAP-2026-0005', '+2348030000005', '2026-11-02T09:30:00.000Z',
  'pbkdf2:100000:636170323032366c61756e636873616c7431:6fa3617e873cf624a9d40a17260f0f0dd06b4388f0edaaf4120f39dbb9e29b2c',
  'Pa Samuel Ogunleye', 'samuel@cap-circle.ng',
  '70+', 'Ibara, Abeokuta', 'retiree', 'Ogun Pensioners Fellowship',
  'Ogunleye Bookshop', 'Educational Supplies', 1, NULL,
  'starter', 'active', 'member', 15000,
  'PA-SAMUEL', 'm-babatunde-0001', 4500, 0, 2600,
  '044', 'Access Bank', '0677889900', 'SAMUEL OGUNLEYE', 1,
  'not_applicable', NULL,
  '2026-11-02T09:30:00.000Z', '2027-01-31T09:30:00.000Z', '2026-11-02T09:00:00.000Z', '2026-12-27T10:00:00.000Z'
),
(
  'm-zainab-0006', 'CAP-2026-0006', '+2348030000006', '2026-11-18T14:00:00.000Z',
  'pbkdf2:100000:636170323032366c61756e636873616c7431:6fa3617e873cf624a9d40a17260f0f0dd06b4388f0edaaf4120f39dbb9e29b2c',
  'Hajiya Zainab Ibrahim', 'zainab@cap-circle.ng',
  '51-59', 'Barnawa, Kaduna', 'market', 'Kaduna Central Traders Union',
  'Zainab Tailoring House', 'Fashion & Tailoring', 1, NULL,
  'agent', 'active', 'member', 45000,
  'ZAINAB-KD', 'm-musa-0003', 11500, 0, 3900,
  '214', 'First City Monument Bank (FCMB)', '5511223344', 'ZAINAB IBRAHIM', 1,
  'not_applicable', NULL,
  '2026-11-18T14:00:00.000Z', '2027-02-16T14:00:00.000Z', '2026-11-18T13:30:00.000Z', '2026-12-27T09:00:00.000Z'
),
(
  'm-grace-0007', 'CAP-2026-0007', '+2348030000007', '2026-12-24T11:00:00.000Z',
  'pbkdf2:100000:636170323032366c61756e636873616c7431:6fa3617e873cf624a9d40a17260f0f0dd06b4388f0edaaf4120f39dbb9e29b2c',
  'Madam Grace Bassey', 'grace@cap-circle.ng',
  '60-69', 'Ekorinim, Calabar', 'community', 'Cross River Sisters Circle',
  'Bassey Fresh Produce', 'Food & Spices', 1, NULL,
  'starter', 'active', 'member', 15000,
  'GRACE-CAL', 'm-babatunde-0001', 0, 0, 600,
  '070', 'Fidelity Bank', '6012345678', 'GRACE BASSEY', 1,
  'not_applicable', NULL,
  '2026-12-24T11:00:00.000Z', '2027-03-24T11:00:00.000Z', '2026-12-24T10:30:00.000Z', '2026-12-27T11:00:00.000Z'
);

-- Seed 2-level referral tree
INSERT OR IGNORE INTO referrals (
  id, referrer_id, referred_id, referrer_tier, referred_tier,
  is_self_referral, self_referral_reason, instant_amount_ngn, instant_paid_as, instant_released_at,
  activity_bonus_ngn, activity_bonus_status, activity_window_ends_at, activity_bonus_released_at, created_at
) VALUES
('ref-001', 'm-babatunde-0001', 'm-folake-0002', 'elder', 'elder', 0, NULL, 12000, 'cash', '2026-09-20T10:00:00.000Z', 6000, 'released', '2026-09-27T10:00:00.000Z', '2026-09-27T11:00:00.000Z', '2026-09-20T10:00:00.000Z'),
('ref-002', 'm-babatunde-0001', 'm-musa-0003', 'elder', 'agent', 0, NULL, 12000, 'cash', '2026-10-05T11:00:00.000Z', 6000, 'released', '2026-10-12T11:00:00.000Z', '2026-10-12T12:00:00.000Z', '2026-10-05T11:00:00.000Z'),
('ref-003', 'm-folake-0002', 'm-ngozi-0004', 'elder', 'agent', 0, NULL, 12000, 'cash', '2026-10-12T12:00:00.000Z', 6000, 'released', '2026-10-19T12:00:00.000Z', '2026-10-19T12:30:00.000Z', '2026-10-12T12:00:00.000Z'),
('ref-004', 'm-babatunde-0001', 'm-samuel-0005', 'elder', 'starter', 0, NULL, 12000, 'cash', '2026-11-02T09:30:00.000Z', 6000, 'released', '2026-11-09T09:30:00.000Z', '2026-11-09T10:00:00.000Z', '2026-11-02T09:30:00.000Z'),
('ref-005', 'm-musa-0003', 'm-zainab-0006', 'agent', 'agent', 0, NULL, 9000, 'cash', '2026-11-18T14:00:00.000Z', 3000, 'released', '2026-11-25T14:00:00.000Z', '2026-11-25T14:30:00.000Z', '2026-11-18T14:00:00.000Z'),
('ref-006', 'm-babatunde-0001', 'm-grace-0007', 'elder', 'starter', 0, NULL, 12000, 'cash', '2026-12-24T11:00:00.000Z', 6000, 'locked', '2026-12-31T11:00:00.000Z', NULL, '2026-12-24T11:00:00.000Z');

-- Seed sample contributions so Grace shows 2/3 onboarding progress & Babatunde has prior history
INSERT OR IGNORE INTO daily_contributions (id, member_id, action_type, wat_date, wat_week, credits_earned_ngn, note, created_at) VALUES
('dc-001', 'm-grace-0007', 'checkin', '2026-12-25', '2026-W52', 150, 'First morning check-in', '2026-12-25T08:10:00.000Z'),
('dc-002', 'm-grace-0007', 'share', '2026-12-26', '2026-W52', 200, 'Shared invitation poster to Sisters Circle', '2026-12-26T10:20:00.000Z'),
('dc-003', 'm-babatunde-0001', 'checkin', '2026-12-22', '2026-W52', 150, 'Checked in with St. Jude''s circle', '2026-12-22T07:30:00.000Z'),
('dc-004', 'm-babatunde-0001', 'share', '2026-12-23', '2026-W52', 200, 'Shared Wednesday payout proof', '2026-12-23T09:15:00.000Z'),
('dc-005', 'm-babatunde-0001', 'refer_action', '2026-12-24', '2026-W52', 250, 'Introduced Madam Grace Bassey', '2026-12-24T10:00:00.000Z'),
('dc-006', 'm-folake-0002', 'checkin', '2026-12-23', '2026-W52', 150, 'Bodija circle morning check-in', '2026-12-23T08:00:00.000Z'),
('dc-007', 'm-folake-0002', 'share', '2026-12-24', '2026-W52', 200, 'Shared poster with market traders', '2026-12-24T12:00:00.000Z'),
('dc-008', 'm-folake-0002', 'refer_action', '2026-12-25', '2026-W52', 250, 'Followed up with church group', '2026-12-25T14:00:00.000Z'),
('dc-009', 'm-musa-0003', 'checkin', '2026-12-23', '2026-W52', 150, 'Morning check-in', '2026-12-23T07:45:00.000Z'),
('dc-010', 'm-musa-0003', 'share', '2026-12-24', '2026-W52', 200, 'Shared in cooperative group', '2026-12-24T11:30:00.000Z'),
('dc-011', 'm-musa-0003', 'checkin', '2026-12-25', '2026-W52', 150, 'Morning check-in', '2026-12-25T08:00:00.000Z');

-- Seed sample cash and credit ledgers
INSERT OR IGNORE INTO cash_ledger (id, member_id, delta_ngn, balance_after_ngn, entry_type, reference_id, description, created_at) VALUES
('cl-001', 'm-babatunde-0001', 12000, 12000, 'referral_instant', 'ref-001', 'Instant referral reward — Chief Mrs. Folake Adeyemi', '2026-09-20T10:00:00.000Z'),
('cl-002', 'm-babatunde-0001', 12000, 24000, 'referral_instant', 'ref-002', 'Instant referral reward — Alhaji Musa Danjuma', '2026-10-05T11:00:00.000Z'),
('cl-003', 'm-babatunde-0001', 12000, 36000, 'referral_instant', 'ref-004', 'Instant referral reward — Pa Samuel Ogunleye', '2026-11-02T09:30:00.000Z'),
('cl-004', 'm-babatunde-0001', 12000, 48000, 'referral_instant', 'ref-006', 'Instant referral reward — Madam Grace Bassey', '2026-12-24T11:00:00.000Z'),
('cl-005', 'm-babatunde-0001', -10000, 38000, 'growth_lock', 'gl-001', 'Optional 30-day Growth Lock (+10% credits awarded)', '2026-12-15T10:00:00.000Z'),
('cl-006', 'm-babatunde-0001', 25000, 63000, 'draw_prize', 'dw-001', 'Weekly Community Draw #1 Winner (2026-W52)', '2026-12-26T17:00:00.000Z'),
('cl-007', 'm-babatunde-0001', -20500, 42500, 'payout_request', 'pay-001', 'Wednesday payout batch — GTBank 0123456789', '2026-12-23T09:00:00.000Z');

INSERT OR IGNORE INTO credit_ledger (id, member_id, delta_ngn, balance_after_ngn, entry_type, reference_id, description, created_at) VALUES
('crl-001', 'm-babatunde-0001', 6000, 6000, 'referral_activity_bonus', 'ref-001', 'Activity bonus grown — Folake completed 3+ contributions', '2026-09-27T11:00:00.000Z'),
('crl-002', 'm-babatunde-0001', 1000, 7000, 'team_drip', 'ref-003', 'Team drip — Chief Mrs. Folake Adeyemi earned a referral reward', '2026-10-12T12:00:00.000Z'),
('crl-003', 'm-babatunde-0001', 6000, 13000, 'referral_activity_bonus', 'ref-002', 'Activity bonus grown — Musa completed 3+ contributions', '2026-10-12T12:00:00.000Z'),
('crl-004', 'm-babatunde-0001', 1000, 14000, 'team_drip', 'ref-005', 'Team drip — Alhaji Musa Danjuma earned a referral reward', '2026-11-18T14:00:00.000Z'),
('crl-005', 'm-babatunde-0001', 1000, 15000, 'growth_lock_bonus', 'gl-001', '10% Growth Lock bonus credits', '2026-12-15T10:00:00.000Z'),
('crl-006', 'm-babatunde-0001', -500, 14500, 'credit_store_draw_entry', 'de-001', 'Extra weekly draw ticket', '2026-12-24T15:00:00.000Z');

-- Seed an active 30-day growth lock for Elder Babatunde
INSERT OR IGNORE INTO growth_locks (id, member_id, principal_ngn, bonus_credits_ngn, status, locked_at, unlocks_at, released_at, created_at) VALUES
('gl-001', 'm-babatunde-0001', 10000, 1000, 'active', '2026-12-15T10:00:00.000Z', '2027-01-14T10:00:00.000Z', NULL, '2026-12-15T10:00:00.000Z');

-- Seed paid Wednesday payouts for public Weekly Proof
INSERT OR IGNORE INTO payout_requests (
  id, member_id, amount_ngn, bank_code, bank_name, account_number, account_name,
  status, requires_manual_review, scheduled_batch_date, korapay_reference, korapay_response,
  reviewed_by, reviewed_at, review_note, paid_at, created_at
) VALUES
('pay-001', 'm-babatunde-0001', 20500, '058', 'Guaranty Trust Bank (GTBank)', '0123456789', 'BABATUNDE OKAFOR', 'paid', 1, '2026-12-23', 'CAP-PAY-SEED-001', 'sandbox_ledger_settlement', 'm-babatunde-0001', '2026-12-22T14:00:00.000Z', 'Verified Elder payout', '2026-12-23T09:15:00.000Z', '2026-12-21T16:00:00.000Z'),
('pay-002', 'm-folake-0002', 12000, '011', 'First Bank of Nigeria', '3011223344', 'FOLAKE ADEYEMI', 'paid', 0, '2026-12-23', 'CAP-PAY-SEED-002', 'sandbox_ledger_settlement', NULL, NULL, NULL, '2026-12-23T09:16:00.000Z', '2026-12-21T18:00:00.000Z'),
('pay-003', 'm-musa-0003', 9000, '033', 'United Bank for Africa (UBA)', '2044556677', 'MUSA DANJUMA', 'paid', 0, '2026-12-23', 'CAP-PAY-SEED-003', 'sandbox_ledger_settlement', NULL, NULL, NULL, '2026-12-23T09:17:00.000Z', '2026-12-22T09:00:00.000Z'),
('pay-004', 'm-samuel-0005', 4500, '044', 'Access Bank', '0677889900', 'SAMUEL OGUNLEYE', 'paid', 0, '2026-12-23', 'CAP-PAY-SEED-004', 'sandbox_ledger_settlement', NULL, NULL, NULL, '2026-12-23T09:18:00.000Z', '2026-12-22T11:30:00.000Z');

-- Seed completed weekly draw (2026-W52)
INSERT OR IGNORE INTO draws (id, draw_type, period_key, title, prize_pool_ngn, status, executed_at, created_at) VALUES
('draw-2026-W52', 'weekly', '2026-W52', 'Weekly Community Draw — Week 52', 40000, 'completed', '2026-12-26T17:00:00.000Z', '2026-12-21T00:00:00.000Z');

INSERT OR IGNORE INTO draw_winners (id, draw_id, member_id, member_display_name, member_tier, member_city, rank, prize_ngn, payout_note, created_at) VALUES
('dw-001', 'draw-2026-W52', 'm-babatunde-0001', 'Elder Babatunde O.', 'elder', 'Lagos', 1, 25000, 'Credited to cash balance — Wednesday batch ready', '2026-12-26T17:00:00.000Z'),
('dw-002', 'draw-2026-W52', 'm-folake-0002', 'Chief Mrs. Folake A.', 'elder', 'Ibadan', 2, 10000, 'Credited to cash balance — Wednesday batch ready', '2026-12-26T17:00:00.000Z'),
('dw-003', 'draw-2026-W52', 'm-musa-0003', 'Alhaji Musa D.', 'agent', 'Kano', 3, 5000, 'Credited to cash balance — Wednesday batch ready', '2026-12-26T17:00:00.000Z');
