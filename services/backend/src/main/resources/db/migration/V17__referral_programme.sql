-- F6: referral programme — codes, attribution, rewards.
--
-- Two tables and one constraint change. The schema carries half the abuse
-- controls rather than only the service doing it:
--
--   * `referrals.referee_user_id` is UNIQUE, so an account can be attributed
--     once and only once however many times a claim is retried. Every
--     self-referral scam reduces to claiming more than once, and a UNIQUE
--     index does not care how the request arrived.
--   * `referrals_no_self_referral` forbids a referrer and referee being the
--     same account at the row level, so the check cannot be skipped by a code
--     path that forgets to ask.
--
-- The service still validates both, deliberately: a constraint is a backstop
-- and produces a database error, which is the wrong thing to hand a customer.

CREATE TABLE referral_codes (
  -- One code per account, so "my code" is a lookup rather than a mint.
  user_id    UUID PRIMARY KEY REFERENCES users(id) ON DELETE CASCADE,
  code       VARCHAR(24) NOT NULL UNIQUE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE TABLE referrals (
  id                    UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  code                  VARCHAR(24) NOT NULL,
  referrer_user_id      UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  -- UNIQUE, not just NOT NULL: one attribution per account, enforced by the
  -- database rather than by whatever ordering concurrent claims happen to take.
  referee_user_id       UUID NOT NULL UNIQUE REFERENCES users(id) ON DELETE CASCADE,
  -- REWARDED only once the wallet credits have landed in the same transaction;
  -- PENDING is what a future "rewards after the first consult" rule would pay
  -- from, and REJECTED records a claim that was recognised but not paid.
  status                VARCHAR(20) NOT NULL DEFAULT 'PENDING'
                        CHECK (status IN ('PENDING', 'REWARDED', 'REJECTED')),
  -- The referee's wallet currency, for the receipt shown to the caller. The
  -- referrer is paid in their own wallet's currency, which need not match.
  currency              CHAR(3) NOT NULL CHECK (currency IN ('INR', 'SGD')),
  referrer_reward_minor BIGINT NOT NULL DEFAULT 0 CHECK (referrer_reward_minor >= 0),
  referee_reward_minor  BIGINT NOT NULL DEFAULT 0 CHECK (referee_reward_minor >= 0),
  referrer_credited_at  TIMESTAMPTZ,
  referee_credited_at   TIMESTAMPTZ,
  rejected_reason       VARCHAR(60),
  created_at            TIMESTAMPTZ NOT NULL DEFAULT now(),
  CONSTRAINT referrals_no_self_referral CHECK (referrer_user_id <> referee_user_id)
);

CREATE INDEX idx_referrals_referrer ON referrals (referrer_user_id);

-- The wallet can now record a programme payout. ADJUSTMENT would be the wrong
-- row: it is the catch-all for manual corrections, and a balance a customer can
-- see should say which programme put it there.
ALTER TABLE wallet_transactions DROP CONSTRAINT wallet_transactions_type_check;
ALTER TABLE wallet_transactions ADD CONSTRAINT wallet_transactions_type_check
  CHECK (type IN ('SIGNUP_CREDIT', 'TOPUP', 'ADJUSTMENT', 'REFERRAL_REWARD'));
