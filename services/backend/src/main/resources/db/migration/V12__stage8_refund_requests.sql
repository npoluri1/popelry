-- Stage 8 — customer-initiated refund requests.
--
-- Stage 5 refunds are staff-only: an operator posts a reversing entry directly. This adds the
-- customer's side — a request that carries eligibility and lands in a queue — without giving the
-- customer any ability to move money. Approval still routes through the Stage 5 refund operation,
-- so the ledger invariants are unchanged.
CREATE TABLE refund_requests (
  id                    UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  booking_id            UUID NOT NULL REFERENCES bookings(id) ON DELETE CASCADE,
  payment_id            UUID NOT NULL REFERENCES payments(id),
  requested_by          UUID NOT NULL REFERENCES users(id),
  -- Same vocabulary as refunds.reason, so approval can hand the code straight to the money path.
  reason                VARCHAR(60) NOT NULL
                          CHECK (reason IN ('TECHNICAL_FAILURE','EXPERT_NO_SHOW','CUSTOMER_CANCELLATION',
                                            'DUPLICATE_PAYMENT','SERVICE_DISPUTE','UNAUTHORIZED')),
  description           TEXT,
  amount_minor          BIGINT NOT NULL CHECK (amount_minor > 0),
  expert_reversal_minor BIGINT NOT NULL DEFAULT 0,
  state                 VARCHAR(20) NOT NULL DEFAULT 'PENDING'
                          CHECK (state IN ('PENDING','APPROVED','REJECTED','WITHDRAWN')),
  -- Computed by policy when the request is made, so the queue shows what was actually eligible
  -- rather than re-deriving it at decision time against a payment that may have changed.
  eligibility           VARCHAR(20) NOT NULL
                          CHECK (eligibility IN ('ELIGIBLE','NOT_ELIGIBLE')),
  decided_by            UUID REFERENCES users(id),
  decided_at            TIMESTAMPTZ,
  decision_notes        TEXT,
  refund_id             UUID REFERENCES refunds(id),
  created_at            TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE INDEX refund_requests_state_idx ON refund_requests (state, created_at DESC);
CREATE INDEX refund_requests_requester_idx ON refund_requests (requested_by, created_at DESC);

-- One open request per booking. A customer who wants more can withdraw and re-request; two
-- pending requests for the same money is a race an operator should never have to adjudicate.
CREATE UNIQUE INDEX refund_requests_one_open_per_booking_uidx
  ON refund_requests (booking_id) WHERE state = 'PENDING';
