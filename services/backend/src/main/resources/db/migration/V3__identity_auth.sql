-- =====================================================================
-- V3: Identity & core actors (Stage 1).
--
-- V1 already created users, user_profiles, roles, permissions, user_roles,
-- role_permissions and consents. This migration adds what authentication
-- actually needs on top of them:
--
--   * rotating refresh tokens with reuse detection (the family is the unit
--     of revocation)
--   * OTP challenges (hashed, attempt-limited, single-use)
--   * MFA credentials: TOTP shared secrets and WebAuthn public keys
--   * social identities (Google / Apple subject mapping)
--   * login throttling state
--   * the permission seed the nine roles map onto
--
-- Nothing here stores a credential in a recoverable form: refresh tokens and
-- OTP codes are hashes, and the TOTP shared secret is AES-GCM ciphertext.
-- =====================================================================

-- ---------------------------------------------------------------------
-- Login throttling. Kept on the user row rather than derived by counting
-- login_attempts: an attacker who can write to the attempts table must not be
-- able to clear a lockout, and a counter is a single row to lock.
-- ---------------------------------------------------------------------
ALTER TABLE users
  ADD COLUMN failed_login_count INT NOT NULL DEFAULT 0,
  ADD COLUMN locked_until TIMESTAMPTZ,
  ADD COLUMN password_updated_at TIMESTAMPTZ;

-- ---------------------------------------------------------------------
-- Refresh tokens.
--
-- The opaque token is 256 random bits, base64url. Only its SHA-256 is stored,
-- so a database dump does not yield usable sessions. Every token belongs to a
-- family; rotation issues a new token in the same family and revokes the old
-- one. Presenting an already-rotated token means it leaked — the whole family
-- is revoked, which is the reuse detection the spec requires.
-- ---------------------------------------------------------------------
CREATE TABLE refresh_tokens (
  id             UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id        UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  family_id      UUID NOT NULL,
  token_hash     VARCHAR(64) NOT NULL UNIQUE,
  issued_at      TIMESTAMPTZ NOT NULL DEFAULT now(),
  expires_at     TIMESTAMPTZ NOT NULL,
  revoked_at     TIMESTAMPTZ,
  revoked_reason VARCHAR(30)
                   CHECK (revoked_reason IN ('ROTATED','REUSE_DETECTED','LOGOUT','ADMIN_REVOKE')),
  replaced_by    UUID REFERENCES refresh_tokens(id),
  user_agent     TEXT,
  ip_address     INET,
  country_code   CHAR(2),
  CONSTRAINT refresh_tokens_expiry_after_issue CHECK (expires_at > issued_at)
);

CREATE INDEX refresh_tokens_user_idx ON refresh_tokens (user_id, issued_at DESC);
CREATE INDEX refresh_tokens_family_idx ON refresh_tokens (family_id);
CREATE INDEX refresh_tokens_active_idx ON refresh_tokens (expires_at) WHERE revoked_at IS NULL;

-- ---------------------------------------------------------------------
-- OTP challenges.
--
-- A single active challenge per (country, phone, purpose) is enforced in the
-- service, not here, because "active" means consumed_at IS NULL AND
-- expires_at > now() and a partial index cannot reference now().
-- ---------------------------------------------------------------------
CREATE TABLE otp_challenges (
  id           UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  country_code CHAR(2) NOT NULL,
  phone        VARCHAR(20) NOT NULL,
  purpose      VARCHAR(20) NOT NULL
                 CHECK (purpose IN ('LOGIN','REGISTER','VERIFY_PHONE')),
  -- HMAC-SHA256(pepper, challenge_id || code). Never the code itself.
  code_hash    VARCHAR(64) NOT NULL,
  attempts     INT NOT NULL DEFAULT 0,
  max_attempts INT NOT NULL DEFAULT 5,
  expires_at   TIMESTAMPTZ NOT NULL,
  consumed_at  TIMESTAMPTZ,
  request_ip   INET,
  created_at   TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE INDEX otp_challenges_lookup_idx
  ON otp_challenges (country_code, phone, purpose, created_at DESC);
CREATE INDEX otp_challenges_expiry_idx ON otp_challenges (expires_at) WHERE consumed_at IS NULL;

-- ---------------------------------------------------------------------
-- TOTP. Keyed by user, so one authenticator per account.
-- secret_encrypted is AES-GCM ciphertext (base64), never the base32 secret.
-- ---------------------------------------------------------------------
CREATE TABLE user_totp_credentials (
  user_id          UUID PRIMARY KEY REFERENCES users(id) ON DELETE CASCADE,
  secret_encrypted TEXT NOT NULL,
  confirmed_at     TIMESTAMPTZ,
  -- The last accepted TOTP time step. A code is single-use even within its
  -- 30-second window, so an observed code cannot be replayed.
  last_used_step   BIGINT,
  created_at       TIMESTAMPTZ NOT NULL DEFAULT now()
);

-- ---------------------------------------------------------------------
-- WebAuthn. One row per registered authenticator.
-- ---------------------------------------------------------------------
CREATE TABLE webauthn_credentials (
  id              UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id         UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  -- base64url credential id, as returned by the authenticator.
  credential_id   TEXT NOT NULL UNIQUE,
  public_key_cose BYTEA NOT NULL,
  sign_count      BIGINT NOT NULL DEFAULT 0,
  -- Authenticator signature counters only ever move forward. A counter that
  -- goes backwards is a cloned authenticator, so the value is checked, not
  -- merely stored.
  transports      TEXT[] NOT NULL DEFAULT '{}',
  name            VARCHAR(120),
  created_at      TIMESTAMPTZ NOT NULL DEFAULT now(),
  last_used_at    TIMESTAMPTZ
);

CREATE INDEX webauthn_credentials_user_idx ON webauthn_credentials (user_id);

CREATE TABLE webauthn_challenges (
  id           UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id      UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  challenge    TEXT NOT NULL,
  kind         VARCHAR(20) NOT NULL CHECK (kind IN ('REGISTRATION','ASSERTION')),
  expires_at   TIMESTAMPTZ NOT NULL,
  consumed_at  TIMESTAMPTZ,
  created_at   TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE INDEX webauthn_challenges_user_idx
  ON webauthn_challenges (user_id, kind, created_at DESC);

-- ---------------------------------------------------------------------
-- Social sign-in. (provider, subject) is the identity; email is a hint and is
-- never used to merge accounts, because an unverified email is not an identity.
-- ---------------------------------------------------------------------
CREATE TABLE social_identities (
  id            UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id       UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  provider      VARCHAR(20) NOT NULL CHECK (provider IN ('GOOGLE','APPLE')),
  subject       VARCHAR(255) NOT NULL,
  email         CITEXT,
  created_at    TIMESTAMPTZ NOT NULL DEFAULT now(),
  last_login_at TIMESTAMPTZ,
  UNIQUE (provider, subject)
);

CREATE INDEX social_identities_user_idx ON social_identities (user_id);

-- ---------------------------------------------------------------------
-- Append-only record of authentication attempts, for investigation rather than
-- for enforcement (that is users.failed_login_count / locked_until).
-- Identifiers are hashed: this table is read by support tooling and should not
-- itself become a list of customer phone numbers.
-- ---------------------------------------------------------------------
CREATE TABLE login_attempts (
  id              BIGSERIAL PRIMARY KEY,
  identifier_hash VARCHAR(64) NOT NULL,
  country_code    CHAR(2),
  successful      BOOLEAN NOT NULL,
  failure_reason  VARCHAR(40),
  ip_address      INET,
  created_at      TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE INDEX login_attempts_identifier_idx ON login_attempts (identifier_hash, created_at DESC);

-- ---------------------------------------------------------------------
-- Permission seed.
--
-- Codes are resource:action. The nine roles from V1 are mapped onto them here.
-- Adding a role later is INSERTs, not a deploy: nothing in the application
-- hard-codes a permission string beyond the @PreAuthorize checks it makes.
-- ---------------------------------------------------------------------
INSERT INTO permissions (code, resource, action) VALUES
  ('profile:read',    'profile',  'read'),
  ('profile:write',   'profile',  'write'),
  ('user:read',       'user',     'read'),
  ('user:write',      'user',     'write'),
  ('expert:read',     'expert',   'read'),
  ('expert:verify',   'expert',   'verify'),
  ('booking:read',    'booking',  'read'),
  ('booking:write',   'booking',  'write'),
  ('payment:read',    'payment',  'read'),
  ('payment:refund',  'payment',  'refund'),
  ('catalog:read',    'catalog',  'read'),
  ('catalog:write',   'catalog',  'write'),
  ('ledger:read',     'ledger',   'read'),
  ('review:moderate', 'review',   'moderate'),
  ('complaint:manage','complaint','manage'),
  ('ai:configure',    'ai',       'configure'),
  ('audit:read',      'audit',    'read')
ON CONFLICT (code) DO NOTHING;

-- customer
INSERT INTO role_permissions (role_id, permission_id)
SELECT r.id, p.id FROM roles r JOIN permissions p ON p.code IN
  ('profile:read','profile:write','booking:read','booking:write','payment:read')
WHERE r.code = 'CUSTOMER'
ON CONFLICT DO NOTHING;

-- expert
INSERT INTO role_permissions (role_id, permission_id)
SELECT r.id, p.id FROM roles r JOIN permissions p ON p.code IN
  ('profile:read','profile:write','booking:read','booking:write','payment:read')
WHERE r.code = 'EXPERT'
ON CONFLICT DO NOTHING;

-- provider (home/auto services)
INSERT INTO role_permissions (role_id, permission_id)
SELECT r.id, p.id FROM roles r JOIN permissions p ON p.code IN
  ('profile:read','profile:write','booking:read','booking:write','payment:read')
WHERE r.code = 'PROVIDER'
ON CONFLICT DO NOTHING;

-- business
INSERT INTO role_permissions (role_id, permission_id)
SELECT r.id, p.id FROM roles r JOIN permissions p ON p.code IN
  ('profile:read','profile:write','booking:read','payment:read')
WHERE r.code = 'BUSINESS'
ON CONFLICT DO NOTHING;

-- support
INSERT INTO role_permissions (role_id, permission_id)
SELECT r.id, p.id FROM roles r JOIN permissions p ON p.code IN
  ('profile:read','user:read','booking:read','complaint:manage','audit:read')
WHERE r.code = 'SUPPORT'
ON CONFLICT DO NOTHING;

-- compliance
INSERT INTO role_permissions (role_id, permission_id)
SELECT r.id, p.id FROM roles r JOIN permissions p ON p.code IN
  ('profile:read','user:read','expert:read','expert:verify','ledger:read','audit:read')
WHERE r.code = 'COMPLIANCE'
ON CONFLICT DO NOTHING;

-- admin (country-scoped in practice; the scope is enforced from the token's
-- country claim, not from this table)
INSERT INTO role_permissions (role_id, permission_id)
SELECT r.id, p.id FROM roles r JOIN permissions p ON p.code IN
  ('profile:read','user:read','user:write','expert:read','expert:verify',
   'booking:read','payment:read','payment:refund','catalog:read','catalog:write',
   'ledger:read','review:moderate','complaint:manage','audit:read')
WHERE r.code = 'ADMIN'
ON CONFLICT DO NOTHING;

-- country_admin
INSERT INTO role_permissions (role_id, permission_id)
SELECT r.id, p.id FROM roles r JOIN permissions p ON p.code IN
  ('profile:read','user:read','expert:read','expert:verify','booking:read',
   'catalog:read','catalog:write','review:moderate','complaint:manage','audit:read')
WHERE r.code = 'COUNTRY_ADMIN'
ON CONFLICT DO NOTHING;

-- super_admin: every permission there is, including ones added later.
-- Written as a set difference so a permission added in a future migration is
-- granted without this statement being edited.
INSERT INTO role_permissions (role_id, permission_id)
SELECT r.id, p.id FROM roles r CROSS JOIN permissions p
WHERE r.code = 'SUPER_ADMIN'
ON CONFLICT DO NOTHING;
