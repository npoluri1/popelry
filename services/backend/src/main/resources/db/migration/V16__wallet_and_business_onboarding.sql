-- Wallet (demo credit balance) and business onboarding — MVP showcase.
--
-- The wallet is deliberately NOT the ledger. The double-entry ledger (Stage 5)
-- remains the source of truth for booking money; this wallet holds promotional
-- credit a customer can spend in the product, and its rows are plain mutable
-- balance state with an append-only transaction log. Wiring credit spend into
-- the ledger is a Stage 11 item and must not be faked by writing ledger entries
-- here.

CREATE TABLE wallets (
  user_id       UUID PRIMARY KEY REFERENCES users(id) ON DELETE CASCADE,
  currency      CHAR(3) NOT NULL CHECK (currency IN ('INR', 'SGD')),
  balance_minor BIGINT NOT NULL DEFAULT 0 CHECK (balance_minor >= 0),
  created_at    TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at    TIMESTAMPTZ NOT NULL DEFAULT now()
);

-- Append-only. balance_after_minor is the running balance at the time of the
-- entry, so a statement can be reconciled without replaying the log.
CREATE TABLE wallet_transactions (
  id                  UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id             UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  type                VARCHAR(20) NOT NULL
                        CHECK (type IN ('SIGNUP_CREDIT', 'TOPUP', 'ADJUSTMENT')),
  amount_minor        BIGINT NOT NULL,
  balance_after_minor BIGINT NOT NULL CHECK (balance_after_minor >= 0),
  currency            CHAR(3) NOT NULL,
  -- The idempotency key of a top-up. NULLs are distinct, so entries without a
  -- reference (sign-up credit) do not collide with each other.
  client_reference    VARCHAR(80),
  description         VARCHAR(200),
  created_at          TIMESTAMPTZ NOT NULL DEFAULT now(),
  UNIQUE (user_id, client_reference)
);

CREATE INDEX wallet_transactions_user_created_idx
  ON wallet_transactions (user_id, created_at DESC);

COMMENT ON TABLE wallets IS
  'Promotional credit balance. Demo MVP: signup credit + top-up only; ledger integration pending.';
COMMENT ON COLUMN wallet_transactions.client_reference IS
  'Caller-supplied idempotency key. A replayed reference must never double-credit.';

-- Business signup funnel (Stage 10 F5). One application per user, upserted as
-- the applicant moves through the form, exactly like expert onboarding.
CREATE TABLE business_applications (
  id            UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id       UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  company_name  VARCHAR(120) NOT NULL,
  contact_name  VARCHAR(120) NOT NULL,
  email         VARCHAR(255) NOT NULL,
  phone         VARCHAR(40),
  country_code  CHAR(2) NOT NULL DEFAULT 'IN',
  category_key  VARCHAR(60),
  team_size     VARCHAR(30),
  message       TEXT,
  status        VARCHAR(20) NOT NULL DEFAULT 'NEW'
                  CHECK (status IN ('NEW', 'IN_REVIEW', 'APPROVED', 'REJECTED')),
  created_at    TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at    TIMESTAMPTZ NOT NULL DEFAULT now(),
  UNIQUE (user_id)
);

COMMENT ON TABLE business_applications IS
  'Business/organisational signup interest. Review happens in the admin portal.';
