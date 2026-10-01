-- =====================================================================
-- V6: Stage 2 — the supply side.
--
-- `experts`, `expert_skills`, `expert_languages`, `expert_documents`,
-- `expert_verifications` and `expert_availability` all exist from V1. What
-- is missing is the state those tables cannot express on their own:
--
--   * whether a profile is published, and when;
--   * whether an expert is available *right now*, with an expiry, because
--     "available now" without a TTL is a lie within the hour — people close
--     their laptop and the flag stays true;
--   * the trust score, stored with its components rather than as a single
--     opaque number, so a support agent can answer "why is my score 62".
-- =====================================================================

-- ---------------------------------------------------------------------
-- Publication.
--
-- Distinct from `verification_status` and from `status`. The three answer
-- different questions:
--   verification_status — has anyone checked this person's credentials
--   status              — is this account allowed to operate
--   profile_published_at— has the expert finished their profile and chosen
--                         to be discoverable
--
-- An expert who is VERIFIED but has no prices and no slots must not appear
-- in search. That is a completeness rule, not a permission rule, so it gets
-- its own column instead of being encoded by reusing `status`.
-- ---------------------------------------------------------------------
ALTER TABLE experts
  ADD COLUMN IF NOT EXISTS profile_published_at TIMESTAMPTZ;

-- ---------------------------------------------------------------------
-- AVAILABLE_NOW, with an expiry.
--
-- `is_available_now` stays as the flag the search index filters on. The two
-- columns beside it are what make it honest: `available_until` bounds the
-- claim and `presence_updated_at` records when it was last asserted. A
-- scheduler flips the flag off past the expiry, and the read path treats a
-- stale assertion as unavailable even if the scheduler has not run — so the
-- failure mode is "expert briefly missing from a list" rather than "customer
-- books someone who went to lunch an hour ago".
-- ---------------------------------------------------------------------
ALTER TABLE experts
  ADD COLUMN IF NOT EXISTS available_until TIMESTAMPTZ,
  ADD COLUMN IF NOT EXISTS presence_updated_at TIMESTAMPTZ;

-- Lookup for expiry sweeps: only rows that claim availability need checking.
CREATE INDEX IF NOT EXISTS experts_presence_expiry_idx
  ON experts (available_until)
  WHERE is_available_now;

-- ---------------------------------------------------------------------
-- Trust score.
--
-- Stored, not computed on read: it aggregates ratings and counters that are
-- expensive to scan per request, and it is shown on every expert card.
--
-- `components` is JSONB rather than six columns because the weighting will
-- change — that is the whole point of a trust score — and a component set
-- that changes shape should not require a migration each time. The shape is
-- `{name: {value, weight, contribution}}`, which is exactly what the UI
-- needs to show a breakdown, and it is versioned by `score_version` so a
-- score computed under old weights is identifiable rather than quietly
-- incomparable.
-- ---------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS expert_trust_scores (
  expert_id     UUID PRIMARY KEY REFERENCES experts(id) ON DELETE CASCADE,
  score         NUMERIC(5,2) NOT NULL CHECK (score BETWEEN 0 AND 100),
  score_version INT NOT NULL DEFAULT 1,
  components    JSONB NOT NULL,
  computed_at   TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS expert_trust_scores_rank_idx
  ON expert_trust_scores (score DESC);

-- ---------------------------------------------------------------------
-- Verification evidence, so an approval is auditable after the fact.
--
-- `expert_verifications` already records who approved what and when, but a
-- reviewer working in a queue needs to claim a case before deciding it —
-- otherwise three reviewers open the same document and two waste the work.
-- `claimed_by` / `claimed_at` make assignment explicit, and the partial
-- index makes "my queue" a lookup.
-- ---------------------------------------------------------------------
ALTER TABLE expert_verifications
  ADD COLUMN IF NOT EXISTS claimed_by UUID REFERENCES users(id),
  ADD COLUMN IF NOT EXISTS claimed_at TIMESTAMPTZ;

CREATE INDEX IF NOT EXISTS expert_verifications_queue_idx
  ON expert_verifications (status, created_at)
  WHERE status = 'PENDING';
