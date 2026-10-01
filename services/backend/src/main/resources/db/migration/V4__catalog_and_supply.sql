-- =====================================================================
-- V4: Stage 2 — catalog & supply support.
--
-- Stage 2's exit gate is: "a verified expert publishes a complete profile
-- with skills, languages, prices and slots — and a category is added via
-- admin with no code change."
--
-- Most of the schema already exists in V1 (categories, subcategories,
-- services, skills, translations, experts, expert_skills, expert_languages,
-- expert_documents, expert_verifications, expert_availability). This
-- migration adds the reference data and the fixes those tables need before
-- they are used in earnest.
-- =====================================================================

-- ---------------------------------------------------------------------
-- Geography. `cities` already existed but was empty, and registration
-- validates a city against the account's country — so every registration
-- with a city failed, and the city picker had nothing to offer. Seeded here
-- for the two MVP markets.
-- ---------------------------------------------------------------------
INSERT INTO regions (country_code, code, name, timezone) VALUES
  ('IN', 'KA', 'Karnataka', 'Asia/Kolkata'),
  ('IN', 'MH', 'Maharashtra', 'Asia/Kolkata'),
  ('IN', 'TS', 'Telangana', 'Asia/Kolkata'),
  ('IN', 'TN', 'Tamil Nadu', 'Asia/Kolkata'),
  ('SG', 'SG-C', 'Central', 'Asia/Singapore')
ON CONFLICT (country_code, code) DO NOTHING;

INSERT INTO cities (region_id, name, lat, lng)
SELECT r.id, c.name, c.lat, c.lng
FROM (VALUES
  ('IN', 'KA', 'Bengaluru', 12.9716, 77.5946),
  ('IN', 'MH', 'Mumbai',    19.0760, 72.8777),
  ('IN', 'MH', 'Pune',      18.5204, 73.8567),
  ('IN', 'TS', 'Hyderabad', 17.3850, 78.4867),
  ('IN', 'TN', 'Chennai',   13.0827, 80.2707),
  ('SG', 'SG-C', 'Singapore', 1.3521, 103.8198)
) AS c(country_code, region_code, name, lat, lng)
JOIN regions r ON r.country_code = c.country_code AND r.code = c.region_code
WHERE NOT EXISTS (
  SELECT 1 FROM cities existing WHERE existing.region_id = r.id AND existing.name = c.name
);

-- ---------------------------------------------------------------------
-- Services. Distinct from subcategories: a subcategory is the topic
-- ("resume review"), a service is what is actually delivered and priced
-- ("ATS keyword review"). Configurable, never code.
-- ---------------------------------------------------------------------
INSERT INTO services (subcategory_id, key, description_key, requires_onsite)
SELECT s.id, v.key, v.description_key, v.requires_onsite
FROM (VALUES
  ('AI_CONSULTING',   'ai_architecture_review', 'service.ai_architecture_review', false),
  ('AI_CONSULTING',   'llm_integration',        'service.llm_integration',        false),
  ('CAREER_COACHING', 'career_roadmap',         'service.career_roadmap',         false),
  ('CAREER_COACHING', 'interview_preparation',  'service.interview_preparation',  false),
  ('RESUME_REVIEW',   'ats_keyword_review',     'service.ats_keyword_review',     false),
  ('RESUME_REVIEW',   'portfolio_review',       'service.portfolio_review',       false)
) AS v(subcategory_key, key, description_key, requires_onsite)
JOIN subcategories s ON s.key = v.subcategory_key
WHERE NOT EXISTS (
  SELECT 1 FROM services existing
  WHERE existing.subcategory_id = s.id AND existing.key = v.key
);

-- ---------------------------------------------------------------------
-- Availability: one slot per expert per weekday window.
--
-- Without this a duplicate schedule produces two bookings for the same hour,
-- which is discovered at the customer's expense. Enforced in the database
-- because the application is not the only writer over the life of the table.
-- ---------------------------------------------------------------------
CREATE UNIQUE INDEX expert_availability_slot_uk
  ON expert_availability (expert_id, day_of_week, start_time, end_time)
  WHERE is_active AND kind = 'RECURRING_SLOT';

-- Slot lookups are always "this expert, active, this weekday".
CREATE INDEX expert_availability_lookup_idx
  ON expert_availability (expert_id, day_of_week)
  WHERE is_active;

-- ---------------------------------------------------------------------
-- TRANSLATION COVERAGE
--
-- The fallback chain is te -> en -> the raw key. It is implemented in
-- `TranslationService`, and this index is what keeps it a lookup rather than
-- a scan once the catalogue grows into the thousands of keys.
-- ---------------------------------------------------------------------
CREATE INDEX IF NOT EXISTS translations_language_idx ON translations (language_code, key);

-- ---------------------------------------------------------------------
-- PARTITION COVERAGE — a defect, not a feature request.
--
-- V1 created monthly partitions for audit_logs and ai_messages covering
-- 2026-01 through 2026-04 only. Today is 2026-09. Every insert into either
-- table therefore fails with "no partition of relation found for row" — so
-- audit logging silently does not work, and the failure appears the first
-- time a compliance-affecting action is taken, which is exactly when the
-- record matters most.
--
-- A DEFAULT partition is the honest short-term fix: it catches every date,
-- including ones nobody anticipated. The trade-off is real and worth stating:
-- once rows land in the default partition, adding a specific month partition
-- for that range requires detaching the default first. A monthly job should
-- create the next partitions ahead of time; the default is the backstop that
-- makes forgetting it a monitoring problem rather than data loss.
-- ---------------------------------------------------------------------
CREATE TABLE audit_logs_default PARTITION OF audit_logs DEFAULT;
CREATE TABLE ai_messages_default PARTITION OF ai_messages DEFAULT;

CREATE INDEX audit_logs_default_action_idx ON audit_logs_default (action, created_at DESC);
CREATE INDEX ai_messages_default_session_idx ON ai_messages_default (session_id, created_at);

-- ---------------------------------------------------------------------
-- `translations.version` feeds the client cache key. Bump it on every
-- change so a stale catalogue is impossible rather than merely unlikely.
-- ---------------------------------------------------------------------
CREATE OR REPLACE FUNCTION bump_translation_version() RETURNS TRIGGER AS $$
BEGIN
  NEW.version = (COALESCE(OLD.version, '1')::int + 1)::text;
  NEW.updated_at = now();
  RETURN NEW;
END;
$$ LANGUAGE plpgsql;

CREATE TRIGGER translations_bump_version BEFORE UPDATE ON translations
  FOR EACH ROW EXECUTE FUNCTION bump_translation_version();
