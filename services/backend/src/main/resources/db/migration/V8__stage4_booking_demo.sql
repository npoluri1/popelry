-- =====================================================================
-- V8: Stage 4 demo bookings.
--
-- WHY THIS IS A MIGRATION AND NOT A SEED SCRIPT
--
-- Stage 4's exit gate is the full path CREATED -> PENDING_PAYMENT -> PAID
-- -> CONFIRMED -> IN_PROGRESS -> COMPLETED. A booking list with nothing in
-- it renders an empty state, and an empty state passes trivially — every
-- manual check and every screenshot proves nothing. The booking read paths
-- (`GET /v1/bookings`, `GET /v1/bookings/{id}`, the state timeline) need
-- rows to be judged against, in every environment including CI. A migration
-- gives that; a manual seed script does not.
--
-- WHAT THESE ARE
--
-- Fixtures, not real transactions. Consequences worth stating:
--   * The customer has `password_hash = NULL`, so it cannot be logged into.
--     It exists so the seeded bookings have a valid `customer_id`, exactly as
--     V7's experts exist so the ranking engine has something to rank.
--   * No money moved. These bookings deliberately stop before Stage 5; the
--     `price_snapshot` records the expert's own rate with
--     `"source":"expert_pricing"` so nothing implies a commission was taken.
--   * They are attached to V7's demo experts. If V7's fixtures are absent the
--     inserts are skipped rather than failing, because a partially populated
--     database is a normal state during development.
--
-- Idempotent: fixed identifiers, every insert guarded, every conflict a no-op.
-- =====================================================================

-- A fixture customer. Registration creates a real one; this exists so the seeded
-- bookings below have a referent.
INSERT INTO users (id, country_code, email, phone, status)
VALUES ('11111111-1111-4111-8111-111111111111', 'IN',
        'demo.customer@demo.popelry.in', '+919900000001', 'ACTIVE')
ON CONFLICT DO NOTHING;

-- 1. A fresh booking, awaiting the customer's payment step.
INSERT INTO bookings (id, customer_id, expert_id, category_id, state, consultation_type,
                      pricing_model_applied, price_snapshot, idempotency_key)
SELECT '22222222-2222-4222-8222-222222222201',
       '11111111-1111-4111-8111-111111111111',
       e.id, c.id, 'CREATED', 'CHAT', 'PER_MINUTE',
       jsonb_build_object(
         'pricing_model', 'PER_MINUTE',
         'unit_price_minor', e.price_per_minute_minor,
         'price_per_minute_minor', e.price_per_minute_minor,
         'fixed_price_minor', e.fixed_price_minor,
         'currency', e.currency,
         'expert_id', e.id::text,
         'category_id', c.id::text,
         'consultation_type', 'CHAT',
         'country_code', e.country_code,
         'source', 'expert_pricing'
       ),
       'demo-booking-created-1'
FROM experts e
JOIN users eu ON eu.id = e.user_id
JOIN categories c ON c.key = 'AI_TECHNOLOGY'
WHERE eu.email = 'aarav.menon@demo.popelry.in'
ON CONFLICT DO NOTHING;

-- 2. A paid booking the expert has accepted, scheduled in the future.
INSERT INTO bookings (id, customer_id, expert_id, category_id, state, consultation_type,
                      pricing_model_applied, scheduled_start, accepted_at, price_snapshot,
                      idempotency_key)
SELECT '22222222-2222-4222-8222-222222222202',
       '11111111-1111-4111-8111-111111111111',
       e.id, c.id, 'CONFIRMED', 'VIDEO', 'PER_MINUTE', now() + interval '2 days', now(),
       jsonb_build_object(
         'pricing_model', 'PER_MINUTE',
         'unit_price_minor', e.price_per_minute_minor,
         'price_per_minute_minor', e.price_per_minute_minor,
         'fixed_price_minor', e.fixed_price_minor,
         'currency', e.currency,
         'expert_id', e.id::text,
         'category_id', c.id::text,
         'consultation_type', 'VIDEO',
         'country_code', e.country_code,
         'source', 'expert_pricing'
       ),
       'demo-booking-confirmed-2'
FROM experts e
JOIN users eu ON eu.id = e.user_id
JOIN categories c ON c.key = 'AI_TECHNOLOGY'
WHERE eu.email = 'priya.raghavan@demo.popelry.in'
ON CONFLICT DO NOTHING;

-- 3. A consultation in progress, with the server timestamp that is the billing authority.
INSERT INTO bookings (id, customer_id, expert_id, category_id, state, consultation_type,
                      pricing_model_applied, started_at, price_snapshot, idempotency_key)
SELECT '22222222-2222-4222-8222-222222222203',
       '11111111-1111-4111-8111-111111111111',
       e.id, c.id, 'IN_PROGRESS', 'CHAT', 'PER_MINUTE', now() - interval '10 minutes',
       jsonb_build_object(
         'pricing_model', 'PER_MINUTE',
         'unit_price_minor', e.price_per_minute_minor,
         'price_per_minute_minor', e.price_per_minute_minor,
         'fixed_price_minor', e.fixed_price_minor,
         'currency', e.currency,
         'expert_id', e.id::text,
         'category_id', c.id::text,
         'consultation_type', 'CHAT',
         'country_code', e.country_code,
         'source', 'expert_pricing'
       ),
       'demo-booking-in-progress-3'
FROM experts e
JOIN users eu ON eu.id = e.user_id
JOIN categories c ON c.key = 'AI_TECHNOLOGY'
WHERE eu.email = 'aarav.menon@demo.popelry.in'
ON CONFLICT DO NOTHING;

-- The consultation row for booking 3. `metered_seconds` stays 0 until it ends — the meter is
-- computed from server timestamps at completion, never incremented by a client.
INSERT INTO consultations (id, booking_id, channel, started_at_server, metered_seconds)
SELECT '33333333-3333-4333-8333-333333333301',
       b.id, 'CHAT', b.started_at, 0
FROM bookings b
WHERE b.id = '22222222-2222-4222-8222-222222222203'
ON CONFLICT (booking_id) DO NOTHING;
