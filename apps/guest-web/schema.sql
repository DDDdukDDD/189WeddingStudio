-- 189 Wedding Studio — Cloudflare D1 Schema (Phases 1, 2 & 3)
-- Run once in Cloudflare Dashboard -> D1 -> Console (or via wrangler d1 execute)

CREATE TABLE IF NOT EXISTS studios (
  id TEXT PRIMARY KEY,
  name TEXT NOT NULL,
  credit_text TEXT NOT NULL DEFAULT '189 Wedding Studio',
  domain_slug TEXT UNIQUE,
  default_retention_days INTEGER NOT NULL DEFAULT 30,
  theme_accent TEXT NOT NULL DEFAULT '#9E7C44',
  created_at TEXT NOT NULL
);

INSERT OR IGNORE INTO studios (id, name, credit_text, domain_slug, default_retention_days, theme_accent, created_at)
VALUES ('studio-default', '189 Wedding Studio', '189 Wedding Studio', '189', 30, '#9E7C44', datetime('now'));

CREATE TABLE IF NOT EXISTS events (
  id TEXT PRIMARY KEY,
  studio_id TEXT NOT NULL DEFAULT 'studio-default',
  name TEXT NOT NULL,
  date_text TEXT NOT NULL DEFAULT '',
  studio_credit TEXT NOT NULL DEFAULT '189 Wedding Studio',
  theme_accent TEXT NOT NULL DEFAULT '#9E7C44',
  template_id TEXT NOT NULL DEFAULT 'postcard-signature',
  folders_json TEXT NOT NULL DEFAULT '["พิธีเช้า","Backdrop","ฉลองเย็น","After-Party"]',
  show_custom_text INTEGER NOT NULL DEFAULT 1,
  title TEXT NOT NULL DEFAULT '',
  subtitle TEXT NOT NULL DEFAULT '',
  footer_text TEXT NOT NULL DEFAULT 'ขอบคุณที่มาร่วมงานของเราสองคน',
  watermark_enabled INTEGER NOT NULL DEFAULT 1,
  pdpa_enabled INTEGER NOT NULL DEFAULT 1,
  cover_key TEXT,
  logo_key TEXT,
  retention_days INTEGER NOT NULL DEFAULT 30,
  expires_at TEXT,
  created_at TEXT NOT NULL,
  archived_at TEXT
);

CREATE INDEX IF NOT EXISTS idx_events_studio ON events(studio_id, created_at DESC);

CREATE TABLE IF NOT EXISTS source_photos (
  id TEXT PRIMARY KEY,
  event_id TEXT NOT NULL,
  folder TEXT NOT NULL DEFAULT '',
  r2_key TEXT NOT NULL,
  thumb_key TEXT NOT NULL,
  filename TEXT NOT NULL DEFAULT 'photo.jpg',
  size_bytes INTEGER NOT NULL DEFAULT 0,
  width INTEGER NOT NULL DEFAULT 0,
  height INTEGER NOT NULL DEFAULT 0,
  origin TEXT NOT NULL DEFAULT 'cloud',
  created_at TEXT NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_photos_event ON source_photos(event_id, created_at DESC);

CREATE TABLE IF NOT EXISTS strips (
  id TEXT PRIMARY KEY,
  uuid TEXT UNIQUE NOT NULL,
  event_id TEXT NOT NULL,
  template_id TEXT NOT NULL,
  folder TEXT NOT NULL DEFAULT '',
  strip_r2_key TEXT NOT NULL,
  print_r2_key TEXT,
  meta_r2_key TEXT NOT NULL,
  strip_bytes INTEGER NOT NULL DEFAULT 0,
  print_bytes INTEGER NOT NULL DEFAULT 0,
  filter TEXT NOT NULL DEFAULT 'original',
  created_at TEXT NOT NULL,
  deleted_at TEXT
);

CREATE INDEX IF NOT EXISTS idx_strips_event ON strips(event_id, created_at DESC);

-- Phase 2: Hybrid Cloud Print Queue
CREATE TABLE IF NOT EXISTS print_queue (
  id TEXT PRIMARY KEY,
  studio_id TEXT NOT NULL DEFAULT 'studio-default',
  event_id TEXT NOT NULL,
  strip_uuid TEXT NOT NULL,
  print_r2_key TEXT NOT NULL,
  copies INTEGER NOT NULL DEFAULT 1,
  width_px INTEGER NOT NULL DEFAULT 1200,
  height_px INTEGER NOT NULL DEFAULT 1800,
  dpi INTEGER NOT NULL DEFAULT 300,
  status TEXT NOT NULL DEFAULT 'queued',
  requested_by TEXT NOT NULL DEFAULT 'staff',
  claimed_by TEXT,
  error_msg TEXT,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_print_queue_status ON print_queue(status, created_at ASC);

-- Phase 2: Hybrid Bridge Heartbeat State
CREATE TABLE IF NOT EXISTS bridge_state (
  id TEXT PRIMARY KEY,
  studio_id TEXT NOT NULL DEFAULT 'studio-default',
  printer_name TEXT NOT NULL DEFAULT 'MOCK_PRINTER',
  printer_mode TEXT NOT NULL DEFAULT 'mock',
  paper_remaining INTEGER NOT NULL DEFAULT 700,
  paper_capacity INTEGER NOT NULL DEFAULT 700,
  ftp_running INTEGER NOT NULL DEFAULT 0,
  ftp_port INTEGER NOT NULL DEFAULT 2121,
  active_event_id TEXT,
  last_seen_at TEXT NOT NULL
);

-- Security: Sessions & Rate Limiting
CREATE TABLE IF NOT EXISTS sessions (
  token_hash TEXT PRIMARY KEY,
  role TEXT NOT NULL,
  studio_id TEXT NOT NULL DEFAULT 'studio-default',
  expires_at INTEGER NOT NULL,
  created_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS auth_attempts (
  ip TEXT PRIMARY KEY,
  fail_count INTEGER NOT NULL DEFAULT 0,
  window_start INTEGER NOT NULL
);
