-- Migration 0008: Comprehensive per-member funnel telemetry & live materialized state

CREATE TABLE IF NOT EXISTS member_telemetry_events (
  id TEXT PRIMARY KEY,
  member_id TEXT NOT NULL REFERENCES members(id),
  flow_session_id TEXT NOT NULL,
  attempt_id TEXT,
  seq INTEGER NOT NULL,
  event_name TEXT NOT NULL,
  category TEXT NOT NULL,
  direction TEXT CHECK (direction IN ('forward', 'back', 'neutral')),
  step_name TEXT,
  from_step TEXT,
  to_step TEXT,
  step_number INTEGER,
  step_duration_ms INTEGER,
  time_since_open_ms INTEGER,
  device_class TEXT,
  viewport TEXT,
  referrer_path TEXT,
  user_agent TEXT,
  metadata_json TEXT NOT NULL DEFAULT '{}',
  client_ts TEXT NOT NULL,
  created_at TEXT NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_telemetry_member_time ON member_telemetry_events(member_id, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_telemetry_session_seq ON member_telemetry_events(flow_session_id, seq ASC);
CREATE INDEX IF NOT EXISTS idx_telemetry_event_time ON member_telemetry_events(event_name, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_telemetry_step_time ON member_telemetry_events(step_name, created_at DESC);

CREATE TABLE IF NOT EXISTS member_funnel_state (
  member_id TEXT PRIMARY KEY REFERENCES members(id),
  last_flow_session_id TEXT,
  last_attempt_id TEXT,
  last_event_name TEXT,
  last_category TEXT,
  current_step TEXT,
  max_step_reached TEXT,
  max_step_depth INTEGER NOT NULL DEFAULT 0,
  total_events INTEGER NOT NULL DEFAULT 0,
  total_sessions INTEGER NOT NULL DEFAULT 0,
  total_flow_opens INTEGER NOT NULL DEFAULT 0,
  total_back_navigations INTEGER NOT NULL DEFAULT 0,
  total_hardware_backs INTEGER NOT NULL DEFAULT 0,
  total_exit_attempts INTEGER NOT NULL DEFAULT 0,
  total_skips INTEGER NOT NULL DEFAULT 0,
  total_inquiries_submitted INTEGER NOT NULL DEFAULT 0,
  payout_method TEXT,
  bank_name TEXT,
  bank_code TEXT,
  account_last4 TEXT,
  bank_verified INTEGER NOT NULL DEFAULT 0,
  verified_account_name TEXT,
  bank_verify_attempts INTEGER NOT NULL DEFAULT 0,
  bank_verify_failures INTEGER NOT NULL DEFAULT 0,
  notif_channel TEXT,
  contact_preview TEXT,
  reader_opened_count INTEGER NOT NULL DEFAULT 0,
  reader_max_scroll_pct INTEGER NOT NULL DEFAULT 0,
  reader_early_locked_taps INTEGER NOT NULL DEFAULT 0,
  reader_completed INTEGER NOT NULL DEFAULT 0,
  audio_play_count INTEGER NOT NULL DEFAULT 0,
  audio_pause_count INTEGER NOT NULL DEFAULT 0,
  audio_scrub_count INTEGER NOT NULL DEFAULT 0,
  audio_max_position_sec INTEGER NOT NULL DEFAULT 0,
  audio_error_count INTEGER NOT NULL DEFAULT 0,
  audio_qualified INTEGER NOT NULL DEFAULT 0,
  last_selected_tier TEXT,
  checkout_init_count INTEGER NOT NULL DEFAULT 0,
  checkout_open_count INTEGER NOT NULL DEFAULT 0,
  last_payment_reference TEXT,
  last_payment_status TEXT,
  device_class TEXT,
  last_viewport TEXT,
  total_time_in_flow_ms INTEGER NOT NULL DEFAULT 0,
  first_seen_at TEXT NOT NULL,
  last_seen_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_funnel_state_max_depth ON member_funnel_state(max_step_depth DESC, last_seen_at DESC);
CREATE INDEX IF NOT EXISTS idx_funnel_state_last_seen ON member_funnel_state(last_seen_at DESC);
