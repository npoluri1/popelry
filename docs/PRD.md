# Product Requirements Document (PRD)

> The missing Stage 0 document (`STAGE_0_STATUS.md` Exit B: *5 of 8*). This converts the
> FSD concept into testable requirements with acceptance criteria, so later stages can be
> estimated and verified rather than argued about.
>
> Source: `Global_AI_Expert_Platform_FSD.docx` (Parts 1–10) via `MASTER_PLAN.md`.
> Companion docs: `UI_UX_SPEC.md`, `API_SPEC.md`, `DATA_MODEL.md`, `DELIVERY_PLAN.md`.
> Figures and rates remain illustrative pending unit-economics testing and legal review.

---

## 1. Product summary

**One sentence.** Ask anything → AI understands the problem → finds the right human or
local service → connects instantly → completes the transaction.

**The moat.** The AI → expert → service → transaction chain. An expert-call app alone
is not defensible (`MASTER_PLAN.md` §5.6).

**MVP scope rule (FSD 10.4).** India + Singapore · 3 verticals · 3 platforms. Not 196
countries.

---

## 2. Personas and roles

| Role | Goal | Key constraints |
|---|---|---|
| **Customer** | Get help fast, in my language, from someone qualified | No account required to try the AI front door |
| **Expert** | Earn by selling expertise with predictable terms | MFA mandatory; cannot self-verify; profile must be complete to publish |
| **Provider / Business** | Offer local services, receive dispatch | Wave 2+; verification required |
| **Support** | Resolve disputes, issue refunds within policy | MFA; every action audited |
| **Compliance** | Enforce consent, retention, regulated professions | MFA; read-all, write-restricted |
| **Country Admin** | Operate a market | Scoped to one `country_code`; cross-country access is 403 |
| **Admin / Super Admin** | Run the platform | MFA mandatory; break-glass audited |

Roles: `CUSTOMER · EXPERT · PROVIDER · BUSINESS · SUPPORT · COMPLIANCE · ADMIN ·
SUPER_ADMIN` + `COUNTRY_ADMIN`.

---

## 3. End-to-end journeys

1. **Discover → Ask → Match.** Visitor describes a problem (any language) → AI
   classifies and explains → ranked, explained expert list → register to proceed.
2. **Consult → Pay → Complete.** Chat/audio/video → server-timed consultation →
   completion → summary + follow-up → review.
3. **Consult → Execute (Wave 2).** AI diagnosis → video consult → "technician required"
   → dispatch local provider → repair → warranty → review.
4. **Emergency.** Detected → local numbers → **flow halted**. Never a paid booking.
5. **Expert onboarding.** Register → apply → documents → verification decision →
   complete profile → publish → availability.

---

## 4. Functional requirements

Each requirement is numbered, has acceptance criteria, and maps to a stage and an exit
gate. `☑` = delivered and verified in Stages 0–3.

### 4.1 Identity & access (Stage 1) ☑

| ID | Requirement | Acceptance criteria |
|---|---|---|
| FR-1.1 | Register with country, language, email/phone | Registration issues a usable session; locale validated against `country_config` |
| FR-1.2 | OTP verification (IN +91, SG +65) | Code is hashed with a server pepper; attempt- and rate-limited |
| FR-1.3 | Social sign-in (Google, Apple) | id_token verified against provider JWKS with audience check; refuses unverifiable tokens |
| FR-1.4 | JWT + rotating refresh with reuse detection | A replayed refresh returns `REFRESH_TOKEN_REUSE` **and** kills the rotated token (family revocation) |
| FR-1.5 | MFA (TOTP + WebAuthn) for expert/admin | TOTP RFC 6238, single-use within window; WebAuthn via Yubico server library |
| FR-1.6 | RBAC with `COUNTRY_ADMIN` scoping | A customer gets 403 on admin endpoints; an out-of-country reviewer gets `RESOURCE_NOT_IN_SCOPE` |
| FR-1.7 | Cross-user access denied | Every cross-user read/write returns 403, asserted over HTTP |

### 4.2 Catalog & supply (Stage 2) ☑

| ID | Requirement | Acceptance criteria |
|---|---|---|
| FR-2.1 | Category/subcategory/service/skill, admin CRUD | A category is added with **no code change** and renders from the API |
| FR-2.2 | Translation key store, `te → en → humanised` fallback | No stored display string; an untranslated key renders humanised, never blank |
| FR-2.3 | `country_config` drives locale, currency, payment provider | A client does not hard-code Razorpay/Stripe or a currency |
| FR-2.4 | Expert profile, documents, verification workflow | An expert cannot self-verify; `VERIFIED` derives from approved claims |
| FR-2.5 | Availability model + `AVAILABLE_NOW` | Presence self-expires (15–240 min); a crashed client is not "available" |
| FR-2.6 | Trust score, stated components | Six weighted components summing to 1.0; confidence bounded by sample size |

### 4.3 AI intake & matching (Stage 3) ☑ (text)

| ID | Requirement | Acceptance criteria |
|---|---|---|
| FR-3.1 | AI gateway + provider abstraction | Provider swap is config; circuit breaker on failure |
| FR-3.2 | Text intake, explainable ranking | Telugu and English free text → ranked list with per-expert score, components and reasons |
| FR-3.3 | Safety pipeline | PII detect, emergency, injection, output validation, server re-validation all run per request |
| FR-3.4 | Emergency halt | `422 EMERGENCY_DETECTED` with local numbers and `flow_halted: true`; no classification, no ranking |
| FR-3.5 | Regulated-domain handoff | Legal/medical/financial → forced `HUMAN_EXPERT` + disclaimer |
| FR-3.6 | AI disclosure | Response carries `disclosure: ai_assistant`; UI labels it, never hard-codes it |
| FR-3.7 | Voice / photo / video / document intake | **Not wired** — clients show modes disabled (V3) |
| FR-3.8 | Multi-language response | Classifier detects script; urgency detection is English-only in `mock` (gap) |

### 4.4 Booking (Stage 4)

| ID | Requirement | Acceptance criteria |
|---|---|---|
| FR-4.1 | Create booking, idempotent | `Idempotency-Key` required; a retry returns the original booking, never a duplicate |
| FR-4.2 | Server-enforced state machine | Illegal transitions rejected with `400 INVALID_STATE_TRANSITION`; client never asserts a state |
| FR-4.3 | Price snapshot at creation | `price_snapshot` stored immutably for dispute resolution |
| FR-4.4 | Slot conflict handling | A taken slot is refused (`409`), never double-sold |
| FR-4.5 | Consultation lifecycle | `started_at_server` set once at start; `metered_seconds` from server timestamps only |
| FR-4.6 | Cancel / no-show / accept | Cancellation policy decides refund eligibility server-side; client never asserts an amount |
| FR-4.7 | Every transition audited | Actor, before, after, reason, IP/device written to `audit_logs` |

**Exit gate:** `CREATED → PENDING_PAYMENT → PAID → CONFIRMED → IN_PROGRESS → COMPLETED`
completes, and illegal transitions are rejected server-side.

### 4.5 Payments & ledger (Stage 5)

| ID | Requirement | Acceptance criteria |
|---|---|---|
| FR-5.1 | Razorpay (IN) + Stripe (SG), tokenized | No raw card data ever reaches the service; PCI scope minimal |
| FR-5.2 | Idempotent charge | A retried `POST /v1/payments` never double-charges; mismatched payload → `409` |
| FR-5.3 | Config-driven pricing | Country → currency → category → expert → model → tax → fee → promo, never coded |
| FR-5.4 | Double-entry ledger | Debits equal credits; balances derive from the ledger, never from UI sums |
| FR-5.5 | Refunds as reversing entries | Append-only; corrections are reversals |
| FR-5.6 | Webhook verification + DLQ | Unverified webhooks rejected; failures dead-lettered |

**Exit gate:** idempotent charge, balanced ledger, refund posts reversing entries, and
**independent review of the ledger before proceeding.**

### 4.6 Chat (Stage 6)

| ID | Requirement | Acceptance criteria |
|---|---|---|
| FR-6.1 | WebSocket conversation with presence | Real-time delivery holds through a network drop |
| FR-6.2 | Reconnect with replay from last sequence | Kill and reconnect without message loss; at-least-once + client de-dup |
| FR-6.3 | Attachments via presigned URL + moderation | Private bucket; moderated before display |
| FR-6.4 | Off-platform contact detection | Warn without over-blocking legitimate content |

### 4.7 Audio / video + notifications (Stage 7)

| ID | Requirement | Acceptance criteria |
|---|---|---|
| FR-7.1 | WebRTC via managed provider, short-lived tokens | Tokens expire; no self-built SFU |
| FR-7.2 | Server-side metering | Billed duration matches server timestamps to the second under client tampering |
| FR-7.3 | FCM + APNs templates | Delivery, booking status and safety notifications |

### 4.8 Trust & support (Stage 8)

| ID | Requirement | Acceptance criteria |
|---|---|---|
| FR-8.1 | Reviews (5 dimensions), anti-gaming | Self-review, duplicate and post-refund review all blocked |
| FR-8.2 | Complaints with severity + auto-escalation | `CRITICAL` auto-suspends and pages on-call |
| FR-8.3 | Customer-initiated refund flow | End-to-end, policy-bound, audited |
| FR-8.4 | Technical + business dashboards | Metrics per `MASTER_PLAN.md` §11 |

### 4.9 Security, privacy, compliance (Stage 9)

| ID | Requirement | Acceptance criteria |
|---|---|---|
| FR-9.1 | CI security gates blocking | SAST, DAST, dependency, container, secrets scanning |
| FR-9.2 | Consent store operational | Purpose-bound, versioned, revocable; no bare boolean |
| FR-9.3 | Retention jobs running | Per `COMPLIANCE_MATRIX.md` §4; verified |
| FR-9.4 | Audit logging append-only | Verified immutable; `audit_logs` triggers enforce it |
| FR-9.5 | Independent penetration test | Scheduled; **zero high findings** |

### 4.10 Web / SEO / growth (Stage 10)

| ID | Requirement | Acceptance criteria |
|---|---|---|
| FR-10.1 | Public site + country/language landing pages | Localized pages indexed with genuinely useful content |
| FR-10.2 | Expert + business signup funnels | Complete without support intervention |
| FR-10.3 | Referral programme | Attribution and abuse controls |

### 4.11 AI guardrails & model governance (Stage 12 — see `DELIVERY_PLAN.md`)

| ID | Requirement | Acceptance criteria |
|---|---|---|
| FR-12.1 | Guardrails enforced in code | `AI_GUARDRAILS.md` §1 prohibitions each have a blocking test |
| FR-12.2 | PII redaction in and out | Secrets/keys/addresses masked; flags carry kind, never value |
| FR-12.3 | Provider governance | Every provider has a DPA, residency decision and register entry (`MODEL_PROVIDER_SECURITY.md` §7) |
| FR-12.4 | Self-evaluation gate | §10 checklist wired where AI output reaches a user |

---

## 5. Non-functional requirements

| Area | Requirement |
|---|---|
| **Security** | TLS everywhere; least privilege; RBAC **plus** resource checks; short-lived access tokens; MFA for privileged roles |
| **Performance** | Intake p95 latency budget defined and monitored; catalog tree in one query per table+language |
| **Availability** | Provider outage degrades visibly, never fails silently; health endpoints public |
| **Scalability** | Modular monolith; extraction paths documented, extraction not automatic |
| **Localization** | No stored display strings; locale-appropriate date/time/number/currency |
| **Accessibility** | WCAG 2.1 AA (`UI_UX_SPEC.md`) |
| **Observability** | OpenTelemetry + CloudWatch + Grafana; AI latency/cost/tool-calls per request |
| **Data integrity** | Ledger append-only; server-authoritative money and state |
| **Auditability** | Every money and state change traceable to `audit_logs` |

---

## 6. Out of scope for MVP (FSD 10.4)

196 countries · 50 languages · 100 categories · 30 AI agents · own wallet · own video
infrastructure · blockchain · Kubernetes · premature microservices · autonomous agents
controlling money · the watch (Phase 1.5).

---

## 7. Success metrics

| Area | Metric | MVP gate |
|---|---|---|
| Marketplace | Expert availability | ≥ 60% of listed experts available at peak |
| Conversion | AI → paid consultation | Baseline in Week 12 |
| Retention | 30-day repeat rate | North star |
| Supply | Expert utilization | > 40% before Wave 2 |
| Economics | Revenue per customer | Replaces illustrative rates |

**MVP success gate:** 100 experts + 1,000 customers willing to pay for an AI-selected
expert — measured as **paid consultations, not downloads.**

---

## 8. Open questions (blocking, per FSD §10)

1. Competitor gap study (30–50 companies) — **blocks heavy dev investment**.
2. Which 3 verticals, decided by measured demand.
3. Unit economics — illustrative ₹20/min and S$0.50/min only.
4. Payment-flow legality (India PA, Singapore PSA/MAS) — counsel required.
5. Regulated professions credential matrix.
6. Data residency per country (cheap now, expensive later).
7. Brand independent of any single category.
8. *What is the first problem people will actually pay to get instant AI + human help?*

---

## 9. Traceability

| Stage | Status doc | Requirements |
|---|---|---|
| 0 | `STAGE_0_STATUS.md` | Foundation (Exit A ☑, Exit B 5/8) |
| 1 | `STAGE_1_STATUS.md` | FR-1.x |
| 2 | `STAGE_2_STATUS.md` | FR-2.x |
| 3 | `STAGE_3_STATUS.md` | FR-3.x (text) |
| 4 | `STAGE_4_STATUS.md` | FR-4.x |
| 5 | `STAGE_5_STATUS.md` | FR-5.x — provider transport and independent ledger review open |
| 6–11 | to be written | FR-6.x … FR-10.x — Stages 6, 8, 9, 10 have partial code but no status doc yet |
| 12 | `DELIVERY_PLAN.md` §3 | FR-12.x |

---

*All figures, rates and targets trace to the FSD and are illustrative pending
unit-economics testing and legal review.*
