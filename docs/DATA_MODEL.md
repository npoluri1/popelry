# Data Model — Global Expert Platform

> Source: FSD §6.3, §7.7–7.9. Design-level ERD. Field types are PostgreSQL 16.
> Conventions: `uuid` PKs, `timestamptz` timestamps, `jsonb` for flexible metadata, soft deletes via `deleted_at`, append-only for financial and audit tables.

---

## 0. Table Inventory

**54 logical tables** across 9 Flyway migrations, plus **10 partitions** (8 monthly + 2 default)
for `ai_messages` and `audit_logs`. 64 `CREATE TABLE` statements in total.

| Migration | Adds | Count |
|---|---|---|
| `V1__core_schema.sql` | Identity, geo/locale, catalog, expert, supply, booking, consultation, money, trust, AI, audit | 46 base |
| `V3__identity_auth.sql` | Refresh tokens, OTP, social identities, TOTP + WebAuthn, login attempts | 7 |
| `V6__expert_supply.sql` | `expert_trust_scores` | 1 |
| `V2, V4, V5, V7, V8, V9` | Seed data and the 10 partition definitions | 0 new tables |

> Earlier revisions of this document, `README.md` and `docs/README.md` claimed **44 tables** while
> the header list enumerated 41. Both figures were wrong. The counts above were derived by counting
> `CREATE TABLE` across `services/backend/src/main/resources/db/migration/` and re-checked against
> the field sections in this document.

---

## 1. Core Design Rules

| Rule | Reason |
|---|---|
| Never hard-code categories | Country > Region > City > Category > Subcategory > Service > Skill, all in tables |
| Never store display strings | Store translation keys, map per language in the same DB |
| Never hard-code prices | Configured by country, currency, category, expert, model, tax, fees, promos |
| Never derive balances from UI sums | Balances computed from a double-entry ledger |
| Never expose internal IDs | Public UUIDs; internal sequences never in API responses |
| Financial + audit tables append-only | No hard delete; corrections posted as reversing entries |

---

## 2. Entity Relationship Overview

```
                         ┌────────────┐
                         │  countries │───┐
                         └─────┬──────┘   │
                    ┌────────────┼──────────┼─────────────┐
                    ▼            ▼          ▼             ▼
              ┌──────────┐ ┌──────────┐ ┌────────┐ ┌──────────────┐
              │  regions │ │  cities  │ │langs  │ │country_config│
              └──────────┘ └──────────┘ └────────┘ └──────────────┘
                                                        (currency, tax,
                                                         payment_provider)

  ┌────────┐ 1:1  ┌───────────────┐
  │  users │─────►│ user_profiles │
  └───┬────┘      └───────────────┘
      │ 1:N
      ├──────►┌────────────────────────┐
      │       │      experts           │──M:N──► skills
      │       │  (expert_profiles)     │──1:N──► expert_documents
      │       │                        │──1:N──► expert_verifications
      │       │                        │──1:N──► expert_availability
      │       │                        │──1:N──► expert_services
      │       └───────────┬────────────┘
      │                   │
      │ 1:M               │ 1:M
      ▼                   ▼
  ┌──────────────────────────────────────────┐
  │                 bookings                 │  state machine (8.2)
  └───┬──────────────┬───────────────┬───────┘
      │ 1:1          │ 1:1           │ 1:M
      ▼              ▼               ▼
  ┌───────────┐ ┌──────────────┐ ┌──────┐
  │consulta-  │ │   payments   │ │calls │
  │   tions   │ └──────┬───────┘ └──────┘
  └──┬────┬───┘        │ 1:M
     │1:M │1:M         ▼
     │    │      ┌───────────────┐
     ▼    ▼      │    refunds    │
 ┌────┐ ┌──────┐ └───────────────┘
 │msg │ │ledger│
 └────┘ └──────┘
```

---

## 3. Identity & Access

### users
| Column | Type | Notes |
|---|---|---|
| id | uuid PK | Public identifier |
| country_code | char(2) | FK → countries. Drives locale, currency, payment |
| email | citext | Unique per country, nullable (phone-only users) |
| phone | varchar(20) | E.164. India +91, Singapore +65 |
| password_hash | varchar | Argon2id. **Never plaintext** |
| status | enum | PENDING, ACTIVE, SUSPENDED, DELETED |
| email_verified_at | timestamptz | |
| phone_verified_at | timestamptz | |
| mfa_enabled | bool | Mandatory for EXPERT, ADMIN, SUPER_ADMIN |
| mfa_method | enum | TOTP, WEBAUTHN, SMS_FALLBACK |
| last_login_at | timestamptz | |
| created_at / updated_at / deleted_at | timestamptz | Soft delete → PDPA right to erasure handled by anonymization job |

Indexes: `(country_code, email)`, `(country_code, phone)`, `status`

### user_profiles
`user_id` PK/FK, `display_name`, `avatar_url`, `preferred_language`, `preferred_city_id`, `timezone`, `notification_prefs jsonb`, `interests text[]`, `onboarding_completed_at`

### roles / permissions
`roles(id, code, name, scope)` — scope is GLOBAL or COUNTRY
`permissions(id, code, resource, action)`
`user_roles(user_id, role_id, country_code NULL)` — NULL country = global role
`role_permissions(role_id, permission_id)`

Role catalog: `CUSTOMER, EXPERT, PROVIDER, BUSINESS, SUPPORT, COMPLIANCE, ADMIN, SUPER_ADMIN, COUNTRY_ADMIN`

### consents
Purpose-bound, versioned, revocable. **Never a boolean.**

| Column | Notes |
|---|---|
| consent_id | uuid PK |
| user_id | FK |
| purpose | enum: MARKETING, ANALYTICS, AI_PROCESSING, CALL_RECORDING, DATA_SHARE |
| policy_version | varchar — which version of the policy was agreed |
| granted | bool |
| granted_at / withdrawn_at | timestamptz |
| source | enum: REGISTER, SETTINGS, CHECKOUT, ADMIN |
| country_code | Consent is per-jurisdiction |
| evidence_snapshot | jsonb — the actual text shown |

### data_requests
Subject access / erasure / portability requests.
`id, user_id, request_type, status, requested_at, due_at, completed_at, handled_by, resolution_notes`

### refresh_tokens — rotation with reuse detection
Added in `V3`. The refresh token is stored as a **hash**, never in plaintext.

| Column | Notes |
|---|---|
| family_id | uuid — every token descending from one login shares this |
| token_hash | varchar(64) UNIQUE — the token itself is never stored |
| revoked_at / revoked_reason | `ROTATED, REUSE_DETECTED, LOGOUT, ADMIN_REVOKE` |
| replaced_by | FK → the token that superseded this one |
| user_agent / ip_address / country_code | Session binding context for reuse investigation |
| expires_at | `CHECK (expires_at > issued_at)` |

Rotation chains are the point. Presenting a token that is already revoked means either a stolen
token or a race, and the family is revoked on `REUSE_DETECTED` so the attacker and the victim are
both logged out — the standard OAuth 2.0 BCP treatment, and the FSD's "refresh rotation with reuse
detection".

### otp_challenges
`id, country_code, phone, purpose (LOGIN|REGISTER|VERIFY_PHONE), code_hash, attempts, max_attempts, expires_at, consumed_at, request_ip, created_at`

`code_hash` is `HMAC-SHA256(pepper, challenge_id || code)` — never the code, and never a bare
hash, because the input space is 10^6 and a plain hash is enumerable offline. `max_attempts`
(5) with an incrementing counter bounds guessing. `consumed_at` makes a code single-use.

### login_attempts
`id, identifier_hash, country_code, successful, failure_reason, ip_address, created_at`

`identifier_hash` rather than the email or phone: this table is queried on every login attempt and
retained for abuse investigation, so holding raw identifiers would put the credential identifier in
an append-only table with a long life — the same reason `audit_logs` minimises personal data.

### user_totp_credentials
`user_id` PK/FK · `secret_encrypted text` · `confirmed_at` · `last_used_step bigint`

The TOTP secret is encrypted at rest (`SecretCipher`), never stored plaintext. `last_used_step`
records the last accepted time step: TOTP codes are valid for a 30-second window, and without this
a code observed in transit could be replayed inside that same window.

### webauthn_credentials
`id, user_id, credential_id TEXT UNIQUE, public_key_cose BYTEA, sign_count, transports text[], name, created_at, last_used_at`

`credential_id` is the base64url id from the authenticator. `sign_count` is **checked, not merely
stored**: WebAuthn signature counters only ever increase, so a counter that moves backwards
indicates a cloned authenticator and the assertion must be rejected.

### webauthn_challenges
`id, user_id, challenge, kind (REGISTRATION|ASSERTION), expires_at, consumed_at, created_at`

Single-use and expiring. Without this, a captured WebAuthn challenge could be replayed against the
assertion endpoint.

---

## 4. Geography, Locale & Catalog

### countries
`code char(2) PK` (IN, SG, AE…), `name`, `dial_code`, `default_currency`, `default_timezone`, `is_active`

### country_config
The single row that makes a country "turn on" without code changes.
`country_code PK, currency, timezone, languages text[], tax_rules jsonb, payment_provider, enabled_categories uuid[], support_phone, support_email, legal_documents jsonb, emergency_numbers jsonb, regulatory_notes text`

> **Emergency numbers belong here.** FSD §3.6 requires routing to local emergency services; the numbers are per-country configuration, not hard-coded constants.

### regions / cities
`regions(id, country_code, code, name, timezone)`
`cities(id, region_id, name, lat, lng, is_active)` — index on `(region_id)`, geo index for location-aware matching

### languages
`code varchar PK` (en, hi, te, ta, kn, ml, bn, mr, zh, ms), `name`, `native_name`, `is_rtl`, `is_active`

### translations
Longest-common key store backing `key = "category.home_services"`.
`id, key, language_code, value, version, updated_at` — UNIQUE `(key, language_code)`

Fallback chain: `te → en`. Missing translation falls back, never renders a raw key.

### categories
`id, parent_id NULL, key, icon, sort_order, requires_verification bool, is_regulated bool, is_active`

Self-referencing for the hierarchy. Enables adding Legal/Finance/Travel/Health later with zero code change.

### subcategories / services / skills
`subcategories(id, category_id, key, sort_order, is_active)`
`services(id, subcategory_id, key, description_key, requires_onsite bool, is_active)`
`skills(id, key, name_key, category_id NULL)` — global skill taxonomy, e.g. `python`, `plumbing`, `electrical`, `cv_diagnostics`

---

## 5. Expert Domain

### experts
| Column | Notes |
|---|---|
| id | uuid PK |
| user_id | FK → users, UNIQUE. One expert profile per user |
| headline / bio | Localized in `expert_translations` |
| experience_years | int |
| verification_status | enum: UNVERIFIED, PENDING, VERIFIED, REJECTED, EXPIRED, SUSPENDED |
| pricing_model | enum: PER_MINUTE, FIXED, BOTH |
| price_per_minute_minor | bigint — **minor units only** |
| fixed_price_minor | bigint, nullable |
| currency | char(3) |
| response_rate | numeric(5,2) — % of requests answered |
| response_time_median_sec | int |
| completed_consultations | int — denormalized counter for display only; **not** the source of truth for earnings |
| repeat_customer_rate | numeric(5,2) |
| cancellation_rate | numeric(5,2) |
| rating_avg | numeric(3,2) |
| rating_count | int |
| is_available_now | bool — cache flag, refreshed by availability scheduler |
| status | enum: ACTIVE, PAUSED, SUSPENDED, DEACTIVATED |
| created_at / updated_at | |

Indexes: `(verification_status, status)`, `(is_available_now)`, `(country_code, rating_avg DESC)`, full-text on `headline`

### expert_translations
`expert_id, locale, headline, bio` — UNIQUE `(expert_id, locale)`

### expert_skills
`expert_id, skill_id, proficiency_level` — UNIQUE `(expert_id, skill_id)`. Core of matching.

### expert_languages
`expert_id, language_code, fluency` — UNIQUE pair. Core of matching.

### expert_documents
Qualification evidence.
`id, expert_id, doc_type, storage_key, original_filename, mime_type, size_bytes, checksum, uploaded_at, scan_status, expires_at`

`storage_key` points at S3 with server-side encryption + restricted bucket policy. Never a public URL.

### expert_verifications
Audit-grade verification record.
`id, expert_id, verification_type (IDENTITY|QUALIFICATION|EXPERIENCE), status, verified_by, verified_at, expires_at, notes, evidence jsonb`

> FSD §6.7: never allow experts to claim qualifications without verification. A document row without an approved verification row grants nothing.

### expert_availability
`id, expert_id, kind (RECURRING_SLOT|BLOCK|ONE_OFF), day_of_week, start_time, end_time, timezone, valid_from, valid_to, is_active`

Expert states (FSD §6.10): `AVAILABLE_NOW, AVAILABLE_LATER, SCHEDULED, AWAY, OFFLINE`

> One-off blocks and appointment holds are modelled as `expert_availability` rows with
> `kind = ONE_OFF` rather than as a separate overrides table. An earlier draft of this document
> specified `expert_availability_overrides`; that table does not exist in any migration, so it
> granted no capability. Date-specific overrides land with Stage 5's slot-conflict enforcement,
> which is the first caller that needs them.

### expert_trust_scores
Added in `V6`. The composite trust score is derived, so it is stored as a *snapshot* with the
components that produced it, never as columns that a UI sums.

`expert_id` PK/FK · `score numeric(5,2) CHECK (score BETWEEN 0 AND 100)` · `score_version int` ·
`components jsonb` · `computed_at`

`components` holds the per-component breakdown (identity, qualification, experience, response rate,
completed sessions, repeat customers, cancellation rate, rating) so the composite is explainable to
the user — rule 8 requires paid placement to be a *visible, separate* signal, which is only
possible if the components behind the score are stored, not recomputed on demand from different
sources. `score_version` lets a weight change be detected and recomputed.

---

## 6. Supply Side

### businesses
`id, name, country_code, city_id, business_registration_no, logo_url, description_key, verification_status, owner_user_id, status`

### providers
A person or vehicle delivering local/onsite service.
`id, user_id NULL, business_id NULL, category_id, service_area_city_ids uuid[], rating_avg, completed_jobs, status`

Constraint: exactly one of `user_id` / `business_id`.

---

## 7. Booking & Consultation

### bookings
| Column | Notes |
|---|---|
| id | uuid PK |
| customer_id | FK → users |
| expert_id | FK → experts |
| provider_id | FK → providers, nullable (consultation-only bookings) |
| category_id / subcategory_id / service_id | Snapshot — the catalog may change later; the booking must not |
| state | enum — see state machine below |
| consultation_type | enum: CHAT, AUDIO, VIDEO, SCHEDULED, PROJECT |
| pricing_model_applied | enum: PER_MINUTE, FIXED |
| scheduled_start / scheduled_end | timestamptz |
| accepted_at / started_at / ended_at | |
| price_snapshot | jsonb — the exact price inputs used at booking time, for dispute resolution |
| idempotency_key | varchar UNIQUE — creation is retry-safe |
| created_at / updated_at | |

Index: `(customer_id, state)`, `(expert_id, scheduled_start)`, `(state, scheduled_start)`

### Booking state machine
```
CREATED → PENDING_PAYMENT → PAID → CONFIRMED → IN_PROGRESS → COMPLETED → REVIEWED
Terminal alternatives: CANCELLED · REFUNDED · DISPUTED · NO_SHOW · EXPIRED
```
Transitions validated server-side against an explicit allow-map. The client may *request* a transition; it can never assert one. Every transition writes an `audit_logs` row.

### consultations
`id, booking_id, channel, started_at_server, ended_at_server, metered_seconds, ended_by, disconnect_count, recording_ref NULL, summary_id NULL`

> `started_at_server` is the **billing authority** (FSD §7.9). The mobile timer is display-only.

### messages / attachments
`messages(id, consultation_id, sender_id, message_type (TEXT|IMAGE|VIDEO|AUDIO|FILE|SYSTEM), body, reply_to_id, created_at, deleted_at)`
`attachments(id, message_id NULL, owner_user_id, storage_key, mime_type, size_bytes, checksum, moderation_status)`

Index: `(consultation_id, created_at)`

### calls
`id, consultation_id, provider_name, room_name, token_hash, channel, started_at_server, ended_at_server, quality_flags jsonb, recording_ref NULL`

`recording_ref` stays NULL unless consent exists for `CALL_RECORDING` (FSD §8.3 — recording OFF by default).

---

## 8. Money

### payments
`id, customer_id, booking_id NULL, provider, provider_payment_id, idempotency_key UNIQUE, amount_minor, currency, tax_minor, platform_fee_minor, provider_fee_minor, expert_earning_minor, status, failure_code, failure_reason, created_at, captured_at, metadata jsonb`

Status: `CREATED, REQUIRES_ACTION, AUTHORIZED, CAPTURED, FAILED, CANCELLED, PARTIALLY_REFUNDED, REFUNDED`

> All amounts are integers in **minor units** (paise, cents). No floats anywhere in the money path.

### pricing_rules — prices are configuration, never code
Rule 9 is a schema constraint, not a convention. Nothing in `payments` accepts a client-supplied
amount; the amount is derived from these rows.

| Column | Notes |
|---|---|
| id | uuid PK |
| country_code | FK → countries. Every price is country-scoped: currency and tax differ |
| currency | char(3) |
| category_key / subcategory_key / expert_id | Nullable — these three columns *are* the scope |
| price_per_minute_minor / fixed_price_minor | bigint, `>= 0`, nullable |
| tax_rate_bps / platform_fee_bps | int `BETWEEN 0 AND 10000` (basis points; 2000 = 20%) |
| active | bool — deactivation, never delete, so historical prices stay reproducible |

`CONSTRAINT pricing_rules_scope` enforces **exactly one scope level**, so the resolution order in
`PricingEngine` is unambiguous:

```
expert override (this category) → expert default → subcategory → category → country default
```

Four partial unique indexes back this: one per scope level. A duplicate rule at the same level is
impossible, which is what stops an ambiguous resolution from silently picking a row.

`V9__stage5_pricing_rules.sql` seeds the Wave 1 country defaults (20% platform fee, **0% tax**).
Tax is deliberately zero — GST treatment of platform fees is a counsel question, not an engineering
one, and is open in `COMPLIANCE_MATRIX.md`. **No match is an error** (`PRICING_NOT_CONFIGURED`),
never a fallback to zero: silently pricing a consultation at zero is a revenue leak that surfaces
during reconciliation weeks later.

### payment_transactions
Immutable provider-call journal: one row per provider API call.
`id, payment_id, direction (CHARGE|REFUND|PAYOUT), provider, provider_txn_id, request jsonb, response jsonb, http_status, created_at`

### ledger_entries — DOUBLE ENTRY
The source of truth for every balance.

| Column | Notes |
|---|---|
| id | uuid PK |
| entry_group_id | uuid — all legs of one transaction share this |
| account_code | enum: CUSTOMER_PAYABLE, EXPERT_PAYABLE, PLATFORM_REVENUE, PAYMENT_GATEWAY, TAX_PAYABLE, PROMOTION_EXPENSE, REFUND_CLEARING |
| debit_minor / credit_minor | bigint — **exactly one is non-zero per row** |
| currency | char(3) |
| booking_id / payment_id / refund_id | FKs, nullable |
| entry_type | enum: CONSULTATION, PROJECT, SUBSCRIPTION, SERVICE, REFUND, ADJUSTMENT, PAYOUT, TAX |
| effective_at | timestamptz |
| created_at | |

**Invariants (enforced by deferred constraint trigger):**
1. Every `entry_group_id` sums to zero: `SUM(debit) = SUM(credit)`
2. No row has both debit and credit non-zero
3. Rows are insert-only — corrections are reversing entries, never updates

Expert balance = `SUM(credit) - SUM(debit)` where `account_code = EXPERT_PAYABLE`. Never summed from the UI transaction list.

```
CONSULTATION EXAMPLE  (India, per-minute, ₹20 customer price)
  group: g-001
  ├─ CUSTOMER_PAYABLE    debit  2000
  ├─ EXPERT_PAYABLE      credit 1400
  ├─ PLATFORM_REVENUE    credit  600
  └─ (sum debits 2000 = sum credits 2000 ✓)
```

### refunds
`id, payment_id, booking_id, requested_by, reason, amount_minor, currency, status, reviewed_by, reviewed_at, provider_refund_id, partial bool, created_at`

Status: `REQUESTED → UNDER_REVIEW → APPROVED | REJECTED → (PARTIAL_REFUND) → COMPLETED`

Refund posts reversing ledger entries. Admins cannot delete or silently edit a financial record (FSD §6.14).

---

## 9. Trust & Governance

### reviews
`id, booking_id UNIQUE-per-booking, customer_id, expert_id, expertise_rating, communication_rating, punctuality_rating, value_rating, overall_rating, comment, created_at, hidden bool`

Anti-gaming (FSD §6.21):
- CHECK: `reviews.customer_id <> experts.user_id` — no self-review
- UNIQUE `(booking_id, customer_id)` — no duplicates
- Reviews only on COMPLETED bookings
- Refund-conditional review detection flagged in `complaints`/fraud scoring

### complaints
`id, booking_id, reporter_id, reported_user_id, category (MISCONDUCT|PAYMENT|QUALITY|NO_SHOW|FRAUD|HARASSMENT|WRONG_INFO|TECHNICAL|OTHER), severity (LOW|MEDIUM|HIGH|CRITICAL), description, status, assigned_to, resolution, created_at, resolved_at`

### audit_logs — APPEND ONLY
`id, actor_user_id, actor_role, action, resource_type, resource_id, before_state jsonb, after_state jsonb, reason, ip_address, user_agent, country_code, created_at`

No UPDATE or DELETE grants on this table. Tracked events: commission changed, verification approved, refund issued, bank account changed, expert suspended, data export, role granted, pricing config changed.

### notifications
`id, user_id, channel (PUSH|EMAIL|SMS|WHATSAPP), template_code, payload jsonb, status, scheduled_at, sent_at, read_at`

Template codes drive content so wording is never hard-coded in business logic.

### promotions / subscriptions
`promotions(id, code, country_code, type (PERCENT|FIXED|CREDIT), value, min_amount_minor, valid_from, valid_to, max_redemptions, redemption_count, is_active)`
`subscriptions(id, user_id, plan_code, subscriber_type, provider, provider_subscription_id, status, current_period_start, current_period_end, cancel_at)`

---

## 10. AI Domain

### ai_sessions
`id, user_id, channel (TEXT|VOICE|IMAGE|VIDEO|DOCUMENT), locale, detected_country, detected_city, detected_language, intent, category_id, subcategory_id, urgency, skills_required uuid[], recommended_action, safety_flags jsonb, prompt_version, model_name, tokens_in, tokens_out, cost_minor, latency_ms, created_at`

Index: `(user_id, created_at DESC)`, `(safety_flags->>'escalated')` for emergency auditing

### ai_messages
`id, session_id, role (USER|ASSISTANT|SYSTEM|TOOL), content, content_redacted, attachment_ids uuid[], tool_calls jsonb, created_at`

> `content_redacted` is what gets stored for long-term retention. Raw content follows the shorter retention policy (FSD §8.3).

### ai_actions
Tool-call audit — the record that proves an agent stayed in its lane.
`id, session_id, agent_name, tool_name, arguments jsonb, authorization_decision, denied_reason, result_summary, duration_ms, created_at`

`denied_reason` populated when a tool call was refused. This table is how you demonstrate AI tool-permission compliance during an audit.

---

## 11. Indexing Strategy

| Pattern | Index |
|---|---|
| Customer booking history | `bookings(customer_id, state)` |
| Expert schedule lookup | `bookings(expert_id, scheduled_start)` WHERE state IN ('PAID','CONFIRMED') |
| Expert search by locale | `experts(country_code, rating_avg DESC)` + full-text on headline |
| Available-now experts | `experts(is_available_now) WHERE status='ACTIVE' AND verification_status='VERIFIED'` |
| Skill matching | `expert_skills(skill_id)` + `expert_skills(expert_id)` |
| Ledger balance | `ledger_entries(account_code, effective_at)` |
| Idempotency | UNIQUE on `payments.idempotency_key`, `bookings.idempotency_key` |
| Audit trail | `audit_logs(actor_user_id, created_at DESC)`, `audit_logs(resource_type, resource_id)` |
| Emergency audit | `ai_sessions` GIN on `safety_flags` |

---

## 12. Migration Strategy

| Phase | Approach |
|---|---|
| Schema definition | Flyway, versioned SQL, never `ddl-auto: update` in production |
| Migrations | Backward-compatible expand → migrate → contract. Never destructive in the same release as code change |
| Large backfills | Out-of-band job, resumable, rate-limited against the live DB |
| Ledger | Deployed early. Retrofitting a ledger onto live transactions is the single most expensive mistake available in this schema |
| Audit logs | Partitioned monthly from day one |
| ai_messages | Partitioned by month; content retention enforced by drop partition |
| Row-level security | Enabled for `users`, `expert_documents`, `ledger_entries` — defense in depth behind app authorization |

---

## 13. Open Data-Model Questions

1. **Data residency** — FSD §8.3 says decide country by country. Current schema assumes a single DB. If India or Singapore requires regional storage, the split strategy must be decided **now**: Stage 2 is done and later stages are writing against this schema, so the window in which this is cheap has closed.
2. **Wallet** — no stored-value wallet in MVP (FSD §6.14). If a later market requires one, it needs its own ledger account types, not a column on `users`.
3. **Cross-border settlement** — IN and SG payouts are different rails. `payment_transactions` is shaped for it and `LedgerService.providerSettlement`/`expertPayout` build the postings, but no settlement job drives them yet and the flow needs legal confirmation.
4. ~~Trust score formula~~ **Resolved in Stage 2.** `expert_trust_scores` materializes the composite with its `components` jsonb and a `score_version`, so the score is explainable per FSD §6.9 rather than a bare number.

---

*Traceable to FSD §6.3, §7.7–7.9, §8.3. Field-level types subject to Stage 0 review.*
