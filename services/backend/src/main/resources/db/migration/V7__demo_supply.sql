-- =====================================================================
-- V7: MVP demo supply.
--
-- WHY THIS IS A MIGRATION AND NOT A SEED SCRIPT
--
-- Stage 3's exit gate is "a free-text request in Telugu returns a ranked,
-- explained expert list". A ranking engine with nothing to rank returns an empty
-- list, and an empty list passes trivially — every test, every demo and every
-- manual check proves nothing. The supply has to exist before the ranking can be
-- judged, and it has to exist in every environment including CI, which is what a
-- migration gives and a manual seed script does not.
--
-- WHAT THESE ARE
--
-- Catalogue fixtures, not real people with real accounts. Two consequences worth
-- being explicit about:
--
--   * `password_hash` is NULL, so none of them can be logged into. They exist to
--     be discovered and matched, not to authenticate. Testing the expert
--     onboarding flow is done by registering an account and calling
--     POST /v1/experts/apply, which is what ExpertSupplyTest does.
--   * They are VERIFIED and published, because the ranking engine only ever sees
--     published experts. Seeding them unpublished would reproduce the "nothing to
--     rank" problem one layer down.
--
-- Idempotent: every statement is guarded on the email, so re-running against a
-- partially populated database is a no-op. A staging table is used so the data
-- itself appears exactly once in this file rather than once per table.
-- =====================================================================

CREATE TEMP TABLE demo_experts (
  email              TEXT,
  country_code       CHAR(2),
  dial_code          TEXT,
  phone_suffix       TEXT,
  display_name       TEXT,
  city_name          TEXT,
  headline_en        TEXT,
  headline_local     TEXT,
  local_locale       VARCHAR(10),
  experience_years   INT,
  price_per_minute   BIGINT,
  fixed_price        BIGINT,
  skill_keys         TEXT[],
  language_codes     TEXT[],
  rating_avg         NUMERIC(3,2),
  rating_count       INT,
  response_rate      NUMERIC(5,2),
  repeat_rate        NUMERIC(5,2),
  cancel_rate        NUMERIC(5,2),
  completed          INT,
  available_now      BOOLEAN
) ON COMMIT DROP;

INSERT INTO demo_experts VALUES
  -- India — technology
  ('aarav.menon@demo.popelry.in', 'IN', '+91', '800001', 'Aarav Menon', 'Bengaluru',
   'Applied AI and LLM systems — retrieval, evaluation, deployment',
   'అప్లైడ్ ఏఐ మరియు ఎల్ఎల్ఎమ్ సిస్టమ్స్', 'te', 12, 2000, 40000,
   ARRAY['python','machine_learning','llm_agents'], ARRAY['en','hi','te'],
   4.90, 412, 96.00, 71.00, 1.20, 388, TRUE),

  ('weiling.tan@demo.popelry.sg', 'SG', '+65', '800002', 'Wei Ling Tan', 'Singapore',
   'Cloud architecture and security — AWS, Kubernetes, cost engineering',
   NULL, NULL, 11, 2600, 52000,
   ARRAY['cloud_aws','devops','cybersecurity'], ARRAY['en','zh','ms'],
   4.90, 289, 92.00, 58.00, 2.10, 271, TRUE),

  ('rohan.iyer@demo.popelry.in', 'IN', '+91', '800003', 'Rohan Iyer', 'Pune',
   'Backend engineering and platform reliability at scale',
   NULL, NULL, 9, 1800, 36000,
   ARRAY['java','devops','system_design'], ARRAY['en','hi','mr'],
   4.70, 231, 89.00, 52.00, 3.40, 214, TRUE),

  ('karthik.reddy@demo.popelry.in', 'IN', '+91', '800004', 'Karthik Reddy', 'Hyderabad',
   'Data engineering and analytics pipelines',
   'డేటా ఇంజినీరింగ్ మరియు అనలిటిక్స్', 'te', 7, 1600, 32000,
   ARRAY['machine_learning','python','data_engineering'], ARRAY['en','te','ta'],
   4.60, 154, 87.00, 47.00, 2.80, 148, TRUE),

  ('meera.nair@demo.popelry.in', 'IN', '+91', '800005', 'Meera Nair', 'Chennai',
   'ML evaluation and model risk review',
   NULL, NULL, 6, 1500, 30000,
   ARRAY['machine_learning','python'], ARRAY['en','ta','ml'],
   4.50, 96, 84.00, 41.00, 4.10, 91, FALSE),

  -- India — career
  ('priya.raghavan@demo.popelry.in', 'IN', '+91', '800006', 'Priya Raghavan', 'Bengaluru',
   'Career strategy and interview preparation for senior roles',
   'కెరీర్ వ్యూహం మరియు ఇంటర్వ్యూ సన్నాహం', 'te', 14, 1400, 28000,
   ARRAY['career_coaching','interview_prep'], ARRAY['en','hi','te'],
   4.80, 358, 94.00, 64.00, 1.90, 341, TRUE),

  ('ananya.sharma@demo.popelry.in', 'IN', '+91', '800007', 'Ananya Sharma', 'Mumbai',
   'Resume and portfolio review for product and engineering roles',
   NULL, NULL, 8, 1200, 24000,
   ARRAY['resume_review','career_coaching'], ARRAY['en','hi','bn'],
   4.80, 197, 91.00, 61.00, 2.20, 183, FALSE),

  ('vikram.desai@demo.popelry.in', 'IN', '+91', '800008', 'Vikram Desai', 'Mumbai',
   'Study abroad admissions — SOP, shortlisting, interviews',
   NULL, NULL, 10, 1100, 22000,
   ARRAY['study_abroad','resume_review'], ARRAY['en','hi'],
   4.40, 88, 82.00, 38.00, 5.60, 80, TRUE),

  -- India — home services
  ('suresh.kumar@demo.popelry.in', 'IN', '+91', '800009', 'Suresh Kumar', 'Bengaluru',
   'Licensed electrician — wiring safety, load audits, fault finding',
   NULL, NULL, 18, 900, 18000,
   ARRAY['electrical'], ARRAY['en','kn','hi'],
   4.70, 512, 88.00, 69.00, 2.60, 497, TRUE),

  ('ramesh.patil@demo.popelry.in', 'IN', '+91', '800010', 'Ramesh Patil', 'Pune',
   'Plumbing and leak repair — emergency callouts',
   NULL, NULL, 15, 800, 16000,
   ARRAY['plumbing'], ARRAY['en','mr','hi'],
   4.50, 344, 90.00, 58.00, 4.30, 329, TRUE),

  ('deepak.joshi@demo.popelry.in', 'IN', '+91', '800011', 'Deepak Joshi', 'Hyderabad',
   'Appliance repair — air conditioning and refrigeration',
   NULL, NULL, 13, 1000, 20000,
   ARRAY['appliance_repair','electrical'], ARRAY['en','te','hi'],
   4.60, 268, 86.00, 55.00, 3.10, 259, TRUE),

  -- India — auto
  ('imran.shaikh@demo.popelry.in', 'IN', '+91', '800012', 'Imran Shaikh', 'Mumbai',
   'Car diagnostics and pre-purchase inspection',
   NULL, NULL, 16, 1300, 26000,
   ARRAY['car_diagnostics','car_maintenance'], ARRAY['en','hi','mr'],
   4.75, 305, 89.00, 66.00, 2.40, 292, TRUE),

  -- Singapore — career and auto
  ('grace.lim@demo.popelry.sg', 'SG', '+65', '800013', 'Grace Lim', 'Singapore',
   'Career coaching for finance and consulting transitions',
   NULL, NULL, 12, 120, 2400,
   ARRAY['career_coaching','interview_prep'], ARRAY['en','zh'],
   4.70, 143, 93.00, 60.00, 1.80, 137, TRUE),

  ('hafiz.rahman@demo.popelry.sg', 'SG', '+65', '800014', 'Hafiz Rahman', 'Singapore',
   'Interior design consultation — layout, materials, budget',
   NULL, NULL, 9, 150, 3000,
   ARRAY['interior_design','personal_styling'], ARRAY['en','ms'],
   4.55, 74, 85.00, 44.00, 3.90, 69, FALSE);

-- ---------------------------------------------------------------------
-- Accounts. No password: these are fixtures, not login accounts.
-- ---------------------------------------------------------------------
INSERT INTO users (country_code, email, phone, status, email_verified_at, phone_verified_at)
SELECT d.country_code,
       d.email,
       d.dial_code || d.phone_suffix,
       'ACTIVE',
       now(),
       now()
FROM demo_experts d
WHERE NOT EXISTS (SELECT 1 FROM users u WHERE u.email = d.email::citext);

INSERT INTO user_profiles (user_id, display_name, preferred_language, preferred_city_id, timezone)
SELECT u.id,
       d.display_name,
       COALESCE(d.local_locale, 'en'),
       (SELECT c.id
          FROM cities c JOIN regions r ON r.id = c.region_id
         WHERE c.name = d.city_name AND r.country_code = d.country_code
         LIMIT 1),
       CASE WHEN d.country_code = 'IN' THEN 'Asia/Kolkata' ELSE 'Asia/Singapore' END
FROM demo_experts d
JOIN users u ON u.email = d.email::citext
ON CONFLICT (user_id) DO NOTHING;

-- ---------------------------------------------------------------------
-- Expert rows: verified, published, priced. The state that makes an expert
-- reachable, set directly rather than replayed through the workflow.
-- ---------------------------------------------------------------------
INSERT INTO experts (
  user_id, country_code, city_id, experience_years, verification_status,
  pricing_model, price_per_minute_minor, fixed_price_minor, currency,
  response_rate, completed_consultations, repeat_customer_rate, cancellation_rate,
  rating_avg, rating_count, is_available_now, available_until, presence_updated_at,
  profile_published_at, status)
SELECT u.id,
       d.country_code,
       (SELECT c.id
          FROM cities c JOIN regions r ON r.id = c.region_id
         WHERE c.name = d.city_name AND r.country_code = d.country_code
         LIMIT 1),
       d.experience_years,
       'VERIFIED',
       'BOTH',
       d.price_per_minute,
       d.fixed_price,
       CASE WHEN d.country_code = 'IN' THEN 'INR' ELSE 'SGD' END,
       d.response_rate,
       d.completed,
       d.repeat_rate,
       d.cancel_rate,
       d.rating_avg,
       d.rating_count,
       d.available_now,
       -- Available-now rows get a two-hour window from migration time. It expires
       -- on its own, which is exactly how the live flag behaves in production.
       CASE WHEN d.available_now THEN now() + interval '2 hours' ELSE NULL END,
       CASE WHEN d.available_now THEN now() ELSE NULL END,
       now() - interval '30 days',
       'ACTIVE'
FROM demo_experts d
JOIN users u ON u.email = d.email::citext
WHERE NOT EXISTS (SELECT 1 FROM experts e WHERE e.user_id = u.id);

-- Headlines. The local-language one is what makes a Telugu search return a
-- Telugu result rather than an English card with a Telugu query.
INSERT INTO expert_translations (expert_id, locale, headline, bio)
SELECT e.id, 'en', d.headline_en, d.headline_en || '. Verified expert on popelry.'
FROM demo_experts d
JOIN users u ON u.email = d.email::citext
JOIN experts e ON e.user_id = u.id
ON CONFLICT (expert_id, locale) DO NOTHING;

INSERT INTO expert_translations (expert_id, locale, headline, bio)
SELECT e.id, d.local_locale, d.headline_local, d.headline_local || ' — popelry లో ధృవీకరించబడిన నిపుణుడు.'
FROM demo_experts d
JOIN users u ON u.email = d.email::citext
JOIN experts e ON e.user_id = u.id
WHERE d.local_locale IS NOT NULL
ON CONFLICT (expert_id, locale) DO NOTHING;

-- Skills, at a proficiency derived from experience so a senior expert does not
-- rank identically to a junior one on the same skill.
INSERT INTO expert_skills (expert_id, skill_id, proficiency_level)
SELECT e.id,
       s.id,
       CASE WHEN d.experience_years >= 12 THEN 5
            WHEN d.experience_years >= 8 THEN 4
            ELSE 3 END
FROM demo_experts d
JOIN users u ON u.email = d.email::citext
JOIN experts e ON e.user_id = u.id
JOIN skills s ON s.key = ANY(d.skill_keys)
ON CONFLICT (expert_id, skill_id) DO NOTHING;

INSERT INTO expert_languages (expert_id, language_code, fluency)
SELECT e.id,
       lang,
       CASE WHEN lang = d.language_codes[1] THEN 'NATIVE' ELSE 'FLUENT' END
FROM demo_experts d
JOIN users u ON u.email = d.email::citext
JOIN experts e ON e.user_id = u.id
JOIN LATERAL unnest(d.language_codes) AS lang ON TRUE
WHERE EXISTS (SELECT 1 FROM languages l WHERE l.code = lang)
ON CONFLICT (expert_id, language_code) DO NOTHING;

-- ---------------------------------------------------------------------
-- Verifications. Approved with no `verified_by`, which is honest for fixture
-- data: nobody reviewed these. A real approval always names the reviewer, and
-- the column is nullable precisely so the two cases stay distinguishable.
-- ---------------------------------------------------------------------
INSERT INTO expert_verifications (
  expert_id, verification_type, status, verified_at, evidence)
SELECT e.id, v.verification_type, 'APPROVED', now() - interval '30 days',
       '{"source":"seed","note":"fixture approval"}'::jsonb
FROM demo_experts d
JOIN users u ON u.email = d.email::citext
JOIN experts e ON e.user_id = u.id
CROSS JOIN (VALUES ('IDENTITY'), ('QUALIFICATION')) AS v(verification_type)
WHERE NOT EXISTS (
  SELECT 1 FROM expert_verifications existing
  WHERE existing.expert_id = e.id
    AND existing.verification_type = v.verification_type
    AND existing.status = 'APPROVED'
);

-- ---------------------------------------------------------------------
-- Availability: weekday mornings and evenings, in the market's zone, so a
-- booking flow has something to offer at two different times of day.
-- ---------------------------------------------------------------------
INSERT INTO expert_availability (
  expert_id, kind, day_of_week, start_time, end_time, timezone)
SELECT e.id, 'RECURRING_SLOT', slot.day_of_week, slot.start_time, slot.end_time,
       CASE WHEN d.country_code = 'IN' THEN 'Asia/Kolkata' ELSE 'Asia/Singapore' END
FROM demo_experts d
JOIN users u ON u.email = d.email::citext
JOIN experts e ON e.user_id = u.id
CROSS JOIN (VALUES
  (1::smallint, '09:00'::time, '13:00'::time),
  (3::smallint, '17:00'::time, '21:00'::time)
) AS slot(day_of_week, start_time, end_time)
WHERE NOT EXISTS (
  SELECT 1 FROM expert_availability existing
  WHERE existing.expert_id = e.id
    AND existing.day_of_week = slot.day_of_week
    AND existing.start_time = slot.start_time
    AND existing.is_active
);
