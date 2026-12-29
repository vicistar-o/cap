-- Migration 0009: Store full Nigerian bank directory in D1 so users never wait on Korapay for bank lists

CREATE TABLE IF NOT EXISTS nigerian_banks (
  code TEXT PRIMARY KEY,
  name TEXT NOT NULL,
  slug TEXT NOT NULL,
  updated_at TEXT NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_nigerian_banks_name ON nigerian_banks(name ASC);
