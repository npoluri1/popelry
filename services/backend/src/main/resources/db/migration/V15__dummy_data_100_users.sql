-- =============================================================================
-- V15: Dummy data — 100 users, 60 published experts, refreshed presence.
--
-- Why this file exists in this shape
-- ---------------------------------
-- An earlier hand-written version of this migration assumed columns that do not
-- exist: `users.role`, `users.first_name`, `users.last_name`, `categories.name`,
-- and tables `conversations` / `expert_profiles`. It could never have run. The
-- real shape, read off `information_schema` on a live database:
--
--   * roles live in `user_roles` -> `roles(code)`, not on `users`;
--   * names live in `user_profiles.display_name`, not on `users`;
--   * experts are `experts.user_id` -> `users.id`, not `experts.id = user_id`;
--   * expert/locale lookup is `expert_skills.skill_id` -> `skills.key` and
--     `expert_languages.language_code` -> `languages.code`;
--   * `users` has a CHECK constraint requiring email OR phone to be present, and
--     a unique index on (country_code, email) WHERE email IS NOT NULL AND
--     deleted_at IS NULL, so every generated row needs a distinct email.
--
-- Everything below is therefore generated rather than enumerated: 100 users is
-- 100 literal INSERTs and nobody would review them.
--
-- Presence is the reason this migration is more than filler. The expert grid
-- on the landing page queries `GET /v1/experts?available_now=true`, and that
-- reads `experts.is_available_now` together with `experts.available_until`.
-- Seeded presence has a short TTL, so it expires; once it does, every expert
-- drops out of the grid and the page reports "no supply" while fourteen
-- verified, published experts sit in the table. The final statement refreshes
-- the window so a freshly migrated database has a populated directory.
-- =============================================================================

-- 1. Customers -----------------------------------------------------------------
INSERT INTO users (id, country_code, email, status, email_verified_at, created_at)
SELECT
    gen_random_uuid(),
    'IN',
    format('customer%s@demo.popelry.in', lpad(n::text, 3, '0'))::citext,
    'ACTIVE',
    now() - make_interval(days => (n % 90)),
    now() - make_interval(days => (n % 90))
FROM generate_series(1, 40) AS n
ON CONFLICT DO NOTHING;

-- 2. Experts -------------------------------------------------------------------
-- `id` is generated here and joined back through `user_profiles.user_id`, so
-- nothing depends on the users insert having produced predictable UUIDs.
WITH new_experts AS (
    INSERT INTO users (id, country_code, email, status, email_verified_at, created_at)
    SELECT
        gen_random_uuid(),
        'IN',
        format('expert%s@demo.popelry.in', lpad(n::text, 3, '0'))::citext,
        'ACTIVE',
        now() - make_interval(days => (n % 120)),
        now() - make_interval(days => (n % 120))
    FROM generate_series(1, 60) AS n
    ON CONFLICT DO NOTHING
    RETURNING id, (substring(email::text from 'expert(\d+)'))::int AS seq
)
INSERT INTO user_profiles (user_id, display_name, preferred_language, timezone)
SELECT id, format('Demo Expert %s', to_char(seq, 'FM000')), 'en', 'Asia/Kolkata'
FROM new_experts
ON CONFLICT DO NOTHING;

-- Sourced from `users`, not from `experts`: this statement is the one that
-- creates the expert rows, so a CTE reading `experts` here would see the table
-- as it was before the statement ran and insert nothing.
WITH new_experts AS (
    SELECT
        u.id,
        (substring(u.email::text from 'expert(\d+)'))::int AS seq
    FROM users u
    WHERE u.email::text LIKE 'expert%@demo.popelry.in'
      AND u.deleted_at IS NULL
)
INSERT INTO experts (
    id, user_id, country_code, experience_years, verification_status,
    pricing_model, price_per_minute_minor, fixed_price_minor, currency,
    response_rate, completed_consultations, repeat_customer_rate,
    rating_avg, rating_count, status, profile_published_at
)
SELECT
    gen_random_uuid(),
    id,
    'IN',
    3 + (seq % 16),
    'VERIFIED',
    'BOTH',
    600 + (seq % 24) * 100,
    20000 + (seq % 24) * 2000,
    'INR',
    82 + (seq % 17),
    40 + (seq * 7) % 500,
    45 + (seq % 45),
    round((4.0 + (seq % 9) * 0.1)::numeric, 2),
    25 + (seq * 13) % 480,
    'ACTIVE',
    now() - make_interval(days => (seq % 45))
FROM new_experts
ON CONFLICT DO NOTHING;

-- 3. Roles ---------------------------------------------------------------------
-- Seeded experts get the EXPERT role so a signed-in expert is authorised as
-- one; without this the JWT converter resolves no authorities and every
-- expert-scoped request 403s even though the profile is published.
INSERT INTO user_roles (user_id, role_id, country_code)
SELECT DISTINCT e.user_id, r.id, 'IN'
FROM experts e
JOIN users u ON u.id = e.user_id
CROSS JOIN roles r
WHERE r.code = 'EXPERT'
  AND u.email::text LIKE 'expert%@demo.popelry.in'
  AND NOT EXISTS (
      SELECT 1 FROM user_roles ur
      WHERE ur.user_id = e.user_id AND ur.role_id = r.id AND ur.country_code = 'IN'
  );

INSERT INTO user_roles (user_id, role_id, country_code)
SELECT DISTINCT u.id, r.id, 'IN'
FROM users u
CROSS JOIN roles r
WHERE r.code = 'CUSTOMER'
  AND u.email::text LIKE 'customer%@demo.popelry.in'
  AND NOT EXISTS (
      SELECT 1 FROM user_roles ur
      WHERE ur.user_id = u.id AND ur.role_id = r.id AND ur.country_code = 'IN'
  );

-- 4. Expert skills -------------------------------------------------------------
-- Each expert is given three distinct skills by rotating through the seeded
-- catalogue, so the directory has real facets to filter on instead of every
-- expert matching the same predicate.
WITH target_experts AS (
    SELECT
        e.id AS expert_id,
        row_number() OVER (ORDER BY e.experience_years DESC, e.id) AS rn
    FROM experts e
    JOIN users u ON u.id = e.user_id
    WHERE u.email::text LIKE 'expert%@demo.popelry.in'
)
INSERT INTO expert_skills (expert_id, skill_id, proficiency_level)
SELECT te.expert_id, s.id, 3 + ((te.rn + s.rn) % 3)
FROM target_experts te
CROSS JOIN (
    SELECT id, row_number() OVER (ORDER BY key) AS rn FROM skills
) s
WHERE ((te.rn * 3 + s.rn) % 20) < 3
ON CONFLICT DO NOTHING;

-- 5. Expert languages ----------------------------------------------------------
WITH target_experts AS (
    SELECT e.id AS expert_id, row_number() OVER (ORDER BY e.experience_years DESC, e.id) AS rn
    FROM experts e
    JOIN users u ON u.id = e.user_id
    WHERE u.email::text LIKE 'expert%@demo.popelry.in'
)
INSERT INTO expert_languages (expert_id, language_code, fluency)
SELECT te.expert_id, l.code, 'FLUENT'
FROM target_experts te
CROSS JOIN (VALUES ('en'), ('en'), ('hi'), ('ta'), ('te')) AS v(code)
CROSS JOIN languages l
WHERE l.code = v.code
  AND (
      (v.code = 'en')
      OR ((te.rn + length(v.code)) % 3 = 0)
  )
ON CONFLICT DO NOTHING;

-- 6. Recurring availability ----------------------------------------------------
-- The demo seed only placed slots on two weekdays, so on the other five the
-- "available now" query returned nothing regardless of presence. Covering the
-- whole week makes the directory behave the same on any day it is opened.
INSERT INTO expert_availability (
    expert_id, kind, day_of_week, start_time, end_time, timezone, is_active
)
SELECT
    e.id,
    'RECURRING_SLOT',
    d.day_of_week,
    '09:00'::time,
    '21:00'::time,
    'Asia/Kolkata',
    true
FROM experts e
JOIN users u ON u.id = e.user_id
CROSS JOIN generate_series(0, 6) AS d(day_of_week)
WHERE u.email::text LIKE 'expert%@demo.popelry.in'
  AND NOT EXISTS (
      SELECT 1 FROM expert_availability ea
      WHERE ea.expert_id = e.id
        AND ea.day_of_week = d.day_of_week
        AND ea.kind = 'RECURRING_SLOT'
        AND ea.is_active
  );

-- 7. Presence ------------------------------------------------------------------
-- See the header: without a live `available_until`, every expert is invisible to
-- the landing page's available-now filter.
UPDATE experts e
SET is_available_now = true,
    available_until = now() + interval '2 hours',
    presence_updated_at = now()
FROM users u
WHERE u.id = e.user_id
  AND u.email::text LIKE 'expert%@demo.popelry.in'
  AND e.status = 'ACTIVE'
  AND e.profile_published_at IS NOT NULL;
