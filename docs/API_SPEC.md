# API Specification — Global Expert Platform

> Source: FSD §6.11, §7.11. REST + WebSocket. Base path `/v1`.
> All monetary values are integers in **minor units** with an explicit currency field. Never floats.

---

## 0. Implementation status — read this first

This document is **both a design specification and a forward plan**. It deliberately describes
endpoints that are not built yet, because the stages are planned. That makes it dangerous to read
as a statement of what the server will answer today.

Legend: **✅ implemented** · **🟡 partial** · **⬜ planned, not implemented** · **🔧 dev-only, must be deleted before launch**

Derivation: the implemented list was extracted from the `@*Mapping` annotations in
`services/backend/src/main/java/com/popelry/platform/**/api/*Controller.java` (87 mappings) and
diffed against this document. `packages/contracts/openapi/` holds the generated contract.

| Area | Endpoints | State |
|---|---|---|
| Auth, sessions, OTP, social, TOTP, WebAuthn | 19 | ✅ All implemented |
| Profile | 2 | ✅ |
| Consents | 2 | ✅ |
| Catalog read | 6 | ✅ `/v1/catalog/countries`, `/countries/{code}`, `/categories`, `/skills`, `/cities` |
| Catalog admin CRUD + translations | 13 | ✅ |
| Experts (public search, profile, supply) | 15 | ✅ |
| AI intake | 1 | ✅ `POST /v1/intake` — see §7, the path differs from `/v1/ai/intake` |
| AI clarify, summarize, translate | 3 | ⬜ Planned (post-pilot / V2) |
| Bookings | 11 | ✅ |
| Chat over HTTP | 2 | 🟡 `GET`/`POST /v1/bookings/{bookingId}/messages` — **no WebSocket**; see §11 |
| Payments | 6 | ✅ Capture reachable only via the dev seam — see §10 |
| Refunds | 2 | ✅ But staff-initiated only; customer-initiated refunds are Stage 8 |
| Ledger balances | 1 | ✅ `GET /v1/payments/ledger/balances` (spec said `GET /v1/ledger/entries`) |
| Reviews & complaints | 4 | 🟡 No resolve endpoint, no customer refund request path |
| Privacy export / erasure | 3 | ⬜ Stage 9 |
| Admin analytics, audit-log query, suspend, refund approval | 12 | ⬜ Stage 8–9 |
| Realtime WebSocket + call signaling | — | 🟡 Chat gateway scaffolded in `services/realtime/` (protocol + hub, unit-tested); call signaling not started (Stage 7) |
| Inbound webhooks | 6 events | ⬜ Stage 5 open item — HMAC verification, replay protection and DLQ not built |

### Deviations from the paths written below

The design headings below are kept as written so the design intent stays readable. Where the
implementation differs, the implemented path wins:

| Spec path | Implemented path | Why |
|---|---|---|
| `GET/POST /v1/privacy/consents` | `GET/POST /v1/consents` | Simpler base path; no separate privacy prefix |
| `GET /v1/categories`, `GET /v1/skills` | `GET /v1/catalog/categories`, `/v1/catalog/skills` | Consistent with the other catalog reads |
| `POST /v1/reviews` | `POST /v1/bookings/{bookingId}/review` | A review is only valid for a booking that happened; the booking is the resource |
| `POST /v1/refunds`, `GET /v1/refunds` | `POST/GET /v1/payments/{id}/refunds` | Refunds belong to a payment, and the split is staff policy, not customer input |
| `GET /v1/ledger/entries` | `GET /v1/payments/ledger/balances` | Balances derived from the ledger are what callers actually need |
| `POST /v1/experts/me` | `POST /v1/experts/apply` | Creates the expert row; profile updates are `PATCH /v1/experts/me` |
| `POST /v1/admin/experts/{id}/verify` | `POST /v1/admin/experts/{expertId}/verifications/{verificationId}/decision` | A decision applies to one verification claim, not to an expert |
| `GET /v1/admin/categories` | `GET /v1/admin/catalog/tree`, `/catalog/skills` | The editor wants the untranslated tree, not the localized one |
| `POST /v1/ai/intake`, `POST /v1/ai/match` | `POST /v1/intake`, AI-platform `POST /internal/v1/match` | Intake is customer-facing, matching is internal |

### Implemented but not in this document

| Endpoint | Purpose |
|---|---|
| `POST /v1/bookings/{id}/payment-intent` | Lifecycle seam: `CREATED` → `PENDING_PAYMENT` |
| `POST /v1/payments/{id}/capture` | Capture operation the provider adapter will call back into |
| `GET/POST /v1/bookings/{bookingId}/messages` | HTTP message read/write (Stage 6 partial) |
| `POST /v1/auth/logout` | Ends the session |
| `GET /v1/auth/mfa/credentials` | Lists registered MFA methods |
| `GET /v1/admin/users/{userId}` | Support lookup |
| `GET /.well-known/jwks.json` | JWKS for external token verification |
| `POST /internal/dev/token` 🔧 | Local development only — config flag **and** shared secret |
| `POST /internal/dev/bookings/{id}/mark-paid` 🔧 | Stage 5 webhook stand-in — **delete, do not disable** |
| `POST /internal/dev/payments/{id}/confirm` 🔧 | Stage 5 webhook stand-in — **delete, do not disable** |
| `GET /internal/catalog/keys` | Server-to-server catalog key fetch |

---

## 1. Conventions

### Base URLs
| Environment | URL |
|---|---|
| Local | `http://localhost:8080/v1` |
| Staging | `https://api.staging.<domain>/v1` |
| Production | `https://api.<domain>/v1` |

### Transport security
TLS 1.2+ mandatory everywhere, including local-network hops. HSTS with `max-age=31536000; includeSubDomains; preload`. Certificates from ACM, auto-renewed.

### Authentication
```
Authorization: Bearer <access_token>
Idempotency-Key: <uuid>          # required on POST /payments, POST /bookings
X-Request-Id: <uuid>             # optional; generated if absent
X-Correlation-Id: <uuid>         # spans client → AI platform
```

- Access token: JWT, **15 min** TTL, HS256/RS256 asymmetric signing
- Refresh token: **30 days**, rotated on every use, reuse detection revokes the family
- MFA mandatory: EXPERT, ADMIN, SUPER_ADMIN, COMPLIANCE

### Standard response envelope
```json
{
  "success": true,
  "data": { },
  "meta": {
    "request_id": "uuid",
    "timestamp": "2026-01-15T10:30:00Z"
  }
}
```

### Standard error envelope
```json
{
  "success": false,
  "error": {
    "code": "BOOKING_INVALID_STATE",
    "message": "Booking cannot transition from PAID to IN_PROGRESS",
    "details": { "current_state": "PAID", "requested": "IN_PROGRESS" },
    "field_errors": [ { "field": "scheduled_start", "reason": "must be in the future" } ]
  },
  "meta": { "request_id": "uuid", "timestamp": "..." }
}
```

Error `message` is safe to show a user. Diagnostics go to logs, correlated by `request_id`. Never leak stack traces, SQL, or internal hostnames.

### Pagination
Cursor-based for all list endpoints.
```
GET /v1/experts?cursor=eyJpZCI6Ii4uLiJ9&limit=20
{ "data": [...], "meta": { "next_cursor": "...", "has_more": true } }
```

### Versioning
`/v1` is frozen once a pilot is live. Breaking changes → `/v2`. Additive changes ship in `/v1`.

---

## 2. Error Codes

### 2xx-adjacent business codes
| HTTP | Code | Meaning |
|---|---|---|
| 400 | `VALIDATION_ERROR` | Request failed schema validation |
| 400 | `INVALID_STATE_TRANSITION` | State machine rejected the transition |
| 400 | `UNSUPPORTED_COUNTRY` | Country not enabled in `country_config` |
| 400 | `CATEGORY_NOT_ENABLED` | Category not live for this country |
| 400 | `PRICING_NOT_CONFIGURED` | No price rule matched — never invent a price |
| 401 | `UNAUTHENTICATED` | Missing/invalid/expired token |
| 401 | `TOKEN_EXPIRED` | Refresh required |
| 401 | `REFRESH_TOKEN_REUSE` | Reuse detected — entire family revoked |
| 401 | `MFA_REQUIRED` | Step-up needed |
| 403 | `FORBIDDEN` | Authenticated, not authorized |
| 403 | `RESOURCE_NOT_IN_SCOPE` | Cross-user or cross-country access |
| 403 | `EXPERT_NOT_VERIFIED` | Booking requires verified expert |
| 403 | `AI_TOOL_NOT_PERMITTED` | Agent tool call refused — logged to `ai_actions` |
| 404 | `NOT_FOUND` | Or deliberately masked for unauthorized access |
| 409 | `DUPLICATE_REQUEST` | Idempotency key already used with a different payload |
| 409 | `CONCURRENT_MODIFICATION` | Optimistic-lock version mismatch |
| 409 | `LEDGER_IMBALANCE` | A posting failed the balanced-ledger invariant |
| 409 | `SLOT_UNAVAILABLE` | A `SCHEDULED` booking falls outside the expert's availability (or in an explicit block); offer another time |
| 409 | `INSUFFICIENT_BALANCE` | |
| 422 | `SAFETY_BLOCKED` | Request refused by the safety pipeline |
| 422 | `EMERGENCY_DETECTED` | Routed to local emergency services; normal flow halted |
| 422 | `CONTENT_MODERATION_FAILED` | Media/text rejected |
| 422 | `REGULATED_CATEGORY_REQUIRES_CREDENTIALS` | |
| 429 | `RATE_LIMITED` | Includes `Retry-After` |
| 429 | `AI_QUOTA_EXCEEDED` | Per-user AI budget |
| 500 | `INTERNAL_ERROR` | |
| 502 | `UPSTREAM_PROVIDER_ERROR` | Payment or RTC provider |
| 503 | `SERVICE_UNAVAILABLE` | Circuit open |
| 504 | `UPSTREAM_TIMEOUT` | |

### Error-code stability
Error codes are API contract. Clients branch on them. Renaming one is a breaking change.

---

## 3. Rate Limits

| Scope | Limit | Window |
|---|---|---|
| Auth endpoints | 5 | per IP / min |
| AI intake | 20 | per user / min |
| AI intake (anonymous) | 5 | per IP / min |
| Messages | 60 | per user / min |
| Booking create | 10 | per user / min |
| Payment create | 5 | per user / min |
| Expert search | 60 | per user / min |
| Admin bulk export | 5 | per admin / hour |

Headers: `X-RateLimit-Limit`, `X-RateLimit-Remaining`, `X-RateLimit-Reset`. Token bucket, per-user with IP fallback. Exceeding returns `RATE_LIMITED` with `Retry-After`.

---

## 4. Authentication

### POST /v1/auth/register
```json
{
  "country_code": "SG",
  "phone": "+6591234567",
  "email": "user@example.com",
  "preferred_language": "en",
  "preferred_city_id": "uuid",
  "auth_provider": "PASSWORD",
  "password": "..."
}
```
**201** → `{ "user_id": "uuid", "access_token": "...", "expires_in": 900, "refresh_token": "..." }`

`email` and `phone` are both unique **per country**. `400 DUPLICATE_REQUEST` if either is taken in that country. Onboarding stays minimal — country, language, city, interests, notification preference only (FSD §6.5).

### POST /v1/auth/login
`{ "country_code": "SG", "identifier": "user@example.com", "password": "..." }`
**200** → tokens. `401 UNAUTHENTICATED` on bad credentials. Enumeration-safe: same error and comparable timing for unknown user vs wrong password.

### POST /v1/auth/otp/request
`{ "country_code": "IN", "phone": "+919876543210", "purpose": "LOGIN" }`
**202** → `{ "expires_in": 300, "resend_after": 60 }`

### POST /v1/auth/otp/verify
`{ "country_code": "IN", "phone": "+91...", "otp": "123456" }` → tokens

### POST /v1/auth/social
`{ "provider": "GOOGLE" | "APPLE", "id_token": "..." }` → tokens

### POST /v1/auth/refresh
`{ "refresh_token": "..." }` → **new** access + refresh pair. Old refresh invalidated. Presenting an already-rotated token → `401 REFRESH_TOKEN_REUSE`, whole family revoked.

### POST /v1/auth/mfa/enable
`{ "method": "TOTP" | "WEBAUTHN" }` → `qr_code_uri` or challenge

### POST /v1/auth/mfa/verify
`{ "method": "TOTP", "code": "123456" }` → `mfa_enabled: true`

### GET /v1/auth/sessions
Active sessions for token-family revocation. One entry per refresh-token family, with a
`current` flag for the family the presented access token belongs to.

### DELETE /v1/auth/sessions/{session_id}
Revokes one family. Ownership is enforced: revoking a family that is not yours returns
`403 RESOURCE_NOT_IN_SCOPE` rather than a 404.

### Implementation notes (Stage 1)

- **`401 MFA_REQUIRED` carries the step-up token in `error.details`**: `mfa_token`,
  `mfa_method`, `expires_in`. The token is signed with the same key as an access token
  but a different audience (`popelry-mfa`), so it cannot be presented as a session.
- **`POST /v1/auth/mfa/enable`** with `{"method":"TOTP"}` returns `secret` and
  `otpauth_uri` once. Enrolment is confirmed with **`POST /v1/auth/mfa/confirm`**
  `{"code":"123456"}`, which is what sets `mfa_enabled`. WebAuthn enrolment uses
  `POST /v1/auth/mfa/webauthn/register/start` then `/register/finish` (both authenticated).
- **WebAuthn step-up** is `POST /v1/auth/mfa/webauthn/assert/start` then `/assert/finish`,
  taking `mfa_token` in the body in place of a session.
- **Social sign-in** (`POST /v1/auth/social`) verifies the provider `id_token` against the
  provider's JWK set and checks `iss` and `aud`. An `aud` that is not a configured client
  id is rejected — thousands of other applications' Google tokens are otherwise valid.
- **OTP codes are single-use and attempt-limited** (5 attempts, 5 requests per hour per
  number). The code is stored as an HMAC keyed by a server-side pepper, never as a plain
  hash, because six digits are trivially enumerated.
- **`GET /.well-known/jwks.json`** publishes the public signing key so a third party can
  verify tokens without a shared secret. Public parameters only.
- **`POST /internal/dev/token`** is local-only: it requires configuration *and* an
  `X-Dev-Token-Secret` header, and mints a token for the requested roles. It is not part of
  the public contract and is disabled in every deployed environment.

---

## 5. Profile & Preferences

### GET /v1/profile
### PATCH /v1/profile
`{ "display_name", "preferred_language", "preferred_city_id", "timezone", "notification_prefs" }`

### GET /v1/privacy/consents → **implemented as `GET /v1/consents`** ✅
`{ "consents": [ { "purpose", "policy_version", "granted", "granted_at", "withdrawn_at" } ] }`

### POST /v1/privacy/consents → **implemented as `POST /v1/consents`** ✅
`{ "purpose": "CALL_RECORDING", "granted": true, "evidence_accepted": true }`

> Consent is stored purpose-bound and versioned, never as a single boolean. A `consent = true`
> column cannot answer "which version of the policy did this person agree to, and when".

### DELETE /v1/privacy/consents/{purpose} ⬜ Stage 9
Revocation, not deletion of the record. `withdrawn_at` is set; the row survives for accountability (FSD §8.3).

### GET /v1/privacy/data-export ⬜ Stage 9
Asynchronous. `202` → `{ "request_id", "due_at" }`. Notify on completion.

### POST /v1/account/deletion ⬜ Stage 9
Right to erasure. Soft-delete + anonymize PII; financial and audit records retained per legal obligation. `202` → request id.

> **This is a compliance gap, not a feature backlog.** PDPA and DPDP both grant data-subject rights.
> `consents`, `data_requests` and the anonymization job are designed and tabled, but no endpoint
> exercises them. Until Stage 9, a user has no way to export or delete their own data through the
> product. Stage 9 owns it.

---

## 6. Catalog

### GET /v1/catalog/countries
Active countries from `country_config`.

### GET /v1/catalog/countries/{code}
`{ "code", "currency", "timezone", "languages", "tax_rules", "payment_methods", "emergency_numbers", "legal_documents" }`

### GET /v1/catalog/regions?country_code=SG
### GET /v1/catalog/cities?region_id=uuid | ?lat=&lng=&radius_km=
### GET /v1/categories?country_code=IN&locale=te
Localized category tree. Falls back to `en` on missing translation.
### GET /v1/categories/{id}/subcategories
### GET /v1/subcategories/{id}/services
### GET /v1/skills?category_id=uuid
### GET /v1/catalog/languages?country_code=IN
Languages actually active for that country.

### Implementation notes (Stage 2)

The catalogue is served under `/v1/catalog`, and the tree is returned in one
response rather than three (`categories` → `subcategories` → `services`), because
a browse page needs all three and three round trips is three chances to fail.

| Method | Path | Auth | Notes |
|---|---|---|---|
| GET | `/v1/catalog/countries` | public | Active rows from `country_config` |
| GET | `/v1/catalog/countries/{code}` | public | Includes `emergency_numbers`, which is the only place they are read from |
| GET | `/v1/catalog/categories?locale=` | public | Full tree; `locale` falls back `locale → en → humanised key` |
| GET | `/v1/catalog/skills?category_id=` | public | Skill keys are what the matching engine ranks on |
| GET | `/v1/catalog/cities?country_code=` | public | |
| GET | `/v1/admin/catalog/tree` | `catalog:write` | The untranslated tree, for the editor |
| POST/PATCH | `/v1/admin/catalog/{categories,subcategories,services,skills}` | `catalog:write` | Create and update. **This is the no-code-change path:** a new category is a row |
| PUT | `/v1/admin/catalog/translations` | `catalog:write` | Upsert a `(entity, key, locale)` translation |
| GET | `/v1/admin/catalog/translations/{key}` | `catalog:write` | |

**Deviations from the design above:** the design lists `/v1/categories`,
`/v1/subcategories/{id}/services` and `/v1/skills`; the implemented surface
nests all of them under `/v1/catalog`. A category is addressed by its **key**
(`/v1/catalog/categories?locale=` returns keys, and the admin endpoints are
key-addressable), because a key is what a URL and a matching rule carry, and an
id is not human-readable in either.

---

## 7. AI Intake

### POST /v1/ai/intake
```json
{
  "session_id": "uuid | null",
  "text": "My car is making a strange noise.",
  "locale": "en",
  "location": { "city_id": "uuid", "lat": 1.3521, "lng": 103.8198 },
  "attachments": [ { "attachment_id": "uuid", "type": "VIDEO" } ]
}
```
**200**
```json
{
  "session_id": "uuid",
  "intent": "auto_troubleshooting",
  "category": { "id": "uuid", "key": "AUTO" },
  "subcategory": { "id": "uuid", "key": "DIAGNOSTICS" },
  "location": { "city": "Singapore", "country_code": "SG" },
  "language": "en",
  "urgency": "NORMAL",
  "skills_required": [ "engine_diagnostics", "noise_analysis" ],
  "recommended_action": "VIDEO_CONSULTATION",
  "clarifying_questions": [
    { "q": "What type of car is it?", "type": "SINGLE_CHOICE", "options": ["Sedan","SUV","Hatchback"] },
    { "q": "When does the noise occur?", "type": "MULTI_CHOICE", "options": ["At idle","While accelerating","When braking"] }
  ],
  "safety": { "flags": [], "escalation": null },
  "disclosure": "AI assistant"
}
```

- `422 SAFETY_BLOCKED` — request refused
- `422 EMERGENCY_DETECTED` — body carries `emergency_guidance` with country-specific numbers and the normal flow halts
- `429 AI_QUOTA_EXCEEDED` — free-tier limit
- Multimodal: `VIDEO` / `IMAGE` / `AUDIO` / `DOCUMENT` attachments; moderation runs first and can yield `422 CONTENT_MODERATION_FAILED`

### Implementation notes (Stage 3)

**The public endpoint is `POST /v1/intake`, not `/v1/ai/intake`.** It is
anonymous by design — the free tier exists so someone can find out whether this
product can help before creating an account — and it lives on the Java backend,
because the model only decides what a request is *about*. The backend is what has
a catalogue to resolve the classification against, a candidate pool to rank, and
a session row to write; calling the AI service directly returns a classification
and nothing to act on.

Request:

```json
{ "text": "నా ఇంట్లో విద్యుత్ వైరింగ్ సరిచేయాలి", "locale": "te", "country_code": "IN", "city": null }
```

`text` is required, max 10 000 characters. `locale` and `country_code` are
optional; `country_code` defaults to `IN`. Emergency numbers are **not** sent by
the client — they are read from `country_config` server-side, because a wrong
emergency number is the worst constant this system could hold and it must not be
shippable from a front-end diff.

**200** (`data` inside the standard envelope):

```json
{
  "session_id": "uuid",
  "intent": "home_service_request",
  "category_key": "HOME_SERVICES",
  "subcategory_key": "ELECTRICAL",
  "location": "Bengaluru",
  "language": "te",
  "urgency": "NORMAL",
  "skills_required": ["electrical"],
  "recommended_action": "LOCAL_SERVICE",
  "clarifying_questions": [{ "q": "Which city do you need the visit in?", "type": "FREE_TEXT", "options": [] }],
  "ai_summary": "Customer is asking about: ...",
  "confidence": 0.8,
  "safety_flags": [],
  "disclosure": "ai_assistant",
  "observability": { "model": "mock-1", "prompt_version": "intake.v1", "latency_ms": 0, "tokens_in": 11, "tokens_out": 112, "cost_minor": 0, "revalidation_notes": [] },
  "matching": {
    "considered": 3,
    "no_supply": false,
    "degraded": false,
    "weights": { "skill_fit": 0.35, "trust": 0.25, "availability": 0.15, "language": 0.15, "price": 0.1 },
    "experts": [{
      "expert_id": "uuid", "name": "Suresh Kumar", "headline": "Licensed electrician — wiring safety",
      "score": 85.83,
      "components": [{ "name": "skill_fit", "value": 1.0, "weight": 0.35, "contribution": 0.35 }],
      "reasons": ["covers all 1 skills needed", "rated 4.7 by 512 customers", "available right now"],
      "warnings": [],
      "available_now": true, "price_per_minute_minor": 900, "currency": "INR", "city": "Bengaluru",
      "rating_avg": 4.7, "rating_count": 512,
      "matched_skills": ["electrical"], "missing_skills": []
    }]
  }
}
```

**Deviations from the design above, and why:**

- **`category_key` / `subcategory_key` rather than nested objects.** A key is
  what the revalidator checks against the catalogue and what the clients switch
  on; the id is available from `/v1/catalog/categories` when a client needs it.
- **`safety_flags` replaces the `safety` object on the success path.** Safety
  has already been decided by the time this returns; the emergency case is not a
  200 at all. It is a **`422 EMERGENCY_DETECTED`** whose
  `error.details.escalation` carries the market's contacts and
  `flow_halted: true`. A 200 with a flag would let a client render an empty
expert list next to an ambulance number.
- **`matching` carries the ranked list.** The design's separate
  `POST /v1/ai/match` exists as the internal `POST /internal/v1/match` on the AI
  platform, which is not publicly routed: ranking needs the candidate pool that
  only the backend can assemble, and a public ranking endpoint would be a public
  "who is on the platform" endpoint.
- **`degraded: true`** means the ranking engine was unreachable and the order is
  a stated fallback (available first, then trust, then rating), not a
  personalised one. An unranked list is a small problem; an empty list because a
  sidecar was restarting is a lost booking.
- **`no_supply: true`** distinguishes "nobody matched" from "we have no supply
  in this market", which are different sentences in the UI.
- **Attachments are not implemented.** The contract reserves them; the endpoint
  accepts text only, and both clients render the photo/voice modes as disabled.

### POST /v1/ai/intake/{session_id}/clarify
`{ "answers": { "0": "SUV", "1": "When braking" } }` → refined structured output.

### POST /v1/ai/match
```json
{
  "category_id": "uuid",
  "skills_required": ["engine_diagnostics"],
  "language": "en",
  "location": { "city_id": "uuid" },
  "pricing_model": "PER_MINUTE",
  "max_price_minor": 2000,
  "consultation_type": "VIDEO"
}
```
**200** → ranked experts, each with **explanation**:
```json
{
  "data": [{
    "expert_id": "uuid",
    "display_name": "Ravi Kumar",
    "rating": 4.89,
    "price_per_minute_minor": 1500,
    "currency": "INR",
    "is_available_now": true,
    "trust_score": {
      "identity_verified": true,
      "qualification_verified": true,
      "experience_verified": true,
      "response_rate": 94.0,
      "completed_sessions": 1820,
      "repeat_customer_rate": 71.0,
      "cancellation_rate": 1.8
    },
    "match_reasons": [
      { "factor": "SKILL_MATCH",     "weight": 0.30, "detail": "Holds engine_diagnostics, noise_analysis" },
      { "factor": "LANGUAGE_MATCH",  "weight": 0.15, "detail": "Speaks English, Telugu" },
      { "factor": "AVAILABILITY",    "weight": 0.20, "detail": "Available now" },
      { "factor": "LOCATION",        "weight": 0.10, "detail": "Hyderabad, 2 km away" },
      { "factor": "RESPONSE_TIME",   "weight": 0.10, "detail": "Median 90s" },
      { "factor": "PRICE",           "weight": 0.05, "detail": "Within your budget" },
      { "factor": "TRUST_SCORE",     "weight": 0.10, "detail": "Verified identity and qualifications" }
    ]
  }]
}
```

The model is **transparent and configurable** (FSD §6.11) — never a bare score. Weights come from config, not code, so they can be tuned without deploy.

`403 EXPERT_NOT_VERIFIED` never surfaces unverified experts in results.

### POST /v1/ai/summarize
Post-consultation summary: what was discussed, recommended actions, expert, documents, next steps. Drives the retention loop (FSD §9.4).

### POST /v1/ai/translate
`{ "text", "source_locale", "target_locale" }` → `{ "translation", "original" }`
Both always returned. Legal and safety text is never translated without the original shown.

---

## 8. Experts

### GET /v1/experts
Filters: `category_id`, `skill_ids` (repeatable), `language`, `city_id`, `country_code`, `available_now`, `price_max_minor`, `min_rating`, `sort` (`match|rating|price_asc|price_desc|response_time`), cursor pagination.

### GET /v1/experts/{id}
Profile, trust components, service catalogue, current availability, reviews summary.
### GET /v1/experts/{id}/availability?from=&to=
### GET /v1/experts/{id}/reviews
### POST /v1/experts/me
Expert self-registration. Creates the profile; verification is a separate workflow.
### PATCH /v1/experts/me
Profile, skills, languages, pricing, availability.
### POST /v1/experts/me/documents
Multipart upload → S3 with server-side encryption. Returns `document_id`, `scan_status`.
### GET /v1/experts/me/verifications

### Implementation notes (Stage 2)

All public expert reads are anonymous **GETs** on paths the security config
allowlists explicitly (`/v1/experts`, `/v1/experts/{uuid}`,
`/v1/experts/{uuid}/availability`) rather than by a prefix rule, so adding an
owner or admin route under the same prefix cannot accidentally become public.

| Method | Path | Auth | Notes |
|---|---|---|---|
| GET | `/v1/experts` | public | Filters: `country_code`, `category_id`, `category` (key), `skill_id`, `language`, `available_now`, `price_max_minor`, `min_rating`, `limit` (≤50), `offset`, `locale` |
| GET | `/v1/experts/{expertId}` | public | Full profile with skills, languages, pricing, trust components |
| GET | `/v1/experts/{expertId}/availability` | public | Recurring slots plus the self-expiring presence window |
| POST | `/v1/experts/apply` | authenticated | Creates the caller's expert row; verification is a separate workflow |
| GET/PATCH | `/v1/experts/me` | authenticated | The owner's own profile |
| PUT | `/v1/experts/me/headline` `/me/skills` `/me/languages` | authenticated | Replaces the whole collection — a partial update of a skill set has no meaning |
| POST | `/v1/experts/me/publish` `/me/unpublish` | authenticated | Publish **refuses an incomplete profile** rather than publishing one |
| GET/POST/DELETE | `/v1/experts/me/slots` | authenticated | Recurring weekly slots; duplicate `(expert, day, start, end)` is a constraint violation |
| POST/DELETE | `/v1/experts/me/available-now` | authenticated | Presence, clamped to 15–240 minutes, self-expiring |
| GET/POST | `/v1/experts/me/documents` | authenticated | `scan_status` exists; no scanner is wired |
| GET | `/v1/experts/me/verifications` | authenticated | The caller's claims and their decisions |
| GET | `/v1/admin/experts/pending-verification` | `expert:verify` | The queue; `include_claimed` to see claimed items |
| POST | `/v1/admin/experts/verifications/{id}/claim` | `expert:verify` | Claim prevents two admins deciding the same claim |
| POST | `/v1/admin/experts/{expertId}/verifications/{id}/decision` | `expert:verify` | Approve/reject; `VERIFIED` is **derived** from approved claims |

**Deviations from the design above:** `GET /v1/experts` returns `limit`/`offset`
paging rather than a cursor, and does not yet implement `sort` — the default order
(available first, then trust, then rating) is the one that matters and adding a
sort parameter before there is a UI for it would be a parameter nobody calls.
`city_id` is returned rather than a resolved city name on this path.

**`trust_score` shape.** The search card returns the score as a number and the
detail view returns the full breakdown: six weighted components
(`verification` 0.25, `rating` 0.25, `response_rate` 0.15, `completed` 0.15,
`repeat` 0.10, `reliability` 0.10) plus `SCORE_VERSION`. The components are stored
with the score, not recomputed on read, because a score that cannot be explained
is a support ticket and "the algorithm says it" is not an answer.

**`response_rate` and `repeat_customer_rate` are percentages (0–100)** on this
endpoint, unlike the matching engine's `trust` component, which is a 0–1
fraction. Clients must divide before rendering; both clients do.

### GET /v1/experts/me/earnings
```json
{
  "currency": "INR",
  "available_minor": 140000,
  "pending_minor": 20000,
  "period_start": "2026-01-01T00:00:00Z",
  "period_end": "2026-01-31T23:59:59Z",
  "breakdown": [
    { "booking_id": "uuid", "gross_minor": 2000, "fee_minor": 600, "net_minor": 1400, "status": "SETTLED" }
  ]
}
```
Every figure is read from the ledger. Never recomputed from the transaction list.

---

## 9. Bookings

### POST /v1/bookings
```json
{
  "expert_id": "uuid",
  "consultation_type": "VIDEO",
  "scheduled_start": "2026-01-20T14:00:00Z",
  "pricing_model": "PER_MINUTE",
  "category_id": "uuid",
  "problem_description": "Strange noise when braking",
  "ai_session_id": "uuid"
}
```
Header `Idempotency-Key` **required**. Retry returns the original booking — never a duplicate.
**201** → booking + price breakdown + payment intent.

Failure modes: `403 EXPERT_NOT_VERIFIED`, `409 DUPLICATE_REQUEST`, `400 INVALID_STATE_TRANSITION` on slot conflict, `400 PRICING_NOT_CONFIGURED`.

### GET /v1/bookings
Filter by `state`, `role` (customer/expert), `from`, `to`.
### GET /v1/bookings/{id}
Includes the price snapshot used at creation, for dispute resolution.
### POST /v1/bookings/{id}/accept
Expert accepts. `PENDING_PAYMENT → PAID` is system-driven; acceptance moves `PAID → CONFIRMED`.
### POST /v1/bookings/{id}/cancel
`{ "reason": "...", "by": "CUSTOMER" }` — server decides refund eligibility per cancellation policy. Client never asserts the refund amount.
### POST /v1/bookings/{id}/start
`PAID|CONFIRMED → IN_PROGRESS`. Creates the consultation with `started_at_server` — the billing authority.
### POST /v1/bookings/{id}/complete
`IN_PROGRESS → COMPLETED`. Server computes `metered_seconds` from server timestamps. Client-submitted duration is ignored.
### POST /v1/bookings/{id}/no-show
Marks `NO_SHOW` with justification. Triggers dispute flow.

---

## 10. Payments & Refunds

### POST /v1/payments
```json
{
  "booking_id": "uuid",
  "amount_minor": 2000,
  "currency": "INR",
  "payment_method": { "type": "TOKEN", "token": "provider_token" },
  "provider": "RAZORPAY"
}
```
Header `Idempotency-Key` **required**.

**201** → `{ "payment_id", "status", "client_secret", "next_action", "expires_at" }`

**We never accept or store raw card data.** The client tokenizes with the provider; we hold only the token and provider references. This keeps PCI scope minimal (FSD §8.2).

`409 DUPLICATE_REQUEST` on a reused key with a differing payload — the classic double-charge vector.

### GET /v1/payments/{id}
### GET /v1/payments/{id}/receipt ⬜
### POST /v1/refunds → **implemented as `POST /v1/payments/{id}/refunds`**
```json
{ "payment_id": "uuid", "amount_minor": 2000, "reason": "EXPERT_NO_SHOW" }
```
**201** → `REQUESTED`. Requires SUPPORT/COMPLIANCE/ADMIN role.

> **Implemented deviation.** The refund is addressed under its payment, and the body additionally
> carries `expert_reversal_minor`. A refund's split between the expert and the platform is
> **staff policy, never customer input** — the customer supplies the amount and the reason, nothing
> else. The implemented response returns the updated payment, whose status is `PARTIALLY_REFUNDED`
> or `REFUNDED`.

### GET /v1/refunds?status=&payment_id= → **implemented as `GET /v1/payments/{id}/refunds`**
### GET /v1/ledger/entries → **implemented as `GET /v1/payments/ledger/balances?currency=`**
Admin only. Every financial figure in the platform is traceable to ledger entries.

> **Implemented deviation.** Raw ledger rows are not exposed over the API. The endpoint returns
> **derived balances per account** — `customer_payable`, `expert_payable`, `platform_revenue` — read
> from `ledger_entries`, never from the `payments` table. That is the same rule that makes non-negotiable
> rule 2 true: a balance that can be recomputed from the UI transaction list is not a ledger balance.
> Raw-entry export is a Stage 8–9 admin/reporting concern.

### GET /v1/pricing/estimate — ✅ IMPLEMENTED (E1)

Public. Resolves the rate a booking will charge, **before any booking exists**, from the same
`ExpertPriceResolver` the booking path uses — so the quote and the charge cannot drift.

| Param | Notes |
|---|---|
| `expert_id` | required; must be a published, active, verified expert, else `404` |
| `minutes` | optional, default 30, bounded 1–480 |
| `pricing_model` | optional `PER_MINUTE` / `FIXED`; resolved from the expert when omitted |
| `consultation_type` | optional; selects the default model for an expert offering `BOTH` |

Returns `expert_id`, `pricing_model`, `unit_price_minor`, `quantity`, `gross_minor`, `tax_minor`,
`total_minor`, `currency`, `source`, `resolved_from`. **Display-only**: the booking re-prices
server-side, no request body carries an amount, and a missing rule is `PRICING_NOT_CONFIGURED`,
never zero.

---

## 11. Realtime — 🟡 SCAFFOLDED (not deployed)

> The chat half of this section is now **implemented as a standalone gateway** in
> `services/realtime/` (TypeScript, `ws` on port 8082, path `/v1/ws`): `message.send` →
> `message.new` with per-conversation `seq`, `client_id` de-duplication, `resume { last_seq }`
> → `resumed` replay oldest-first, typing and presence — covered by 8 unit tests
> (`npm test` in `services/realtime`). **It is not yet connected to production**: message
> persistence goes through an in-memory store (the `ConversationStore` interface awaits the
> HTTP reader over `messages`/`consultations`), and the handshake token is structurally
> checked only — real JWT verification is the Stage 7 seam. Call signaling below is still
> design only.
> Meanwhile, chat is also available over **HTTP**: `GET`/`POST /v1/bookings/{bookingId}/messages`,
> which supports fetch and history replay but not live delivery. Stage 6 closes the gap. See §0.

### WebSocket `wss://.../v1/ws?token=<short-lived>`
### Chat
| Direction | Event | Payload |
|---|---|---|
| C→S | `message.send` | `{ conversation_id, type, body, attachment_ids, reply_to_id }` |
| S→C | `message.new` | `{ id, conversation_id, sender_id, body, created_at }` |
| S→C | `message.delivered` / `message.read` | `{ id, ... }` |
| S→C | `typing.start` / `typing.stop` | `{ conversation_id }` |
| S→C | `presence.update` | `{ user_id, status }` |

### Call signaling
| Direction | Event | Payload |
|---|---|---|
| C→S | `call.request` | `{ booking_id, channel }` |
| S→C | `call.token` | `{ token, expires_at, room, provider }` |
| C→S | `call.accept` / `call.reject` | `{ call_id }` |
| S→C | `call.ended` | `{ call_id, reason, metered_seconds }` |

### Booking events
`booking.updated` with the new state. Clients never compute state — they render what the server pushes.

### Realtime guarantees
- Reconnect with backoff; client replays from the last received sequence
- Delivery at-least-once; clients de-duplicate by message id
- Ordered per conversation
- Media via WebRTC (SFU); signaling carries tokens, never media
- Call tokens short-lived, single-session, bound to `call_id`
- Phone numbers never exposed by default; relay only

---

## 12. Reviews & Complaints

### POST /v1/reviews → **implemented as `POST /v1/bookings/{bookingId}/review`**
`{ "expertise_rating": 5, "communication_rating": 5, "punctuality_rating": 4, "value_rating": 5, "overall_rating": 5, "comment": "..." }`
Only on `COMPLETED` bookings. Server rejects self-review and duplicates.

> **Implemented deviation.** `booking_id` is in the path, not the body. Self-review is blocked in
> **two** places: the service rejects it, and a `reviews_no_self` database trigger raises on insert,
> so a service bug cannot open the hole. Five dimensions are stored, not one.

### GET /v1/experts/{id}/reviews ⬜
### POST /v1/complaints ✅
```json
{
  "booking_id": "uuid",
  "category": "HARASSMENT",
  "severity": "HIGH",
  "description": "...",
  "evidence_attachment_ids": ["uuid"]
}
```
`HIGH`/`CRITICAL` pages on-call immediately. `CRITICAL` auto-suspends the reported expert pending review.

### GET /v1/complaints?status=&severity=  (support roles) ✅
### POST /v1/complaints/{id}/resolve ⬜

> **Partial.** Creation and listing are implemented, with severity and auto-escalation. There is no
> resolve endpoint, no customer-initiated refund request path, and no dashboards. Stage 8 owns those.

---

## 13. Admin

All admin endpoints require MFA. Separate SSO. No shared accounts. Every call writes an audit entry.

✅ = implemented · ⬜ = planned (Stage 8–9)

| Endpoint | Purpose | |
|---|---|---|
| `GET /v1/admin/experts/pending-verification` | Verification queue | ✅ |
| `POST /v1/admin/experts/verifications/{id}/claim` | Claim prevents two admins deciding the same claim | ✅ |
| `POST /v1/admin/experts/{expertId}/verifications/{id}/decision` | `{ decision, notes }` → `expert_verifications` + audit | ✅ |
| `POST /v1/admin/experts/{id}/verify` | As designed | ⬜ superseded by the decision endpoint |
| `POST /v1/admin/experts/{id}/suspend` | | ⬜ |
| `GET /v1/admin/users/{userId}` | Support lookup | ✅ |
| `GET /v1/admin/bookings?state=&country_code=` | | ⬜ |
| `GET /v1/admin/payments?status=&from=&to=` | | ⬜ |
| `POST /v1/admin/refunds/{id}/approve` | Posts reversing ledger entries | ⬜ |
| `GET /v1/admin/catalog/tree`, `/catalog/skills`, `/catalog/categories` (+`POST`/`PATCH /{id}`), `/catalog/subcategories`, `/catalog/services`, `/catalog/translations` | Catalog CRUD — how new categories appear with no code change | ✅ |
| `GET /v1/admin/countries/{code}/config` / `PATCH` | Currency, tax, payment provider, enabled categories | ⬜ |
| `GET /v1/admin/pricing-rules` / `PATCH /{id}` | Price configuration, never hard-coded. Rows exist in `pricing_rules`; there is no admin API yet | ⬜ |
| `GET /v1/admin/complaints?severity=` | Support query — `GET /v1/complaints` covers the role-gated list today | ⬜ |
| `GET /v1/admin/ai/sessions?flagged=true` | Safety escalations for review | ⬜ |
| `GET /v1/admin/ai/actions?agent=&denied=true` | Agent tool-permission audit | ⬜ |
| `GET /v1/admin/audit-logs?actor=&resource=&from=&to=` | Append-only trail | ⬜ |
| `GET /v1/admin/analytics/technical` | Latency, errors, AI cost, queue depth | ⬜ |
| `GET /v1/admin/analytics/business` | DAU/MAU, bookings, GMV, revenue, CAC, LTV, repeat rate | ⬜ |

> **The admin surface is the largest gap in the API.** Catalog administration is complete; expert
> verification is complete; the operational and financial views are not. `pricing_rules` rows can
> only be changed by direct SQL today, which contradicts non-negotiable rule 9 in practice — the
> data is configuration, but no authorized user can edit it without a database client. This is a
> Stage 8–9 priority, and it is a governance gap before it is a convenience gap.

**Prohibited across the whole API:** any endpoint that deletes a financial or audit record. Corrections happen through reversing entries and documented state transitions, with an audit row.

---

## 14. Webhooks (provider → server) — ✅ IMPLEMENTED (payments)

> **Inbound payment webhooks are live.** `POST /v1/webhooks/payments/razorpay` and
> `POST /v1/webhooks/payments/stripe` are public by transport and verified one layer down by HMAC
> signature — the verifier is the security boundary and nothing that fails it is persisted. The dev
> seams (`DevPaymentController`, `DevBookingController`) have been **deleted**, not disabled. See
> [`STAGE_5_STATUS.md`](STAGE_5_STATUS.md). The remaining gap is outbound provider-SDK integration
> (initiating intents, submitting refunds); the inbound transport and DLQ are complete.

**Verification.** Razorpay signs the raw body with `HMAC-SHA256` under the webhook secret and sends
the hex digest in `X-Razorpay-Signature`. Stripe signs `"{timestamp}.{body}"` and sends
`t=<unix>,v1=<hex>` in `Stripe-Signature`; a five-minute timestamp tolerance caps the replay window.
Both comparisons are constant-time. An empty secret means the scheme is unconfigured and refuses
every delivery.

| Endpoint | Purpose | |
|---|---|---|
| `POST /v1/webhooks/payments/razorpay` | Razorpay capture/refund events | ✅ |
| `POST /v1/webhooks/payments/stripe` | Stripe capture/refund events | ✅ |
| `GET /v1/admin/webhooks/payments/dead-letter` | Queued `FAILED`/`DEAD_LETTERED` events, staff-only | ✅ |
| `POST /v1/admin/webhooks/payments/{eventId}/replay` | Re-run a stored event verbatim | ✅ |

| Event | Payload |
|---|---|
| `payment.captured` | provider, payment_id, amount, currency |
| `payment.failed` | provider, reason |
| `refund.processed` | provider, refund_id |
| `payout.settled` | provider, expert_id, amount |
| `booking.expired` | booking_id |
| `expert.verification_expired` | expert_id, type |

Idempotent: duplicate deliveries are safe. Every delivery is journalled in `provider_events` before
it is applied, deduped on the provider's own event id; an event that is authentic but not applicable
is answered 200 and marked `FAILED`, and one that cannot be resolved is stored `DEAD_LETTERED` and
held for operator replay rather than dropped.

---

## 15. Open API Questions

1. **Versioning discipline** — `/v1` freezes at pilot launch. Additive-only until then. Confirm the deprecation policy for external consumers.
2. **Rate limits** — the numbers above are placeholders. They need real traffic data after the pilot.
3. **GraphQL** — not adopted. Mobile and web both need predictable, cacheable, band-limited endpoints. REST is the better fit for a bandwidth-metered product.
4. **Partner API** — business accounts will eventually need scoped access for their employees. Defer until V7; decide the tenancy model before designing it.
5. **Error catalogue localisation** — ✅ Resolved. `ApiErrorResponse` emits `message_key`
   (`@JsonProperty("message_key")`) alongside the human English `message`; web proxies it and clients
   resolve it from their own catalogue. Still open: the per-locale *catalogues themselves* need
   translating, and an unmapped key must fall back to `message` rather than render the key.

---

*Traceable to FSD §6.11, §7.11. Field-level contracts subject to Stage 0 review and OpenAPI generation.*
