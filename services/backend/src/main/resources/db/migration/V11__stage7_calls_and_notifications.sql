-- Stage 7 — audio/video calls and notifications.

-- Device tokens for push delivery. One row per install, keyed by the provider
-- token itself: a device that re-registers (app restart, token rotation) updates
-- the same row rather than accumulating copies, and a token that Apple or Google
-- has already reassigned to a new install is moved to that user rather than left
-- delivering the previous person's notifications.
CREATE TABLE device_tokens (
  id           UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id      UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  platform     VARCHAR(10) NOT NULL CHECK (platform IN ('IOS','ANDROID','WEB')),
  token        VARCHAR(512) NOT NULL,
  locale       VARCHAR(10),
  app_version  VARCHAR(40),
  created_at   TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at   TIMESTAMPTZ NOT NULL DEFAULT now(),
  last_seen_at TIMESTAMPTZ,
  revoked_at   TIMESTAMPTZ
);

CREATE UNIQUE INDEX device_tokens_token_uidx ON device_tokens (token);
CREATE INDEX device_tokens_user_active_idx ON device_tokens (user_id) WHERE revoked_at IS NULL;

-- One open call per consultation. A second "start" while a call is already live
-- is a double-tap or a bug, and the database is the only place that can decide
-- it without a race between two application instances. Closed (ended) calls are
-- unbounded — a consultation may have many calls across reconnects.
CREATE UNIQUE INDEX calls_one_open_per_consultation_uidx
  ON calls (consultation_id) WHERE ended_at_server IS NULL;

CREATE INDEX calls_consultation_idx ON calls (consultation_id);
