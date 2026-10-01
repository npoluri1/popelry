-- =====================================================================
-- V10: Stage 5 — the provider webhook journal.
--
-- The signature-verified webhook transport needs three things the
-- payments table cannot carry:
--
--   1. Deduplication. Providers retry on any timeout, so the event's own
--      id is UNIQUE. The retry finds the row already there and is answered
--      without touching the payment service a second time.
--   2. An audit of what arrived. The raw payload is kept verbatim — this
--      is the evidence when a provider and our ledger disagree.
--   3. A dead-letter queue. An event that cannot be applied is stored
--      with status DEAD_LETTERED for operator replay, not discarded.
--
-- Append-only like every other money-path journal: corrections happen by
-- writing new rows (operator replay posts through the normal capture
-- path), never by rewriting history.
-- =====================================================================

CREATE TABLE provider_events (
  id                UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  provider          VARCHAR(40)  NOT NULL,
  -- The provider's own event id. The UNIQUE constraint is the dedup:
  -- a retried delivery resolves to the original row, never a second one.
  provider_event_id VARCHAR(120) NOT NULL UNIQUE,
  event_type        VARCHAR(80)  NOT NULL,
  -- Verbatim request body. Kept as text, not JSONB, because a rejected
  -- event may not parse at all — and an unparseable payload is exactly
  -- the one the operator needs to see.
  payload           TEXT         NOT NULL,
  -- RECEIVED    persisted, not yet applied
  -- PROCESSED   applied to the payment/ledger
  -- FAILED      authentic but not applicable (wrong state, unknown payment)
  -- DEAD_LETTERED rejected before verification or otherwise unactionable
  status            VARCHAR(20)  NOT NULL DEFAULT 'RECEIVED'
                      CHECK (status IN ('RECEIVED','PROCESSED','FAILED','DEAD_LETTERED')),
  receive_count     INT NOT NULL DEFAULT 0,
  created_at        TIMESTAMPTZ NOT NULL DEFAULT now(),
  processed_at      TIMESTAMPTZ
);

CREATE INDEX provider_events_status_idx ON provider_events (status, created_at DESC);
