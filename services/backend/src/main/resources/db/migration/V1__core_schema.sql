-- =====================================================================
-- V1: Core schema — identity, geography, catalog, expert, transaction,
--     money, trust, AI, governance.
--
-- Design rules enforced here, not in application code alone:
--   * All money is bigint minor units. No float, no numeric for money.
--   * ledger_entries is insert-only with a deferred balance trigger.
--   * audit_logs is insert-only, monthly partitions.
--   * Public IDs are UUIDs. Internal sequences are never exposed.
-- =====================================================================

CREATE EXTENSION IF NOT EXISTS "pgcrypto";
CREATE EXTENSION IF NOT EXISTS "citext";
CREATE EXTENSION IF NOT EXISTS "vector";

-- ---------------------------------------------------------------------
-- Shared trigger: updated_at
-- ---------------------------------------------------------------------
CREATE OR REPLACE FUNCTION set_updated_at() RETURNS TRIGGER AS $$
BEGIN
  NEW.updated_at = now();
  RETURN NEW;
END;
$$ LANGUAGE plpgsql;

-- =====================================================================
-- IDENTITY
-- =====================================================================

CREATE TABLE users (
  id                 UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  country_code       CHAR(2)      NOT NULL,
  email              CITEXT,
  phone              VARCHAR(20),
  password_hash      VARCHAR(255),
  status             VARCHAR(20)  NOT NULL DEFAULT 'PENDING'
                       CHECK (status IN ('PENDING','ACTIVE','SUSPENDED','DELETED')),
  email_verified_at  TIMESTAMPTZ,
  phone_verified_at  TIMESTAMPTZ,
  mfa_enabled        BOOLEAN      NOT NULL DEFAULT FALSE,
  mfa_method         VARCHAR(20)  CHECK (mfa_method IN ('TOTP','WEBAUTHN','SMS_FALLBACK')),
  last_login_at      TIMESTAMPTZ,
  created_at         TIMESTAMPTZ  NOT NULL DEFAULT now(),
  updated_at         TIMESTAMPTZ  NOT NULL DEFAULT now(),
  deleted_at         TIMESTAMPTZ,
  CONSTRAINT users_email_or_phone CHECK (email IS NOT NULL OR phone IS NOT NULL)
);

-- Uniqueness is per country, not global: the same person may hold accounts in two markets.
CREATE UNIQUE INDEX users_email_country_uk ON users (country_code, email) WHERE email IS NOT NULL AND deleted_at IS NULL;
CREATE UNIQUE INDEX users_phone_country_uk ON users (country_code, phone) WHERE phone IS NOT NULL AND deleted_at IS NULL;
CREATE INDEX users_status_idx ON users (status) WHERE deleted_at IS NULL;

CREATE TRIGGER users_updated_at BEFORE UPDATE ON users
  FOR EACH ROW EXECUTE FUNCTION set_updated_at();

CREATE TABLE user_profiles (
  user_id              UUID PRIMARY KEY REFERENCES users(id) ON DELETE CASCADE,
  display_name         VARCHAR(120),
  avatar_url           TEXT,
  preferred_language   VARCHAR(10)  NOT NULL DEFAULT 'en',
  preferred_city_id    UUID,
  timezone             VARCHAR(64)  NOT NULL DEFAULT 'UTC',
  notification_prefs   JSONB        NOT NULL DEFAULT '{}'::jsonb,
  interests            TEXT[]       NOT NULL DEFAULT '{}',
  onboarding_completed_at TIMESTAMPTZ,
  updated_at           TIMESTAMPTZ  NOT NULL DEFAULT now()
);

CREATE TRIGGER user_profiles_updated_at BEFORE UPDATE ON user_profiles
  FOR EACH ROW EXECUTE FUNCTION set_updated_at();

CREATE TABLE roles (
  id    UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  code  VARCHAR(40) NOT NULL UNIQUE,
  name  VARCHAR(80) NOT NULL,
  -- GLOBAL roles apply everywhere; COUNTRY roles are scoped by user_roles.country_code.
  scope VARCHAR(10) NOT NULL DEFAULT 'COUNTRY' CHECK (scope IN ('GLOBAL','COUNTRY'))
);

CREATE TABLE permissions (
  id       UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  code     VARCHAR(80) NOT NULL UNIQUE,
  resource VARCHAR(60) NOT NULL,
  action   VARCHAR(40) NOT NULL
);

CREATE TABLE user_roles (
  user_id      UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  role_id      UUID NOT NULL REFERENCES roles(id) ON DELETE CASCADE,
  -- NULL country_code means a global role.
  country_code CHAR(2),
  PRIMARY KEY (user_id, role_id, country_code)
);

CREATE TABLE role_permissions (
  role_id       UUID NOT NULL REFERENCES roles(id) ON DELETE CASCADE,
  permission_id UUID NOT NULL REFERENCES permissions(id) ON DELETE CASCADE,
  PRIMARY KEY (role_id, permission_id)
);

-- Consent is purpose-bound, versioned and revocable. A boolean is not an acceptable record.
CREATE TABLE consents (
  id                UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id           UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  purpose           VARCHAR(40) NOT NULL
                      CHECK (purpose IN ('MARKETING','ANALYTICS','AI_PROCESSING','CALL_RECORDING','DATA_SHARE','TERMS')),
  policy_version    VARCHAR(20) NOT NULL,
  granted           BOOLEAN NOT NULL,
  granted_at        TIMESTAMPTZ,
  withdrawn_at      TIMESTAMPTZ,
  source            VARCHAR(20) NOT NULL CHECK (source IN ('REGISTER','SETTINGS','CHECKOUT','ADMIN')),
  country_code      CHAR(2) NOT NULL,
  evidence_snapshot JSONB,
  created_at        TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE INDEX consents_user_purpose_idx ON consents (user_id, purpose);
-- At most one active grant per user+purpose. Withdrawals are supersedes, not overwrites.
CREATE UNIQUE INDEX consents_active_uk ON consents (user_id, purpose) WHERE withdrawn_at IS NULL;

CREATE TABLE data_requests (
  id             UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id        UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  request_type   VARCHAR(30) NOT NULL CHECK (request_type IN ('ACCESS','PORTABILITY','ERASURE','RECTIFICATION')),
  status         VARCHAR(20) NOT NULL DEFAULT 'RECEIVED'
                   CHECK (status IN ('RECEIVED','IN_PROGRESS','COMPLETED','REJECTED')),
  requested_at   TIMESTAMPTZ NOT NULL DEFAULT now(),
  due_at         TIMESTAMPTZ NOT NULL,
  completed_at   TIMESTAMPTZ,
  handled_by     UUID REFERENCES users(id),
  resolution_notes TEXT
);

-- =====================================================================
-- GEOGRAPHY, LOCALE, CATALOG
-- =====================================================================

CREATE TABLE countries (
  code             CHAR(2) PRIMARY KEY,
  name             VARCHAR(80) NOT NULL,
  dial_code        VARCHAR(8) NOT NULL,
  default_currency CHAR(3) NOT NULL,
  default_timezone VARCHAR(64) NOT NULL,
  is_active        BOOLEAN NOT NULL DEFAULT TRUE
);

-- The single row that makes a country turn on without code changes.
-- Adding UAE = inserting a row here plus catalog and provider rows.
CREATE TABLE country_config (
  country_code        CHAR(2) PRIMARY KEY REFERENCES countries(code),
  currency            CHAR(3) NOT NULL,
  timezone            VARCHAR(64) NOT NULL,
  languages           TEXT[] NOT NULL DEFAULT '{en}',
  tax_rules           JSONB NOT NULL DEFAULT '{}'::jsonb,
  payment_provider    VARCHAR(40) NOT NULL,
  enabled_categories  UUID[] NOT NULL DEFAULT '{}',
  support_phone       VARCHAR(20),
  support_email       VARCHAR(120),
  legal_documents     JSONB NOT NULL DEFAULT '{}'::jsonb,
  -- Emergency numbers are configuration. The app must never hard-code them.
  emergency_numbers   JSONB NOT NULL DEFAULT '{}'::jsonb,
  regulatory_notes    TEXT,
  updated_at          TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE TABLE regions (
  id           UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  country_code CHAR(2) NOT NULL REFERENCES countries(code),
  code         VARCHAR(20) NOT NULL,
  name         VARCHAR(120) NOT NULL,
  timezone     VARCHAR(64) NOT NULL,
  UNIQUE (country_code, code)
);

CREATE TABLE cities (
  id         UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  region_id  UUID NOT NULL REFERENCES regions(id) ON DELETE CASCADE,
  name       VARCHAR(120) NOT NULL,
  lat        NUMERIC(9,6),
  lng        NUMERIC(9,6),
  is_active  BOOLEAN NOT NULL DEFAULT TRUE
);

CREATE INDEX cities_region_idx ON cities (region_id) WHERE is_active;
-- Location-aware matching. Needs PostGIS at scale; this btree covers MVP bounding-box queries.
CREATE INDEX cities_lat_lng_idx ON cities (lat, lng) WHERE is_active;

CREATE TABLE languages (
  code         VARCHAR(10) PRIMARY KEY,
  name         VARCHAR(80) NOT NULL,
  native_name  VARCHAR(80) NOT NULL,
  is_rtl       BOOLEAN NOT NULL DEFAULT FALSE,
  is_active    BOOLEAN NOT NULL DEFAULT TRUE
);

-- Longest-common key store. Never store a display string.
CREATE TABLE translations (
  id            UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  key           VARCHAR(200) NOT NULL,
  language_code VARCHAR(10) NOT NULL REFERENCES languages(code),
  value         TEXT NOT NULL,
  version       VARCHAR(20) NOT NULL DEFAULT '1',
  updated_at    TIMESTAMPTZ NOT NULL DEFAULT now(),
  UNIQUE (key, language_code)
);

CREATE INDEX translations_lookup_idx ON translations (key, language_code);

CREATE TABLE categories (
  id                    UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  parent_id             UUID REFERENCES categories(id),
  key                   VARCHAR(60) NOT NULL UNIQUE,
  icon                  VARCHAR(60),
  sort_order            INT NOT NULL DEFAULT 0,
  -- A category needing verified credentials cannot be booked by an unverified expert.
  requires_verification BOOLEAN NOT NULL DEFAULT TRUE,
  is_regulated          BOOLEAN NOT NULL DEFAULT FALSE,
  is_active             BOOLEAN NOT NULL DEFAULT TRUE
);

CREATE INDEX categories_parent_idx ON categories (parent_id);

CREATE TABLE subcategories (
  id          UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  category_id UUID NOT NULL REFERENCES categories(id) ON DELETE CASCADE,
  key         VARCHAR(60) NOT NULL,
  sort_order  INT NOT NULL DEFAULT 0,
  is_active   BOOLEAN NOT NULL DEFAULT TRUE,
  UNIQUE (category_id, key)
);

CREATE TABLE services (
  id               UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  subcategory_id   UUID NOT NULL REFERENCES subcategories(id) ON DELETE CASCADE,
  key              VARCHAR(60) NOT NULL,
  description_key  VARCHAR(200),
  requires_onsite  BOOLEAN NOT NULL DEFAULT FALSE,
  is_active        BOOLEAN NOT NULL DEFAULT TRUE,
  UNIQUE (subcategory_id, key)
);

CREATE TABLE skills (
  id          UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  key         VARCHAR(60) NOT NULL UNIQUE,
  name_key    VARCHAR(200) NOT NULL,
  category_id UUID REFERENCES categories(id),
  is_active   BOOLEAN NOT NULL DEFAULT TRUE
);

-- =====================================================================
-- EXPERT
-- =====================================================================

CREATE TABLE experts (
  id                          UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id                     UUID NOT NULL UNIQUE REFERENCES users(id) ON DELETE CASCADE,
  country_code                CHAR(2) NOT NULL REFERENCES countries(code),
  city_id                     UUID REFERENCES cities(id),
  experience_years            INT NOT NULL DEFAULT 0 CHECK (experience_years >= 0),
  verification_status         VARCHAR(20) NOT NULL DEFAULT 'UNVERIFIED'
                                CHECK (verification_status IN ('UNVERIFIED','PENDING','VERIFIED','REJECTED','EXPIRED','SUSPENDED')),
  pricing_model               VARCHAR(20) NOT NULL DEFAULT 'PER_MINUTE'
                                CHECK (pricing_model IN ('PER_MINUTE','FIXED','BOTH')),
  price_per_minute_minor      BIGINT CHECK (price_per_minute_minor IS NULL OR price_per_minute_minor >= 0),
  fixed_price_minor           BIGINT CHECK (fixed_price_minor IS NULL OR fixed_price_minor >= 0),
  currency                    CHAR(3) NOT NULL,
  response_rate               NUMERIC(5,2) NOT NULL DEFAULT 0,
  response_time_median_sec    INT,
  -- Display counters only. NOT the source of truth for earnings — that is the ledger.
  completed_consultations     INT NOT NULL DEFAULT 0,
  repeat_customer_rate        NUMERIC(5,2) NOT NULL DEFAULT 0,
  cancellation_rate           NUMERIC(5,2) NOT NULL DEFAULT 0,
  rating_avg                  NUMERIC(3,2) NOT NULL DEFAULT 0,
  rating_count                INT NOT NULL DEFAULT 0,
  is_available_now            BOOLEAN NOT NULL DEFAULT FALSE,
  status                      VARCHAR(20) NOT NULL DEFAULT 'ACTIVE'
                                CHECK (status IN ('ACTIVE','PAUSED','SUSPENDED','DEACTIVATED')),
  created_at                  TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at                  TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE INDEX experts_verified_active_idx ON experts (country_code, rating_avg DESC)
  WHERE status = 'ACTIVE' AND verification_status = 'VERIFIED';
CREATE INDEX experts_available_idx ON experts (is_available_now) WHERE status = 'ACTIVE';
CREATE INDEX experts_user_idx ON experts (user_id);

CREATE TRIGGER experts_updated_at BEFORE UPDATE ON experts
  FOR EACH ROW EXECUTE FUNCTION set_updated_at();

CREATE TABLE expert_translations (
  expert_id UUID NOT NULL REFERENCES experts(id) ON DELETE CASCADE,
  locale    VARCHAR(10) NOT NULL REFERENCES languages(code),
  headline  VARCHAR(200) NOT NULL,
  bio       TEXT,
  PRIMARY KEY (expert_id, locale)
);

CREATE TABLE expert_skills (
  expert_id        UUID NOT NULL REFERENCES experts(id) ON DELETE CASCADE,
  skill_id         UUID NOT NULL REFERENCES skills(id) ON DELETE CASCADE,
  proficiency_level INT NOT NULL DEFAULT 3 CHECK (proficiency_level BETWEEN 1 AND 5),
  PRIMARY KEY (expert_id, skill_id)
);

CREATE INDEX expert_skills_skill_idx ON expert_skills (skill_id);

CREATE TABLE expert_languages (
  expert_id     UUID NOT NULL REFERENCES experts(id) ON DELETE CASCADE,
  language_code VARCHAR(10) NOT NULL REFERENCES languages(code),
  fluency      VARCHAR(20) NOT NULL DEFAULT 'FLUENT'
                 CHECK (fluency IN ('BASIC','CONVERSATIONAL','FLUENT','NATIVE')),
  PRIMARY KEY (expert_id, language_code)
);

-- Storage key, never a public URL. Bucket is private; access is via short-lived presigned URL.
CREATE TABLE expert_documents (
  id                UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  expert_id         UUID NOT NULL REFERENCES experts(id) ON DELETE CASCADE,
  doc_type          VARCHAR(40) NOT NULL,
  storage_key       TEXT NOT NULL,
  original_filename VARCHAR(255),
  mime_type         VARCHAR(100),
  size_bytes        BIGINT,
  checksum          VARCHAR(64),
  scan_status       VARCHAR(20) NOT NULL DEFAULT 'PENDING'
                      CHECK (scan_status IN ('PENDING','CLEAN','INFECTED','FAILED')),
  expires_at        TIMESTAMPTZ,
  uploaded_at       TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE INDEX expert_documents_expert_idx ON expert_documents (expert_id);

-- A document without an approved verification row grants nothing.
CREATE TABLE expert_verifications (
  id                UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  expert_id         UUID NOT NULL REFERENCES experts(id) ON DELETE CASCADE,
  verification_type VARCHAR(20) NOT NULL
                      CHECK (verification_type IN ('IDENTITY','QUALIFICATION','EXPERIENCE')),
  status            VARCHAR(20) NOT NULL
                      CHECK (status IN ('PENDING','APPROVED','REJECTED','EXPIRED','REVOKED')),
  verified_by       UUID REFERENCES users(id),
  verified_at       TIMESTAMPTZ,
  expires_at        TIMESTAMPTZ,
  notes             TEXT,
  evidence          JSONB,
  created_at        TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE INDEX expert_verifications_expert_idx ON expert_verifications (expert_id, verification_type, status);

CREATE TABLE expert_availability (
  id          UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  expert_id   UUID NOT NULL REFERENCES experts(id) ON DELETE CASCADE,
  kind        VARCHAR(20) NOT NULL CHECK (kind IN ('RECURRING_SLOT','BLOCK','ONE_OFF')),
  day_of_week SMALLINT CHECK (day_of_week BETWEEN 0 AND 6),
  start_time  TIME,
  end_time    TIME,
  timezone    VARCHAR(64) NOT NULL,
  valid_from  DATE,
  valid_to    DATE,
  is_active   BOOLEAN NOT NULL DEFAULT TRUE
);

CREATE INDEX expert_availability_expert_idx ON expert_availability (expert_id) WHERE is_active;

-- =====================================================================
-- SUPPLY
-- =====================================================================

CREATE TABLE businesses (
  id                     UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  name                   VARCHAR(200) NOT NULL,
  country_code           CHAR(2) NOT NULL REFERENCES countries(code),
  city_id                UUID REFERENCES cities(id),
  business_registration_no VARCHAR(60),
  logo_url               TEXT,
  description_key        VARCHAR(200),
  verification_status    VARCHAR(20) NOT NULL DEFAULT 'UNVERIFIED',
  owner_user_id          UUID NOT NULL REFERENCES users(id),
  status                 VARCHAR(20) NOT NULL DEFAULT 'ACTIVE',
  created_at             TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE TABLE providers (
  id                 UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id            UUID REFERENCES users(id),
  business_id        UUID REFERENCES businesses(id),
  category_id        UUID NOT NULL REFERENCES categories(id),
  service_area_cities UUID[] NOT NULL DEFAULT '{}',
  rating_avg         NUMERIC(3,2) NOT NULL DEFAULT 0,
  completed_jobs     INT NOT NULL DEFAULT 0,
  status             VARCHAR(20) NOT NULL DEFAULT 'ACTIVE',
  created_at         TIMESTAMPTZ NOT NULL DEFAULT now(),
  -- Exactly one owner: an individual or a business, never both.
  CONSTRAINT providers_single_owner CHECK ((user_id IS NOT NULL) <> (business_id IS NOT NULL))
);

-- =====================================================================
-- BOOKING
-- =====================================================================

CREATE TABLE bookings (
  id                    UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  customer_id           UUID NOT NULL REFERENCES users(id),
  expert_id             UUID NOT NULL REFERENCES experts(id),
  provider_id           UUID REFERENCES providers(id),
  -- Catalog snapshot. The catalog may change; the booking must not.
  category_id           UUID NOT NULL REFERENCES categories(id),
  subcategory_id        UUID REFERENCES subcategories(id),
  service_id            UUID REFERENCES services(id),
  state                 VARCHAR(20) NOT NULL DEFAULT 'CREATED'
                          CHECK (state IN ('CREATED','PENDING_PAYMENT','PAID','CONFIRMED','IN_PROGRESS','COMPLETED','REVIEWED','CANCELLED','REFUNDED','DISPUTED','NO_SHOW','EXPIRED')),
  consultation_type     VARCHAR(20) NOT NULL
                          CHECK (consultation_type IN ('CHAT','AUDIO','VIDEO','SCHEDULED','PROJECT')),
  pricing_model_applied VARCHAR(20) NOT NULL CHECK (pricing_model_applied IN ('PER_MINUTE','FIXED')),
  scheduled_start       TIMESTAMPTZ,
  scheduled_end         TIMESTAMPTZ,
  accepted_at           TIMESTAMPTZ,
  started_at            TIMESTAMPTZ,
  ended_at              TIMESTAMPTZ,
  -- Exact pricing inputs at booking time, for dispute resolution.
  price_snapshot        JSONB NOT NULL,
  ai_session_id         UUID,
  idempotency_key       VARCHAR(120) UNIQUE,
  created_at            TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at            TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE INDEX bookings_customer_state_idx ON bookings (customer_id, state);
CREATE INDEX bookings_expert_schedule_idx ON bookings (expert_id, scheduled_start)
  WHERE state IN ('PAID','CONFIRMED','IN_PROGRESS');
CREATE INDEX bookings_state_schedule_idx ON bookings (state, scheduled_start);

CREATE TRIGGER bookings_updated_at BEFORE UPDATE ON bookings
  FOR EACH ROW EXECUTE FUNCTION set_updated_at();

CREATE TABLE consultations (
  id               UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  booking_id       UUID NOT NULL UNIQUE REFERENCES bookings(id) ON DELETE CASCADE,
  channel          VARCHAR(20) NOT NULL,
  -- The billing authority. The client timer is display-only.
  started_at_server TIMESTAMPTZ,
  ended_at_server   TIMESTAMPTZ,
  metered_seconds  BIGINT NOT NULL DEFAULT 0,
  ended_by          VARCHAR(20),
  disconnect_count INT NOT NULL DEFAULT 0,
  -- NULL unless a CALL_RECORDING consent exists. Recording is off by default.
  recording_ref    TEXT,
  summary_id        UUID,
  created_at        TIMESTAMPTZ NOT NULL DEFAULT now(),
  CONSTRAINT consultations_metered_non_negative CHECK (metered_seconds >= 0)
);

CREATE TABLE messages (
  id              UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  consultation_id UUID NOT NULL REFERENCES consultations(id) ON DELETE CASCADE,
  sender_id       UUID NOT NULL REFERENCES users(id),
  message_type    VARCHAR(20) NOT NULL
                    CHECK (message_type IN ('TEXT','IMAGE','VIDEO','AUDIO','FILE','SYSTEM')),
  body            TEXT,
  reply_to_id     UUID REFERENCES messages(id),
  sequence_no     BIGSERIAL,
  created_at      TIMESTAMPTZ NOT NULL DEFAULT now(),
  deleted_at      TIMESTAMPTZ
);

CREATE INDEX messages_consultation_seq_idx ON messages (consultation_id, sequence_no);

CREATE TABLE attachments (
  id               UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  message_id       UUID REFERENCES messages(id) ON DELETE CASCADE,
  owner_user_id    UUID NOT NULL REFERENCES users(id),
  storage_key      TEXT NOT NULL,
  mime_type        VARCHAR(100),
  size_bytes       BIGINT,
  checksum         VARCHAR(64),
  moderation_status VARCHAR(20) NOT NULL DEFAULT 'PENDING'
                     CHECK (moderation_status IN ('PENDING','APPROVED','REJECTED')),
  created_at       TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE TABLE calls (
  id                  UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  consultation_id     UUID NOT NULL REFERENCES consultations(id) ON DELETE CASCADE,
  provider_name       VARCHAR(40) NOT NULL,
  room_name           VARCHAR(120) NOT NULL,
  -- Hash only. A raw call token must never be persisted.
  token_hash          VARCHAR(64) NOT NULL,
  channel             VARCHAR(20) NOT NULL,
  started_at_server   TIMESTAMPTZ,
  ended_at_server     TIMESTAMPTZ,
  quality_flags       JSONB,
  recording_ref       TEXT,
  created_at          TIMESTAMPTZ NOT NULL DEFAULT now()
);

-- =====================================================================
-- MONEY
-- =====================================================================

CREATE TABLE pricing_rules (
  id                    UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  country_code          CHAR(2) NOT NULL REFERENCES countries(code),
  currency              CHAR(3) NOT NULL,
  category_key          VARCHAR(60),
  subcategory_key       VARCHAR(60),
  expert_id             UUID REFERENCES experts(id) ON DELETE CASCADE,
  price_per_minute_minor BIGINT CHECK (price_per_minute_minor IS NULL OR price_per_minute_minor >= 0),
  fixed_price_minor     BIGINT CHECK (fixed_price_minor IS NULL OR fixed_price_minor >= 0),
  tax_rate_bps          INT NOT NULL DEFAULT 0 CHECK (tax_rate_bps BETWEEN 0 AND 10000),
  platform_fee_bps      INT NOT NULL DEFAULT 3000 CHECK (platform_fee_bps BETWEEN 0 AND 10000),
  active                BOOLEAN NOT NULL DEFAULT TRUE,
  created_at            TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at            TIMESTAMPTZ NOT NULL DEFAULT now(),
  -- Exactly one scope level, so resolution order is unambiguous.
  CONSTRAINT pricing_rules_scope CHECK (
    (expert_id IS NOT NULL AND subcategory_key IS NULL AND category_key IS NULL) OR
    (expert_id IS NULL AND subcategory_key IS NOT NULL) OR
    (expert_id IS NULL AND subcategory_key IS NULL AND category_key IS NOT NULL) OR
    (expert_id IS NULL AND subcategory_key IS NULL AND category_key IS NULL)
  )
);

CREATE UNIQUE INDEX pricing_rules_expert_uk ON pricing_rules (expert_id, category_key)
  WHERE expert_id IS NOT NULL;
CREATE UNIQUE INDEX pricing_rules_subcategory_uk ON pricing_rules (subcategory_key, country_code)
  WHERE subcategory_key IS NOT NULL;
CREATE UNIQUE INDEX pricing_rules_category_uk ON pricing_rules (category_key, country_code)
  WHERE category_key IS NOT NULL AND subcategory_key IS NULL;
CREATE UNIQUE INDEX pricing_rules_country_default_uk ON pricing_rules (country_code)
  WHERE category_key IS NULL AND subcategory_key IS NULL AND expert_id IS NULL;

CREATE TRIGGER pricing_rules_updated_at BEFORE UPDATE ON pricing_rules
  FOR EACH ROW EXECUTE FUNCTION set_updated_at();

CREATE TABLE payments (
  id                  UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  customer_id         UUID NOT NULL REFERENCES users(id),
  booking_id          UUID REFERENCES bookings(id),
  provider            VARCHAR(40) NOT NULL,
  provider_payment_id VARCHAR(120),
  -- Mandatory. A retried request returns the original row, never a second charge.
  idempotency_key     VARCHAR(120) NOT NULL UNIQUE,
  amount_minor        BIGINT NOT NULL CHECK (amount_minor >= 0),
  currency            CHAR(3) NOT NULL,
  tax_minor           BIGINT NOT NULL DEFAULT 0,
  platform_fee_minor  BIGINT NOT NULL DEFAULT 0,
  provider_fee_minor  BIGINT NOT NULL DEFAULT 0,
  expert_earning_minor BIGINT NOT NULL DEFAULT 0,
  status              VARCHAR(30) NOT NULL
                        CHECK (status IN ('CREATED','REQUIRES_ACTION','AUTHORIZED','CAPTURED','FAILED','CANCELLED','PARTIALLY_REFUNDED','REFUNDED')),
  failure_code        VARCHAR(60),
  failure_reason      TEXT,
  created_at          TIMESTAMPTZ NOT NULL DEFAULT now(),
  captured_at         TIMESTAMPTZ,
  metadata            JSONB
);

CREATE INDEX payments_customer_idx ON payments (customer_id, created_at DESC);
CREATE INDEX payments_booking_idx ON payments (booking_id);
CREATE INDEX payments_status_idx ON payments (status);

-- Immutable journal of every provider API call. One row per call, never updated.
CREATE TABLE payment_transactions (
  id               UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  payment_id       UUID NOT NULL REFERENCES payments(id) ON DELETE RESTRICT,
  direction        VARCHAR(20) NOT NULL CHECK (direction IN ('CHARGE','REFUND','PAYOUT')),
  provider         VARCHAR(40) NOT NULL,
  provider_txn_id  VARCHAR(120),
  request          JSONB,
  response         JSONB,
  http_status      INT,
  created_at       TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE INDEX payment_transactions_payment_idx ON payment_transactions (payment_id, created_at);

-- ---------------------------------------------------------------------
-- DOUBLE-ENTRY LEDGER — the source of truth for every balance.
--
-- Enforced at three levels:
--   1. Java: LedgerLeg/LedgerEntry constructors reject malformed legs and unbalanced groups.
--   2. DB:   CHECK prevents a row being both debit and credit.
--   3. DB:   deferred constraint trigger verifies balance at COMMIT, so a multi-row insert
--            is verified as a group rather than row by row.
-- ---------------------------------------------------------------------

CREATE TABLE ledger_entries (
  id              UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  -- Every leg of one transaction shares this ID.
  entry_group_id  UUID NOT NULL,
  account_code    VARCHAR(30) NOT NULL
                    CHECK (account_code IN ('CUSTOMER_PAYABLE','EXPERT_PAYABLE','PLATFORM_REVENUE','PAYMENT_GATEWAY','TAX_PAYABLE','PROMOTION_EXPENSE','REFUND_CLEARING')),
  debit_minor     BIGINT NOT NULL DEFAULT 0 CHECK (debit_minor >= 0),
  credit_minor    BIGINT NOT NULL DEFAULT 0 CHECK (credit_minor >= 0),
  currency        CHAR(3) NOT NULL,
  entry_type      VARCHAR(30) NOT NULL
                    CHECK (entry_type IN ('CONSULTATION','PROJECT','SUBSCRIPTION','SERVICE','REFUND','ADJUSTMENT','PAYOUT','TAX','PROMOTION_CREDIT')),
  booking_id      UUID REFERENCES bookings(id),
  payment_id      UUID REFERENCES payments(id),
  refund_id       UUID,
  effective_at    TIMESTAMPTZ NOT NULL DEFAULT now(),
  created_at      TIMESTAMPTZ NOT NULL DEFAULT now(),
  -- A leg is either a debit or a credit, never both and never neither.
  CONSTRAINT ledger_single_side CHECK ((debit_minor > 0) <> (credit_minor > 0))
);

CREATE INDEX ledger_entries_group_idx ON ledger_entries (entry_group_id);
CREATE INDEX ledger_entries_account_idx ON ledger_entries (account_code, effective_at);
CREATE INDEX ledger_entries_payment_idx ON ledger_entries (payment_id);
CREATE INDEX ledger_entries_booking_idx ON ledger_entries (booking_id);

-- Deferred to COMMIT: a balance constraint evaluated per row would fail on the first leg of a
-- valid multi-leg posting.
CREATE OR REPLACE FUNCTION assert_ledger_balanced() RETURNS TRIGGER AS $$
DECLARE
  grp UUID := NEW.entry_group_id;
  d   BIGINT;
  c   BIGINT;
BEGIN
  SELECT COALESCE(SUM(debit_minor),0), COALESCE(SUM(credit_minor),0)
    INTO d, c
  FROM ledger_entries
  WHERE entry_group_id = grp;

  IF d <> c THEN
    RAISE EXCEPTION
      'Ledger group % is unbalanced at commit: debits % != credits %', grp, d, c
      USING ERRCODE = 'check_violation';
  END IF;
  RETURN NULL;
END;
$$ LANGUAGE plpgsql;

CREATE CONSTRAINT TRIGGER ledger_balance_check
  AFTER INSERT ON ledger_entries
  DEFERRABLE INITIALLY DEFERRED
  FOR EACH ROW EXECUTE FUNCTION assert_ledger_balanced();

-- Append-only. A correction is a reversing entry, never an UPDATE.
CREATE OR REPLACE FUNCTION forbid_ledger_mutation() RETURNS TRIGGER AS $$
BEGIN
  RAISE EXCEPTION 'ledger_entries is append-only. Post a reversing entry instead of %', TG_OP
    USING ERRCODE = 'insufficient_privilege';
END;
$$ LANGUAGE plpgsql;

CREATE TRIGGER ledger_no_update BEFORE UPDATE ON ledger_entries
  FOR EACH ROW EXECUTE FUNCTION forbid_ledger_mutation();
CREATE TRIGGER ledger_no_delete BEFORE DELETE ON ledger_entries
  FOR EACH ROW EXECUTE FUNCTION forbid_ledger_mutation();

CREATE TABLE refunds (
  id                 UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  payment_id         UUID NOT NULL REFERENCES payments(id) ON DELETE RESTRICT,
  booking_id         UUID REFERENCES bookings(id),
  requested_by       UUID NOT NULL REFERENCES users(id),
  reason             VARCHAR(60) NOT NULL
                       CHECK (reason IN ('TECHNICAL_FAILURE','EXPERT_NO_SHOW','CUSTOMER_CANCELLATION','DUPLICATE_PAYMENT','SERVICE_DISPUTE','UNAUTHORIZED')),
  amount_minor       BIGINT NOT NULL CHECK (amount_minor > 0),
  expert_reversal_minor BIGINT NOT NULL DEFAULT 0,
  currency           CHAR(3) NOT NULL,
  status             VARCHAR(30) NOT NULL DEFAULT 'REQUESTED'
                       CHECK (status IN ('REQUESTED','UNDER_REVIEW','APPROVED','REJECTED','PARTIAL_REFUND','COMPLETED')),
  reviewed_by        UUID REFERENCES users(id),
  reviewed_at        TIMESTAMPTZ,
  provider_refund_id VARCHAR(120),
  created_at         TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE INDEX refunds_payment_idx ON refunds (payment_id);
CREATE INDEX refunds_status_idx ON refunds (status, created_at DESC);

-- =====================================================================
-- TRUST
-- =====================================================================

CREATE TABLE reviews (
  id                     UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  booking_id             UUID NOT NULL REFERENCES bookings(id),
  customer_id            UUID NOT NULL REFERENCES users(id),
  expert_id              UUID NOT NULL REFERENCES experts(id),
  expertise_rating       SMALLINT NOT NULL CHECK (expertise_rating BETWEEN 1 AND 5),
  communication_rating   SMALLINT NOT NULL CHECK (communication_rating BETWEEN 1 AND 5),
  punctuality_rating     SMALLINT NOT NULL CHECK (punctuality_rating BETWEEN 1 AND 5),
  value_rating           SMALLINT NOT NULL CHECK (value_rating BETWEEN 1 AND 5),
  overall_rating         SMALLINT NOT NULL CHECK (overall_rating BETWEEN 1 AND 5),
  comment                TEXT,
  created_at             TIMESTAMPTZ NOT NULL DEFAULT now(),
  hidden                 BOOLEAN NOT NULL DEFAULT FALSE
);

-- One review per booking, and never a self-review. Enforced in the database so a bug in the
-- service layer cannot create either.
CREATE UNIQUE INDEX reviews_booking_uk ON reviews (booking_id, customer_id);

CREATE OR REPLACE FUNCTION forbid_self_review() RETURNS TRIGGER AS $$
DECLARE
  expert_user UUID;
BEGIN
  SELECT user_id INTO expert_user FROM experts WHERE id = NEW.expert_id;
  IF expert_user = NEW.customer_id THEN
    RAISE EXCEPTION 'Self-review is not permitted' USING ERRCODE = 'check_violation';
  END IF;
  RETURN NEW;
END;
$$ LANGUAGE plpgsql;

CREATE TRIGGER reviews_no_self BEFORE INSERT ON reviews
  FOR EACH ROW EXECUTE FUNCTION forbid_self_review();

CREATE INDEX reviews_expert_idx ON reviews (expert_id, created_at DESC) WHERE NOT hidden;

CREATE TABLE complaints (
  id              UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  booking_id      UUID REFERENCES bookings(id),
  reporter_id     UUID NOT NULL REFERENCES users(id),
  reported_user_id UUID REFERENCES users(id),
  category        VARCHAR(40) NOT NULL
                    CHECK (category IN ('MISCONDUCT','PAYMENT','QUALITY','NO_SHOW','FRAUD','HARASSMENT','WRONG_INFO','TECHNICAL','OTHER')),
  severity        VARCHAR(10) NOT NULL CHECK (severity IN ('LOW','MEDIUM','HIGH','CRITICAL')),
  description     TEXT NOT NULL,
  status          VARCHAR(20) NOT NULL DEFAULT 'OPEN'
                    CHECK (status IN ('OPEN','INVESTIGATING','RESOLVED','DISMISSED','ESCALATED')),
  assigned_to     UUID REFERENCES users(id),
  resolution      TEXT,
  created_at      TIMESTAMPTZ NOT NULL DEFAULT now(),
  resolved_at     TIMESTAMPTZ
);

CREATE INDEX complaints_severity_idx ON complaints (severity, status, created_at DESC);
CREATE INDEX complaints_reporter_idx ON complaints (reporter_id, created_at DESC);

-- =====================================================================
-- COMMS, GROWTH
-- =====================================================================

CREATE TABLE notifications (
  id            UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id       UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  channel       VARCHAR(20) NOT NULL CHECK (channel IN ('PUSH','EMAIL','SMS','WHATSAPP')),
  template_code VARCHAR(60) NOT NULL,
  payload       JSONB NOT NULL DEFAULT '{}'::jsonb,
  status        VARCHAR(20) NOT NULL DEFAULT 'PENDING'
                  CHECK (status IN ('PENDING','SENT','DELIVERED','FAILED','READ')),
  scheduled_at  TIMESTAMPTZ,
  sent_at       TIMESTAMPTZ,
  read_at       TIMESTAMPTZ,
  created_at    TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE INDEX notifications_user_idx ON notifications (user_id, created_at DESC);
CREATE INDEX notifications_pending_idx ON notifications (status, scheduled_at) WHERE status = 'PENDING';

CREATE TABLE promotions (
  id               UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  code             VARCHAR(40) NOT NULL,
  country_code     CHAR(2) NOT NULL REFERENCES countries(code),
  type             VARCHAR(20) NOT NULL CHECK (type IN ('PERCENT','FIXED','CREDIT')),
  value            BIGINT NOT NULL,
  min_amount_minor BIGINT,
  valid_from       TIMESTAMPTZ NOT NULL,
  valid_to         TIMESTAMPTZ NOT NULL,
  max_redemptions  INT,
  redemption_count INT NOT NULL DEFAULT 0,
  is_active        BOOLEAN NOT NULL DEFAULT TRUE,
  UNIQUE (code, country_code)
);

CREATE TABLE subscriptions (
  id                       UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id                  UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  plan_code                VARCHAR(40) NOT NULL,
  subscriber_type          VARCHAR(20) NOT NULL CHECK (subscriber_type IN ('CUSTOMER','EXPERT','BUSINESS')),
  provider                 VARCHAR(40) NOT NULL,
  provider_subscription_id VARCHAR(120),
  status                   VARCHAR(20) NOT NULL,
  current_period_start     TIMESTAMPTZ,
  current_period_end       TIMESTAMPTZ,
  cancel_at                TIMESTAMPTZ,
  created_at               TIMESTAMPTZ NOT NULL DEFAULT now()
);

-- =====================================================================
-- AI
-- =====================================================================

CREATE TABLE ai_sessions (
  id                 UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id            UUID REFERENCES users(id) ON DELETE SET NULL,
  channel            VARCHAR(20) NOT NULL CHECK (channel IN ('TEXT','VOICE','IMAGE','VIDEO','DOCUMENT')),
  locale             VARCHAR(10),
  detected_country   CHAR(2),
  detected_city      VARCHAR(120),
  detected_language  VARCHAR(10),
  intent             VARCHAR(80),
  category_id        UUID REFERENCES categories(id),
  subcategory_id     UUID REFERENCES subcategories(id),
  urgency            VARCHAR(20) CHECK (urgency IN ('LOW','NORMAL','HIGH','EMERGENCY')),
  skills_required    UUID[] NOT NULL DEFAULT '{}',
  recommended_action VARCHAR(40),
  safety_flags       JSONB NOT NULL DEFAULT '{}'::jsonb,
  prompt_version     VARCHAR(40),
  model_name         VARCHAR(60),
  tokens_in          INT,
  tokens_out         INT,
  cost_minor         BIGINT,
  latency_ms         INT,
  created_at         TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE INDEX ai_sessions_user_idx ON ai_sessions (user_id, created_at DESC);
CREATE INDEX ai_sessions_safety_idx ON ai_sessions USING GIN (safety_flags);
CREATE INDEX ai_sessions_category_idx ON ai_sessions (category_id, created_at DESC);

-- Partitioned monthly: ai_messages is the highest-volume table and the shortest retention.
CREATE TABLE ai_messages (
  id                UUID NOT NULL DEFAULT gen_random_uuid(),
  session_id        UUID NOT NULL REFERENCES ai_sessions(id) ON DELETE CASCADE,
  role              VARCHAR(20) NOT NULL CHECK (role IN ('USER','ASSISTANT','SYSTEM','TOOL')),
  content           TEXT,
  -- What gets kept for long-term retention. Raw content follows a shorter policy.
  content_redacted  TEXT,
  attachment_ids    UUID[] NOT NULL DEFAULT '{}',
  tool_calls        JSONB,
  created_at        TIMESTAMPTZ NOT NULL DEFAULT now(),
  PRIMARY KEY (id, created_at)
) PARTITION BY RANGE (created_at);

CREATE TABLE ai_messages_2026_01 PARTITION OF ai_messages FOR VALUES FROM ('2026-01-01') TO ('2026-02-01');
CREATE TABLE ai_messages_2026_02 PARTITION OF ai_messages FOR VALUES FROM ('2026-02-01') TO ('2026-03-01');
CREATE TABLE ai_messages_2026_03 PARTITION OF ai_messages FOR VALUES FROM ('2026-03-01') TO ('2026-04-01');
CREATE TABLE ai_messages_2026_04 PARTITION OF ai_messages FOR VALUES FROM ('2026-04-01') TO ('2026-05-01');

CREATE INDEX ai_messages_session_idx ON ai_messages (session_id, created_at);

-- The record that proves an agent stayed inside its permission boundary.
-- denied_reason populated on refusal is the evidence the control works.
CREATE TABLE ai_actions (
  id                    UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  session_id            UUID NOT NULL REFERENCES ai_sessions(id) ON DELETE CASCADE,
  agent_name            VARCHAR(40) NOT NULL,
  tool_name             VARCHAR(60) NOT NULL,
  arguments             JSONB,
  authorization_decision VARCHAR(20) NOT NULL CHECK (authorization_decision IN ('ALLOWED','DENIED')),
  denied_reason         TEXT,
  result_summary        TEXT,
  duration_ms           INT,
  created_at            TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE INDEX ai_actions_denied_idx ON ai_actions (created_at DESC) WHERE authorization_decision = 'DENIED';
CREATE INDEX ai_actions_agent_idx ON ai_actions (agent_name, created_at DESC);

-- =====================================================================
-- GOVERNANCE — audit_logs is append-only and monthly-partitioned.
-- =====================================================================

CREATE TABLE audit_logs (
  id             UUID NOT NULL DEFAULT gen_random_uuid(),
  actor_user_id  UUID,
  actor_role     VARCHAR(40),
  action         VARCHAR(80) NOT NULL,
  resource_type  VARCHAR(60) NOT NULL,
  resource_id    UUID,
  before_state   JSONB,
  after_state    JSONB,
  reason         TEXT,
  ip_address     INET,
  user_agent     TEXT,
  country_code   CHAR(2),
  created_at     TIMESTAMPTZ NOT NULL DEFAULT now(),
  PRIMARY KEY (id, created_at)
) PARTITION BY RANGE (created_at);

CREATE TABLE audit_logs_2026_01 PARTITION OF audit_logs FOR VALUES FROM ('2026-01-01') TO ('2026-02-01');
CREATE TABLE audit_logs_2026_02 PARTITION OF audit_logs FOR VALUES FROM ('2026-02-01') TO ('2026-03-01');
CREATE TABLE audit_logs_2026_03 PARTITION OF audit_logs FOR VALUES FROM ('2026-03-01') TO ('2026-04-01');
CREATE TABLE audit_logs_2026_04 PARTITION OF audit_logs FOR VALUES FROM ('2026-04-01') TO ('2026-05-01');

CREATE INDEX audit_logs_actor_idx ON audit_logs (actor_user_id, created_at DESC);
CREATE INDEX audit_logs_resource_idx ON audit_logs (resource_type, resource_id, created_at DESC);
CREATE INDEX audit_logs_action_idx ON audit_logs (action, created_at DESC);

CREATE TRIGGER audit_logs_no_update BEFORE UPDATE ON audit_logs
  FOR EACH ROW EXECUTE FUNCTION forbid_ledger_mutation();
CREATE TRIGGER audit_logs_no_delete BEFORE DELETE ON audit_logs
  FOR EACH ROW EXECUTE FUNCTION forbid_ledger_mutation();

-- Audit log reads are themselves sensitive and separately restricted at the application layer.

-- =====================================================================
-- Row-level security: defence in depth behind application authorization.
-- Enabled but not forced, so local development is not blocked. The application enforces
-- ownership on every access; RLS is the backstop if an endpoint forgets.
-- =====================================================================

ALTER TABLE expert_documents ENABLE ROW LEVEL SECURITY;
ALTER TABLE ledger_entries    ENABLE ROW LEVEL SECURITY;
ALTER TABLE data_requests     ENABLE ROW LEVEL SECURITY;

-- =====================================================================
-- Seed: roles, countries, languages, emergency routing.
-- Production seeds run through migrations; these are the reference values.
-- =====================================================================

INSERT INTO countries (code, name, dial_code, default_currency, default_timezone) VALUES
  ('IN', 'India', '+91', 'INR', 'Asia/Kolkata'),
  ('SG', 'Singapore', '+65', 'SGD', 'Asia/Singapore');

INSERT INTO country_config (country_code, currency, timezone, languages, payment_provider, emergency_numbers, support_email) VALUES
  ('IN', 'INR', 'Asia/Kolkata', '{en,hi,te,ta,kn,ml,bn,mr}', 'RAZORPAY',
   '{"police":"112","fire":"101","ambulance":"108","women_helpline":"181"}'::jsonb, 'support@popelry.in'),
  ('SG', 'SGD', 'Asia/Singapore', '{en,zh,ms,ta}', 'STRIPE',
   '{"police":"999","fire":"995","ambulance":"995"}'::jsonb, 'support@popelry.sg');

INSERT INTO languages (code, name, native_name) VALUES
  ('en', 'English', 'English'),
  ('hi', 'Hindi', 'हिन्दी'),
  ('te', 'Telugu', 'తెలుగు'),
  ('ta', 'Tamil', 'தமிழ்'),
  ('kn', 'Kannada', 'ಕನ್ನಡ'),
  ('ml', 'Malayalam', 'മലയാളം'),
  ('bn', 'Bengali', 'বাংলা'),
  ('mr', 'Marathi', 'मराठी'),
  ('zh', 'Mandarin', '中文'),
  ('ms', 'Malay', 'Bahasa Melayu');

INSERT INTO roles (code, name, scope) VALUES
  ('CUSTOMER', 'Customer', 'COUNTRY'),
  ('EXPERT', 'Expert', 'COUNTRY'),
  ('PROVIDER', 'Service Provider', 'COUNTRY'),
  ('BUSINESS', 'Business', 'COUNTRY'),
  ('SUPPORT', 'Support Agent', 'GLOBAL'),
  ('COMPLIANCE', 'Compliance Officer', 'GLOBAL'),
  ('ADMIN', 'Administrator', 'COUNTRY'),
  ('SUPER_ADMIN', 'Super Administrator', 'GLOBAL'),
  ('COUNTRY_ADMIN', 'Country Administrator', 'COUNTRY');

-- Wave 1 categories. Adding a category is an INSERT, not a deployment.
INSERT INTO categories (key, sort_order, requires_verification, is_regulated) VALUES
  ('AI_TECHNOLOGY', 10, TRUE, FALSE),
  ('CAREER_EDUCATION', 20, TRUE, FALSE),
  ('HOME_SERVICES', 30, TRUE, FALSE),
  ('AUTO', 40, TRUE, FALSE),
  ('FASHION_INTERIOR', 50, TRUE, FALSE);

-- Country default pricing. The India and Singapore rates are illustrative pending unit economics.
INSERT INTO pricing_rules (country_code, currency, price_per_minute_minor, fixed_price_minor, tax_rate_bps, platform_fee_bps)
VALUES
  ('IN', 'INR', 2000, 50000, 1800, 3000),
  ('SG', 'SGD', 50, 3000, 900, 3000);
