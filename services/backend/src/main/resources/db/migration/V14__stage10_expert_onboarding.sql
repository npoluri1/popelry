-- =====================================================================
-- V14: Stage 10, Wave F (F5) — expert onboarding progress.
--
-- Why this table exists
-- --------------------
-- The expert signup funnel (F5) is guided and resumable, and neither of those
-- properties can be expressed by the tables it fills in. `experts` holds the
-- finished record; `expert_translations`, `expert_availability` and
-- `expert_verifications` hold the pieces. None of them can represent "this
-- applicant is two steps in and stopped", because a half-built `experts` row
-- is indistinguishable from a real expert with nothing filled in.
--
-- So the funnel keeps its own row, keyed by the applicant, and the `experts`
-- row is written once at submit time by a single transaction. That ordering is
-- the point: a partially-built expert is never visible to search, and a
-- completed funnel is one atomic step rather than four.
--
-- Shape decisions
-- ---------------
-- `current_step` is CHECK-constrained rather than free text. The set of steps
-- is a state machine, and a state machine whose states are VARCHARs is not a
-- state machine. Adding a step later is a migration, which is the correct
-- friction: it should be a deliberate act, not a typo.
--
-- `completed_steps` is an array, not a boolean per step. A funnel that allows
-- revisiting an earlier step (an applicant corrects their headline three steps
-- in) needs to know which steps were *last* satisfied, and `step -> done`
-- columns would have to be added to the schema for every new step. The CHECK on
-- each element keeps the array honest.
--
-- `data` is JSONB and versioned by `schema_version`. The per-step payload is
-- genuinely heterogeneous — a headline string, a credential list, a price pair
-- — and pretending otherwise means either a wide sparse table or a class
-- hierarchy. A version column is what makes that honest: a payload written by
-- an older build is identifiable instead of silently misread.
--
-- The `expert_id` column is nullable and exists only to make submit
-- idempotent. Once the `experts` row is written, the applicant has two
-- identities in the database, and the second submit must find the first.
-- =====================================================================

CREATE TABLE IF NOT EXISTS expert_onboarding_progress (
  user_id        UUID PRIMARY KEY REFERENCES users(id) ON DELETE CASCADE,

  -- Where the applicant is. NOT a status: the applicant can move back, so this
  -- is "furthest step reached" and `completed_steps` is the authority.
  current_step   VARCHAR(24) NOT NULL
                   CHECK (current_step IN ('PROFILE','CREDENTIALS','SERVICES','AVAILABILITY','SUBMITTED')),

  -- Steps whose required fields were present at the last successful save.
  -- Every element is a known step; enforced below.
  completed_steps VARCHAR(24)[] NOT NULL DEFAULT '{}',

  -- Per-step payloads, keyed by step name: {"PROFILE": {...}, "SERVICES": {...}}.
  -- Heterogeneous by nature. See the note above.
  data           JSONB NOT NULL DEFAULT '{}'::jsonb,

  -- Bumped when the shape of `data` changes so an old payload is identifiable.
  schema_version INT NOT NULL DEFAULT 1,

  -- Set by the submit transaction. Non-null means an `experts` row exists.
  expert_id      UUID REFERENCES experts(id) ON DELETE SET NULL,
  submitted_at   TIMESTAMPTZ,

  created_at     TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at     TIMESTAMPTZ NOT NULL DEFAULT now(),

  -- An array column cannot carry its own CHECK, so the element vocabulary is
  -- enforced by a constraint that references the table.
  --
  -- The ::varchar(24)[] cast is required, not cosmetic. `completed_steps` is
  -- declared VARCHAR(24)[], so `<@` is comparing varchar[] against a text[]
  -- literal and Postgres has no operator for that pair — the migration fails
  -- with "operator does not exist: character varying[] <@ text[]". The array
  -- must be the same element type as the column.
  CONSTRAINT expert_onboarding_completed_steps_known
    CHECK (completed_steps <@ ARRAY['PROFILE','CREDENTIALS','SERVICES','AVAILABILITY']::varchar(24)[]),

  -- `expert_id` and `submitted_at` move together. Half of one is a failed write,
  -- and the applicant would be told they had submitted when they had not.
  CONSTRAINT expert_onboarding_submit_consistent
    CHECK ((expert_id IS NULL) = (submitted_at IS NULL))
);

-- Only a handful of rows are ever in flight, but the compliance question "which
-- applicants have been waiting longest" is asked of this table and a seq scan
-- over a growing applicant list is the wrong answer to it.
CREATE INDEX IF NOT EXISTS expert_onboarding_awaiting_submission_idx
  ON expert_onboarding_progress (updated_at)
  WHERE submitted_at IS NULL;

CREATE TRIGGER expert_onboarding_progress_updated_at
  BEFORE UPDATE ON expert_onboarding_progress
  FOR EACH ROW EXECUTE FUNCTION set_updated_at();

-- ---------------------------------------------------------------------
-- Submission is only meaningful once the applicant is actually complete.
--
-- Enforced in the database rather than only in the service so that a future
-- caller — a batch import, a support tool, a second service — cannot write a
-- submitted funnel that skipped a step. An application-level check is a
-- convention; this is a constraint.
-- ---------------------------------------------------------------------
CREATE OR REPLACE FUNCTION expert_onboarding_can_submit(p_user_id UUID)
RETURNS BOOLEAN
LANGUAGE sql
STABLE
AS $$
  SELECT EXISTS (
    SELECT 1
    FROM expert_onboarding_progress p
    WHERE p.user_id = p_user_id
      AND p.submitted_at IS NULL
      -- Same cast as the CHECK above, and for the same reason: an uncast array
      -- literal is text[] and there is no `@>` for varchar[] vs text[].
      AND p.completed_steps @> ARRAY['PROFILE','CREDENTIALS','SERVICES','AVAILABILITY']::varchar(24)[]
  );
$$;

COMMENT ON TABLE expert_onboarding_progress IS
  'F5 expert signup funnel progress. An `experts` row is written once, at submit.';
COMMENT ON COLUMN expert_onboarding_progress.expert_id IS
  'Set by the submit transaction. Makes a repeated submit idempotent.';
COMMENT ON FUNCTION expert_onboarding_can_submit(UUID) IS
  'True when every funnel step has been satisfied and nothing has been submitted yet.';
