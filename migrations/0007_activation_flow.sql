-- Migration 0007: Activation flow toggles in system_config, member payout/alert prefs, and activation_inquiries desk

ALTER TABLE system_config ADD COLUMN activation_text_enabled INTEGER NOT NULL DEFAULT 1;
ALTER TABLE system_config ADD COLUMN activation_compact_text_enabled INTEGER NOT NULL DEFAULT 1;
ALTER TABLE system_config ADD COLUMN activation_audio_enabled INTEGER NOT NULL DEFAULT 0;
ALTER TABLE system_config ADD COLUMN activation_audio_url TEXT NOT NULL DEFAULT '/audio/final-cta.mp3';

ALTER TABLE members ADD COLUMN payout_preference TEXT CHECK (payout_preference IN ('bank', 'wallet'));
ALTER TABLE members ADD COLUMN alert_channel TEXT CHECK (alert_channel IN ('whatsapp', 'sms', 'email'));
ALTER TABLE members ADD COLUMN alert_contact TEXT;

CREATE TABLE IF NOT EXISTS activation_inquiries (
  id TEXT PRIMARY KEY,
  member_id TEXT NOT NULL REFERENCES members(id),
  question TEXT NOT NULL,
  has_voice_note INTEGER NOT NULL DEFAULT 0,
  voice_duration_sec INTEGER NOT NULL DEFAULT 0,
  voice_mime TEXT,
  voice_data_url TEXT,
  contact_info TEXT,
  source TEXT NOT NULL DEFAULT 'activation_flow',
  created_at TEXT NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_activation_inquiries_member ON activation_inquiries(member_id, created_at DESC);
