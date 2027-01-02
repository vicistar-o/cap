-- Migration 0015: Editable discount anchor price for final activation step & Starter entry price (₦15,000 -> ₦11,000)

ALTER TABLE system_config ADD COLUMN activation_anchor_price_ngn INTEGER NOT NULL DEFAULT 15000;

UPDATE tier_configs
SET stake_ngn = 11000,
    updated_at = '2027-01-02T00:00:00.000Z'
WHERE id = 'starter';
