-- Stage 9 — retention enforcement and data-subject rights.
--
-- Two things here, and both are about making a sweep or an erasure cheap enough to be safe:
--
--  1. Indexes on the age column of every dataset a retention job touches. Without them the nightly
--     sweep is a sequential scan of messages and ai_messages, which on a growing table is the
--     outage the batched delete in RetentionService exists to avoid.
--
--  2. `users.anonymized_at` and `users.erasure_reason`. Erasure cannot physically delete a user
--     row: ledger_entries, audit_logs and consent evidence all reference it, and those are
--     append-only by trigger. So erasure marks the identity as gone and blanks the personal
--     columns, and the marker has to be a column rather than something inferred from email being
--     NULL — "is this account erased?" must be answerable without reading the PII it erased.

-- --- Retention sweep indexes -------------------------------------------------
-- Partial, so each index holds only the rows the sweep is actually looking for: the undeleted
-- tail. An index over every historical row would be larger than the useful part of it.

CREATE INDEX messages_retention_idx ON messages (created_at) WHERE deleted_at IS NULL;
CREATE INDEX attachments_retention_idx ON attachments (created_at);
-- ai_messages is partitioned by created_at, so partition pruning already does this work; the index
-- only has to order the surviving rows inside a partition.
CREATE INDEX ai_actions_retention_idx ON ai_actions (created_at);
CREATE INDEX expert_documents_retention_idx ON expert_documents (uploaded_at);
CREATE INDEX notifications_retention_idx ON notifications (created_at);
CREATE INDEX login_attempts_retention_idx ON login_attempts (created_at);
CREATE INDEX otp_challenges_retention_idx ON otp_challenges (created_at);
CREATE INDEX webauthn_challenges_retention_idx ON webauthn_challenges (created_at);
-- Refresh tokens are aged by expiry, not by issue: a token issued today and expiring in thirty
-- days must not be swept while it is still usable.
CREATE INDEX refresh_tokens_expiry_idx ON refresh_tokens (expires_at) WHERE revoked_at IS NULL;

-- --- Erasure markers ----------------------------------------------------------

ALTER TABLE users ADD COLUMN anonymized_at TIMESTAMPTZ;
ALTER TABLE users ADD COLUMN erasure_reason VARCHAR(60);
ALTER TABLE users ADD COLUMN erasure_request_id UUID REFERENCES data_requests(id);

-- Partial unique index on the request that caused an erasure. One erasure request erases one
-- account; without this a replayed request could point two different accounts at one record.
CREATE UNIQUE INDEX users_erasure_request_uidx
  ON users (erasure_request_id) WHERE erasure_request_id IS NOT NULL;

-- Compliance queries ask "how many accounts have been erased?" — a count over users, not a scan.
CREATE INDEX users_anonymized_idx ON users (anonymized_at) WHERE anonymized_at IS NOT NULL;

-- --- Data-subject request tracking --------------------------------------------
-- `data_requests` came from V1 with the vocabulary but no operational columns: no export artefact,
-- no rejection reason code, and no record of who decided. Without them a DSAR queue is a list of
-- rows that says only "RECEIVED" until someone finishes by hand, in a tool nobody can see.

ALTER TABLE data_requests
  ADD COLUMN export_artifact_key TEXT,
  ADD COLUMN rejection_reason VARCHAR(60),
  ADD COLUMN decided_at TIMESTAMPTZ;

-- A request that is still open is the one thing an operator must not lose, and the queue is
-- ordered by it.
CREATE INDEX data_requests_open_idx
  ON data_requests (due_at) WHERE status IN ('RECEIVED','IN_PROGRESS');

-- --- Per-country emergency number provenance ---------------------------------
-- COMPLIANCE_MATRIX §4 requires emergency routing per country. MASTER_PLAN §2 calls it
-- configuration, which is right — but "configuration" without a record of where the value came
-- from and when it was last confirmed is a number someone typed once and never checked again.
-- A wrong emergency number is one of the few pieces of data in this system that can hurt someone
-- physically, so the provenance travels with the number.

ALTER TABLE country_config
  ADD COLUMN emergency_verified_at TIMESTAMPTZ,
  ADD COLUMN emergency_verified_by VARCHAR(80),
  ADD COLUMN emergency_source VARCHAR(160),
  -- FALSE means "known to be unverified". The absence of a verified_at is already ambiguous
  -- between "never checked" and "checked and found stale", so the state is explicit.
  ADD COLUMN emergency_verified BOOLEAN NOT NULL DEFAULT FALSE;

-- The intake path reads this on every emergency response. A row with no verification must not look
-- like a row that passed, and the two states need to be distinguishable by a query alone.
CREATE INDEX country_config_emergency_unverified_idx
  ON country_config (country_code) WHERE emergency_verified = FALSE;
