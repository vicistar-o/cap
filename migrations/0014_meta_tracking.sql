-- Migration 0014: Meta Ads tracking config (Pixel, Domain Verification, Android WebView Breakout, Server CAPI),
-- member ad attribution columns, and CAPI delivery audit log.

ALTER TABLE system_config ADD COLUMN meta_pixel_enabled INTEGER NOT NULL DEFAULT 1;
ALTER TABLE system_config ADD COLUMN meta_pixel_id TEXT NOT NULL DEFAULT '';
ALTER TABLE system_config ADD COLUMN meta_domain_verification TEXT NOT NULL DEFAULT '';
ALTER TABLE system_config ADD COLUMN meta_iab_breakout_enabled INTEGER NOT NULL DEFAULT 1;
ALTER TABLE system_config ADD COLUMN meta_capi_enabled INTEGER NOT NULL DEFAULT 0;
ALTER TABLE system_config ADD COLUMN meta_capi_access_token TEXT NOT NULL DEFAULT '';
ALTER TABLE system_config ADD COLUMN meta_test_event_code TEXT NOT NULL DEFAULT '';

ALTER TABLE members ADD COLUMN meta_fbc TEXT;
ALTER TABLE members ADD COLUMN meta_fbp TEXT;
ALTER TABLE members ADD COLUMN meta_fbclid TEXT;
ALTER TABLE members ADD COLUMN utm_source TEXT;
ALTER TABLE members ADD COLUMN utm_medium TEXT;
ALTER TABLE members ADD COLUMN utm_campaign TEXT;
ALTER TABLE members ADD COLUMN utm_content TEXT;
ALTER TABLE members ADD COLUMN meta_client_ip TEXT;
ALTER TABLE members ADD COLUMN meta_user_agent TEXT;

CREATE TABLE IF NOT EXISTS meta_capi_logs (
  id TEXT PRIMARY KEY,
  event_id TEXT NOT NULL,
  event_name TEXT NOT NULL,
  member_id TEXT,
  pixel_id TEXT NOT NULL,
  value_ngn INTEGER,
  status TEXT NOT NULL CHECK (status IN ('sent', 'failed', 'skipped')),
  http_status INTEGER,
  response_summary TEXT,
  is_test INTEGER NOT NULL DEFAULT 0,
  created_at TEXT NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_meta_capi_logs_created ON meta_capi_logs(created_at DESC);
CREATE INDEX IF NOT EXISTS idx_meta_capi_logs_event ON meta_capi_logs(event_id, event_name);
