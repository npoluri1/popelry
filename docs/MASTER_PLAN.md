# Global Expert + Services + AI Platform

## Master Plan — Architecture, Tech Stack, Waves & Stages

> Source of truth: `Global_AI_Expert_Platform_FSD.docx` (Parts 1–10).
> This document converts the FSD into an engineering plan: what we build, on what stack, in what order, and how the pieces connect.
>
> **MVP scope rule (from FSD 10.4):** India + Singapore, 3 verticals, 3 platforms. Not 196 countries.

---

## 1. Platform Concept

The customer never picks a category. They describe a problem in any language, in any modality.

```
ASK ANYTHING
     │
     ▼
AI ORCHESTRATOR ──► AI answer
     │           └► HUMAN EXPERT
     │           └► LOCAL SERVICE
     ▼
SMART MATCHING
     ▼
CHAT / AUDIO / VIDEO
     ▼
BOOK / HIRE / BUY
     ▼
PAYMENT (escrow-style) ──► COMPLETION ──► REVIEW + FOLLOW-UP
```

Two layers, always:

| Layer | Responsibility |
|---|---|
| **AI Layer** | Understands need, translates language, recommends service, matches expert |
| **Human Layer** | Verified experts, licensed professionals, local businesses |

**Critical positioning constraint (FSD 3.2, 6.20, 8.8):** AI assists with intake, routing and explanation. Qualified humans give professional advice. AI output is never presented as human professional advice, and AI is always labelled.

---

## 2. Country → Region → Language Model

```
Country → State/Region → City → Language → Customer problem
        → Local service → Local expert → Local price/currency
        → Local regulations
```

The architecture is **identical** across countries. Only configuration changes.

```
country_config: country_code, currency, timezone, languages, tax_rules,
               payment_provider, enabled_categories, support_phone,
               support_email, legal_documents
```

Adding UAE later = add a `country_config` row. No rewrite. This is the single most important design decision in the FSD — it is what makes "global" cheap.

### MVP Market Matrix

| Market | Currency | Languages (activate by demand) | Payment methods | Categories (Wave 1) |
|---|---|---|---|---|
| India | INR | en, hi, te, ta, kn, ml, bn, mr | UPI, cards, netbanking, wallets | AI & Technology, Career & Education |
| Singapore | SGD | en, zh, ms, ta | Cards, PayNow | AI & Technology, Career & Education |

### Translation Model

Never store a display string. Store a key.

```
category.home_services  →  { en: "Home Services", te: "గృహ సేవలు", hi: "घरेलू सेवाएँ" }
```

- Flow: Telugu customer → AI translates → English expert. Show original + translation.
- Never silently translate legal or safety instructions — always show the original.
- All languages in the same database, keyed by locale.

---

## 3. Tech Stack (final, FSD 7.17)

| Layer | Technology | Notes |
|---|---|---|
| Customer / expert mobile | **Flutter** (Dart) | Android + iOS, one codebase |
| Web / SEO / public site | **Next.js + React** (TypeScript) | Not Flutter Web — SEO is the reason |
| Expert console (web) | **Next.js** | Separate route group |
| Admin / ops portal | **Next.js** | Web only initially |
| Apple Watch | **SwiftUI + watchOS** | Phase 1.5, separate repo |
| Wear OS | **Kotlin + Jetpack Compose** | Phase 1.5, separate repo |
| Backend | **Java 21 + Spring Boot 3.x** | Modular monolith first |
| AI platform | **Python + FastAPI**, LangGraph/LangChain | Vendor-neutral LLM abstraction |
| Database | **PostgreSQL 16** (+ pgvector) | Single source of truth |
| Cache | **Redis** | Sessions, availability, hot catalog |
| Object storage | **S3** | Photos, video, documents, ID proofs |
| Messaging | **SQS** initially → Kafka later | Async, fan-out |
| Search / vector | **pgvector** initially → OpenSearch later | Avoid premature infra |
| Real-time | **WebRTC** via managed provider (Daily/Twilio/Agora) | Never build your own SFU |
| Push | **FCM (Android) + APNs (iOS)** | |
| Payments | Razorpay (India) + Stripe (Singapore) | + legal advice; no own wallet |
| Cloud / IaC | **AWS + Terraform** | |
| CI/CD | **GitHub Actions** | |
| Monitoring | **OpenTelemetry + CloudWatch + Grafana** | |
| Security | WAF + KMS + Secrets Manager | |
| Auth | OAuth2/OIDC, JWT + refresh rotation, MFA for expert/admin | |
| Analytics | PostHog (product) → warehouse later | |

### Deliberately excluded from MVP (FSD 10.4)

- ❌ 196 countries, 50 languages, 100 categories, 30 AI agents
- ❌ Own payment wallet
- ❌ Own video infrastructure / telecom
- ❌ Blockchain
- ❌ Kubernetes, premature microservices
- ❌ Autonomous AI agents controlling money

---

## 4. System Architecture

### 4.1 Logical view

```
                            ┌─────────────────────┐
                            │  GLOBAL CDN + WAF   │  CloudFront + AWS WAF
                            └──────────┬──────────┘
                                       │
        ┌──────────────────────────────┼──────────────────────────────┐
        ▼                              ▼                              ▼
  Next.js Web                  Flutter Android                Flutter iOS
  (public + expert)            (customer app)                (customer app)
  Next.js Admin                (expert app, feature         (expert app)
  (ops portal)                  flag)                         feature flag)
        └──────────────────────────────┼──────────────────────────────┘
                                       │
                              ┌────────▼────────┐
                              │   API GATEWAY   │  Auth · Rate limit · WAF
                              │   (Spring Boot) │  Validation · Idempotency
                              └────────┬────────┘
                                       │
         ┌─────────────────────────────┼─────────────────────────────┐
         ▼                             ▼                             ▼
   ┌───────────┐              ┌─────────────────┐          ┌──────────────────┐
   │  CORE     │              │   AI PLATFORM   │          │    REALTIME      │
   │ BACKEND   │              │  (FastAPI)      │          │   COMMUNICATION  │
   │           │              │                 │          │                  │
   │ identity  │              │ • Intake agent  │          │ • Chat (WS)      │
   │ customer  │              │ • Matching agent│          │ • Audio / Video  │
   │ expert    │              │ • Translation   │          │   (WebRTC)       │
   │ provider  │              │ • Summary agent │          │ • Call tokens    │
   │ catalog   │              │ • Safety layer  │          └──────────────────┘
   │ booking   │              │ • Skills graph  │
   │ availability│            │ • Moderation    │
   │ consultation│            │ • Eval harness  │
   │ messaging │              └─────────────────┘
   │ payment   │                        │
   │ ledger    │                   ┌────▼────┐
   │ review    │                   │  LLM    │  Provider abstraction
   │ support   │                   │ Gateway │  (no vendor lock-in)
   │ admin     │                   └─────────┘
   │ country   │
   │ localiz.  │
   └─────┬─────┘
         │
   ┌─────┴──────────────────────────────────┐
   │ PostgreSQL │ Redis │ S3 │ SQS │ FCM/APNs │
   └────────────────────────────────────────┘

   WATCH (Phase 1.5): Apple Watch (SwiftUI) │ Wear OS (Compose) → same APIs
```

### 4.2 Why a modular monolith, not microservices (FSD 7.2)

Start as **one Spring Boot deployable** with strict internal module boundaries:

```
com.popelry.platform
├── auth            ├── booking        ├── payment        ├── review
├── catalog         ├── consultation   ├── ledger         ├── consent
├── expert          ├── ai (client)    ├── notification   ├── admin
└── common          └──                └──                └──
```

Shipped today: `auth`, `catalog`, `expert`, `booking`, `consultation`, `payment`, `ledger`,
`review`, `consent`, `ai`, `common`, `config`. Not yet built: `customer`, `provider`,
`availability`, `messaging`, `notification`, `localization`, `country`, `support`, `admin`
(some exist only as tables in the schema, with no module behind them yet).

Every module exposes an interface, communicates internally by interface, and can be extracted into its own service later without changing callers. Split only when a specific module is the measured bottleneck. Premature distribution is a cost with no proven benefit at MVP scale.

---

## 5. End-to-End Flows

### 5.1 Customer → AI Intake → Expert → Payment

```
┌──────────┐
│ CUSTOMER │  text / voice / photo / video / document
└────┬─────┘
     │  "My car is making a strange noise."
     ▼
┌──────────────────────────────────────────────────────────┐
│ AI INTAKE  (Spring → AI Gateway → FastAPI → Orchestrator)│
├──────────────────────────────────────────────────────────┤
│ 1. PII detection          5. Category → subcategory      │
│ 2. Safety classification  6. Skill extraction            │
│ 3. Prompt-inject detect   7. Location + language resolve │
│ 4. Intent classification  8. Urgency assessment          │
└────────────────────────┬─────────────────────────────────┘
                         │  structured JSON
                         ▼
   {
     "intent": "auto_troubleshooting",
     "category": "AUTO", "subcategory": "DIAGNOSTICS",
     "location": "SG", "language": "en",
     "urgency": "NORMAL",
     "skills_required": ["engine_diagnostics", "noise_analysis"],
     "recommended_action": "video_consultation"
   }
                         │
      ┌──────────────────┴──────────────────┐
      │                                     │
      ▼                                     ▼
  EMERGENCY?                          CLARIFY (≤3 Qs)
  YES → local emergency                   │
  guidance, HALT normal flow              ▼
                                        MATCHING ENGINE
                            ┌───────────────┴────────────┐
                            │ skill match               │
                            │ language match            │
                            │ location / timezone       │
                            │ availability (real-time)  │
                            │ price                     │
                            │ rating + trust score      │
                            │ response time             │
                            │ current workload          │
                            │ cancellation history      │
                            └───────────────┬────────────┘
                                            ▼
                            5 ranked experts, explained:
                            "Why this expert" — transparent,
                            configurable weights. Never
                            blindly highest-rated.
                                            │
                    ┌───────────────────────┼───────────────┐
                    ▼                       ▼               ▼
                  CHAT                   AUDIO            VIDEO
                    │                       │               │
                    └───────────────────────┴───────────────┘
                                            ▼
                                   BOOKING (state machine)
                                            ▼
                              PAYMENT (pre-auth / escrow)
                                            ▼
                                  CONSULTATION
                                    server-timed
                                            ▼
                                    COMPLETION
                                            ▼
                            SUMMARY + BOOK FOLLOW-UP
                                            ▼
                                          REVIEW
```

### 5.2 Booking state machine (FSD 7.8)

```
                    ┌──────────┐
                    │ CREATED  │
                    └────┬─────┘
                         ▼
                 ┌───────────────┐
                 │PENDING_PAYMENT│
                 └────┬─────────┘
                      ▼
                 ┌────────┐
                 │  PAID  │
                 └────┬────┘
                      ▼
                ┌────────────┐        ┌───────────┐
                │ CONFIRMED  │───────►│ EXPIRED  │
                └────┬───────┘        └───────────┘
                     ▼
               ┌──────────────┐   ┌──────────┐  ┌──────────┐
               │ IN_PROGRESS  │──►│  NO_SHOW │  │ DISPUTED │
               └────┬─────────┘   └──────────┘  └────┬─────┘
                    ▼                                 ▼
              ┌───────────┐                     ┌───────────┐
              │ COMPLETED │                     │ REFUNDED  │
              └────┬──────┘                     └───────────┘
                   ▼
             ┌──────────┐   ┌──────────┐
             │ REVIEWED │   │ CANCELLED│
             └──────────┘   └──────────┘
```

Transitions are **server-enforced only**. The client may request a transition, never assert one. Every transition writes an `audit_logs` row with actor, before, after, reason, IP/device.

### 5.3 Payment & ledger flow (FSD 6.14)

```
CUSTOMER ──► PAYMENT PROVIDER (tokenized; we never touch raw card)
                 │
                 ▼
        ┌──────────────────┐
        │  PAYMENTS table  │  status, provider refs, idempotency_key
        └────────┬─────────┘
                 ▼
   ┌──────────────────────────────────────────────┐
   │  PRICING ENGINE (config-driven, never coded)  │
   │  country → currency → category → expert →    │
   │  pricing_model → tax → platform_fee → promo  │
   └────────────────────┬─────────────────────────┘
                        ▼
   ┌──────────────────────────────────────────────┐
   │  DOUBLE-ENTRY LEDGER  (ledger_entries)       │
   │                                              │
   │  debit  customer_payable        ₹20.00       │
   │  credit expert_payable          ₹14.00       │
   │  credit platform_revenue         ₹6.00       │
   │                                              │
   │  Every transaction posts balanced debits +   │
   │  credits. Expert balances are DERIVED FROM   │
   │  THE LEDGER, never from UI transaction sums. │
   └────────────────────┬─────────────────────────┘
                        ▼
              SETTLEMENT → EXPERT PAYOUT
```

Idempotency is mandatory on every money-touching endpoint. `Idempotency-Key` header on `POST /v1/payments`; a retried request returns the original result, never a second charge.

### 5.4 AI safety pipeline (FSD 7.5) — every request

```
INPUT
  → Authentication
  → Rate limiting
  → PII detection
  → Safety classification          (regulated domain? emergency? self-harm?)
  → Prompt-injection detection
  → Tool authorization             (agent → allowed tools only)
  → LLM
  → Output validation (schema)
  → PII re-check on output
  → RESPONSE
```

**Tool permission matrix (FSD 7.6):**

| Agent | Can | Cannot |
|---|---|---|
| Intake | read request, read catalog, search experts | refund, change bank account, delete account, change earnings |
| Matching | read availability, read trust score | approve verification, adjust commission |
| Translation | read/write conversation text | read payment or identity data |
| Summary | read consultation transcript | initiate any payment or refund |
| Payment | create payment request, check status | change payment amount arbitrarily |

AI agents never get unrestricted DB or payment access. Every tool call is authorized server-side and logged with its result.

### 5.5 Trust score (FSD 6.9)

Not stars. A transparent composite, each component visible to the user:

| Component | Source |
|---|---|
| Identity verified | Government ID + liveness + phone/email |
| Qualification verified | Certificates, licences, registration |
| Experience verified | Employment history, portfolio, references |
| Response rate | e.g. 94% |
| Completed sessions | Count |
| Repeat customers | e.g. 71% |
| Cancellation rate | e.g. 1.8% |
| Rating | e.g. 4.89 |

**Hard rule:** paid placement may never silently override safety or qualification requirements. Promotion is a separate, visible, non-substitutable signal.

### 5.6 Consultation → execution (FSD 5.8) — the differentiator

```
"My AC isn't cooling"
   ▼
AI understands problem → recommends AC expert
   ▼
Video consultation → diagnosis
   ▼
"Technician required"  ──► find local technician (location-aware)
   ▼
Book → Pay → Repair → Warranty → Review
```

This AI → Expert → Service → Transaction chain is the core moat. An expert-call app alone is not defensible.

---

## 6. Data Model (summary, FSD 7.7)

```
Country → Region → City → Category → Subcategory → Service → Skill
```

### Table groups (54 tables + 10 partitions)

Derived from the Flyway migrations. Field-level detail is in [`DATA_MODEL.md`](DATA_MODEL.md).

| Group | Tables |
|---|---|
| Identity | users, user_profiles, roles, permissions, user_roles, role_permissions, consents, data_requests |
| Session / auth | refresh_tokens, otp_challenges, login_attempts, social_identities, user_totp_credentials, webauthn_credentials, webauthn_challenges |
| Geo / locale | countries, country_config, regions, cities, languages, translations |
| Catalog | categories, subcategories, services, skills |
| Expert | experts, expert_translations, expert_skills, expert_languages, expert_documents, expert_verifications, expert_availability, expert_trust_scores |
| Supply | businesses, providers |
| Transaction | bookings, consultations, messages, attachments, calls |
| Money | pricing_rules, payments, payment_transactions, ledger_entries, refunds |
| Trust | reviews, complaints |
| Comms | notifications |
| Growth | promotions, subscriptions |
| AI | ai_sessions, ai_messages (+10 monthly/default partitions), ai_actions |
| Governance | audit_logs (+10 monthly/default partitions) |

### Key relationships

```
User ──1:1── CustomerProfile
  └──1:1── ExpertProfile ──M:N── Skills
                  ├──1:M── Qualifications (documents)
                  ├──1:M── Verifications
                  ├──1:M── Availability
                  └──1:M── Services

Customer ──1:M── Booking ──N:1── Expert ──1:1── Consultation
                                                    │
                                                    ├──1:1── Payment
                                                    ├──1:M── LedgerEntry
                                                    ├──1:1── Review
                                                    └──1:M── Call
```

Full field-level ERD lives in `DATA_MODEL.md`.

---

## 7. API Surface (FSD 7.11)

```
POST /v1/auth/login                GET  /v1/profile
POST /v1/auth/refresh              GET  /v1/categories
POST /v1/auth/logout               GET  /v1/experts
                                    GET  /v1/experts/{id}
POST /v1/ai/intake                 GET  /v1/experts/{id}/availability
POST /v1/ai/summarize              POST /v1/bookings
POST /v1/bookings                  POST /v1/bookings/{id}/accept
POST /v1/consultations             POST /v1/payments
POST /v1/messages        (WS)      POST /v1/calls
POST /v1/calls/{id}/end            POST /v1/reviews
POST /v1/refunds                   POST /v1/consents
```

**Every endpoint requires:** TLS · authentication · authorization · input validation · rate limiting · audit (where required) · idempotency (where required).

**Identifier policy:** public UUIDs / opaque IDs only. Never expose sequential internal IDs.

**WebSocket:** message streaming, call signaling, presence, booking status push.

Full request/response + error codes live in `API_SPEC.md`.

---

## 8. Waves & Stages

### 8.1 Category waves (FSD 5.3)

| Wave | Categories | Rationale |
|---|---|---|
| **Wave 1** | AI & Technology; Career & Education | No physical-service network needed. Pure expert supply. |
| **Wave 2** | Home Services; Auto | Introduces location-based services, provider layer, dispatch |
| **Wave 3** | Fashion & Interior | Then expand into more categories via config only |

A marketplace needs **liquidity** — enough experts *and* customers per category. Do not acquire customers for all categories at once.

### 8.2 Pilot targets

| Pilot | India | Singapore |
|---|---|---|
| Pilot 1 | AI + Career, 20–50 experts | AI + Career, 10–20 experts |
| Pilot 2 | Add Home + Auto | Add Home + Auto |
| Pilot 3 | Add Fashion + Interior | Add Fashion + Interior |

Pilot success = **real paid consultations, not downloads.**

### 8.3 Engineering stages — 12 weeks (FSD 10.5)

`[x]` = exit gate met and documented · `[~]` = partially built, gate not met · `[ ]` = not started

```
STAGE 0   W1    Foundation                                    [~] 7 of 8 docs; unit economics open
          ├─ PRD, UX, database design, API contract, security architecture
          └─ GATE: all 5 engineering docs signed off

STAGE 1   W2    Identity & core actors                        [x] STAGE_1_STATUS.md
          ├─ Auth (OAuth2/OIDC, JWT, refresh rotation, MFA)
          ├─ Customer + Expert + Admin modules
          └─ GATE: register → login → role-scoped access works

STAGE 2   W3    Catalog & supply                              [x] STAGE_2_STATUS.md
          ├─ Categories/subcategories/services/skills + translations
          ├─ Expert profiles, documents, verification workflow
          ├─ Availability model
          └─ GATE: verified expert can publish profile and slots

STAGE 3   W4    AI intake & matching                          [x] for text; photo/voice not wired
          ├─ AI Gateway, Intake agent, matching engine
          ├─ Safety pipeline, skills graph
          └─ GATE: free-text request → ranked, explained expert list

STAGE 4   W5    Booking                                       [x] STAGE_4_STATUS.md
          ├─ Booking state machine, server-enforced transitions
          ├─ Consultation lifecycle
          └─ GATE: create → pay-stub → confirm → complete → review-stub

STAGE 5   W6    Payments                                      [~] STAGE_5_STATUS.md
          ├─ Provider integration (Razorpay + Stripe), tokenization   ← OPEN
          ├─ Pricing engine, commission engine                             done
          ├─ Double-entry ledger, refunds                                 done
          └─ GATE: idempotent charge ✓, balanced ledger ✓, refund path ✓,
                   independent ledger review ← OPEN (human gate)

STAGE 6   W7    Chat                                          [~] realtime + durable + web, RN socket unopened
          ├─ Gateway: durable store, replay, presence, rate limit, /metrics   ✓
          ├─ Attachments (S3 presigner + moderation policy gate)              ✓
          └─ GATE: real-time delivery + reconnect                              ✓ web · mobile lacks a session

STAGE 7   W8    Audio / Video + notifications                 [~] local path built, vendors undecided
          ├─ WebRTC signaling, call tokens, server-side metering ✓, client call UI ← OPEN
          ├─ PushSender seam + fake sender ✓; FCM / APNs adapters ← OPEN (accounts, DPA)
          └─ GATE: end-to-end call, server-timed billing accurate to the second  ← NOT MET

STAGE 8   W9    Trust & support                               [x] STAGE_8_STATUS.md
          ├─ Reviews (anti-gaming) ✓, complaints ✓, severity ✓, refunds ✓
          ├─ Analytics dashboards (technical + business) ✓, admin support console ✓
          └─ GATE: review cannot be self/duplicate ✓; complaint escalates ✓
             left: real paging adapter, enterprise OIDC federation

STAGE 9   W10   Security, privacy, compliance                 [x] STAGE_9_STATUS.md (code complete)
          ├─ Consent store ✓, append-only audit ✓, retention jobs ✓, DSAR export + erasure ✓
          ├─ Scanners + CI gates ✓; RDS public-access check ✓
          └─ GATE: pen test scheduled; zero high findings      ← NOT MET (external)

STAGE 10  W11   Web, SEO, growth                              [~] site real, "at scale" not met
          ├─ Public site ✓, 10 locales ✓, IN + SG landings ✓, signup funnels ✓
          ├─ Pricing + how-it-works copy ✓, localized error keys ✓, admin portal ✓
          ├─ SEO pages ← 2 of 196 markets · referral attribution ← OPEN
          └─ GATE: localized pages indexed with real content  ← NOT MET (content work)

STAGE 11  W12   Pilot                                         [ ]
          ├─ 20–50 experts IN, 10–20 experts SG; 100–300 real users
          └─ GATE: first real paid transactions completed end-to-end

STAGE 12  after AI guardrails, responsible AI, model governance  [~] controls ✅, red team ← OPEN
          ├─ 10/10 §1 prohibitions blocked by named tests ✓, PII + injection corpora ✓
          ├─ Self-evaluation gate ✓, guardrail metrics endpoint ✓, model cards ✓, register ✓
          └─ GATE: red-team pass finds no bypass                ← NOT MET (external)
```

The `[~]` markers are load-bearing. Stages 6, 7, 10 and 12 have code that exists but whose stated
gate is not met; reading "Payments: done" from the package layout would be wrong, and so would
reading "not started". Per-stage evidence lives in the corresponding `STAGE_n_STATUS.md`.

Stages 8 and 9 are marked `[x]` on the strength of their status docs, with the external halves named
in-line: a pager account, an IdP swap, a penetration test and a residency decision are not code, and
`STAGE_9_STATUS.md` says so rather than letting `[x]` imply otherwise.

### 8.4 Post-MVP roadmap (FSD 10.6, 5.13)

| Version | Capability | Gate |
|---|---|---|
| **1.5** | Apple Watch + Wear OS | After MVP has repeat usage |
| V2 | Multilingual AI (en ↔ hi ↔ te ↔ ta …) | Wave 1 proven |
| V3 | Photo / video understanding | Moderation pipeline ready |
| V4 | AI agents (Career, Home, Auto, Business) | Tool permission framework mature |
| V5 | Project hiring (multi-expert teams) | Escrow + commission proven |
| V6 | Local services + provider layer | Wave 2 live |
| V7 | Business / SMB marketplace | Provider layer stable |
| V8 | International expansion (UAE → UK → AU → US → EU) | Per-country legal + payment cleared |

**Do not start with the watch.** Watches come after MVP validation — they are a distribution channel, not a business.

### 8.5 Post-plan stages 13–15 (outside the 12-week plan)

`DELIVERY_PLAN.md` §3 stops at Stage 12. The numbering continues because the code already cites it:
`apps/web/src/app/globals.css` marks Stage 13 and Stage 14 section headers, and `lib/shortlist.ts`
names Stage 15 as the decision that moves a shortlist from a session to a table. These are recorded
so the citations resolve and so the work is visible — **they carry none of the plan's gates, dates or
weeks**, and nothing here should be read as schedule.

| Stage | What it is | State | What blocks the rest |
|---|---|---|---|
| **13** Customer decision surfaces | Clarification loop, shortlist & compare, expert profile, directory filters | 🟡 Built and tested on web + React Native; directory filters still read seed data | A server experts endpoint with filter parameters and a real contract |
| **14** Continuity + Demand Radar | Case threads, demand captures, the radar | 🟡 Built and tested on both clients; client-local only | Stage 15 — the shortlist that feeds expert recruitment has nowhere to live |
| **15** Client stores → server tables | Promote shortlists, cases and demand captures to server tables | ⬜ Not started | Five decisions first: identity/tenancy, jurisdiction & cross-border transfer, retention (is a demand capture a lead or PII?), audit, and the migration story for data that exists only in browsers |

**The pattern worth naming:** 13 and 14 are complete as client experiences and hollow as product,
because the state they produce lives in a browser. A shortlist a user can lose on a cleared cache is
a demo; a shortlist the server holds is a recruitment pipeline. Stage 15 is the step that makes 13
and 14 mean anything, which is why it is the one with nothing built on it.

**Stages 16 and 17 are undefined.** No document, comment or commit defines them. If they are ever
planned, they start from a blank page — do not infer them from the sequence above.

### 8.6 The Global Ideas Atlas is a hypothesis set, not a roadmap input

`docs/business-ideas/` consolidates the 196-country `.docx` + `.xlsx` atlas into reviewable
artifacts (215,600 rows → 8 files). What it actually contains is worth stating before anyone builds
from it: the mode mix is identical in all 196 countries (504 AI / 566 Hybrid / 30 Call), so it is a
template constant rather than a per-country finding; priority is the one localised axis, and it is
derived from income tier; 82 of the 100 framework rows are one sentence worldwide; and only **26 of
215,600 rows** are research-backed, and those are still flagged for verification. Read
[`business-ideas/README.md`](business-ideas/README.md) before quoting any number from it — in
particular, before using it to justify a country entry, which is a decision for the liquidity gate
in §7, not for a spreadsheet.

---

## 9. Success Metrics (FSD 10.1)

Do not obsess over downloads.

| Area | Metric |
|---|---|
| Customer | Activation rate |
| Marketplace | Expert availability |
| Conversion | AI → paid consultation |
| Economics | Revenue per customer |
| Retention | 30-day repeat rate |
| Supply | Expert utilization |

**MVP success gate:** 100 experts + 1,000 customers willing to pay for an AI-selected expert.

North-star: repeat usage. Acquisition, monetization, retention, referral — see FSD Part 9.

---

## 10. Security, Privacy & Compliance (Part 8)

### Network path

```
Internet → CDN/WAF → Load Balancer → API Gateway → Private Services → Private DB
```

### Non-negotiables

| Area | Rule |
|---|---|
| Secrets | Never in source. AWS Secrets Manager + rotation. |
| Payments | Never store raw card data. Tokenized. Minimize PCI scope. |
| DB | Private subnet, no public access, encryption at rest, key rotation |
| Tokens | Short-lived access JWT, refresh rotation, MFA for expert + admin |
| Admin portal | Mandatory MFA (passkey/hardware key), staff SSO, no shared accounts |
| Audit logs | Append-only. Who/what/when/IP/device/before/after/reason. |
| Authorization | RBAC **plus** resource-level checks. Never role-only. |

### Roles

`CUSTOMER · EXPERT · PROVIDER · BUSINESS · SUPPORT · COMPLIANCE · ADMIN · SUPER_ADMIN`
Plus `COUNTRY_ADMIN` for country-scoped operations.

### Data classification

| Data | Class |
|---|---|
| Name, email, phone | Personal |
| Location | Sensitive operational |
| ID document | Highly sensitive |
| Payment token | Restricted |
| Chat, AI history | Sensitive |
| Expert qualification | Restricted |
| Financial ledger | Restricted |

### Consent

Store `consent_id, user_id, purpose, version, timestamp, source, country, withdrawn_at`.

A single `consent = true` boolean is **not** an acceptable record. Purpose-bound, versioned, revocable.

### Retention

| Data | Policy |
|---|---|
| Account | Active + legal retention |
| Chat | Configurable |
| Call recording | **OFF by default** unless required and consented |
| Identity documents | Restricted storage, defined retention |
| Payment records | Legal / accounting retention |
| AI logs | Minimize or anonymize |

### Regulatory (verify with counsel — FSD 8.4)

| Regime | Requirement |
|---|---|
| **Singapore PDPA** | Accountability, notification, consent, protection obligations; DPO appointed; breach notification. PDPC enforcement emphasizes access controls, DB permissions, MFA. |
| **India DPDP** | DPDP Rules 2025 notified by MeitY Nov 2025 with enforcement timeline. Design to the current framework, not only the 2023 Act text. |
| **India payments** | RBI Payment Aggregator: merchant onboarding, settlement, security, escrow. |
| **Singapore payments** | Payment Services Act / MAS licensing if performing regulated payment services. |

### Fraud controls

Risk scoring: `Low → automatic · Medium → extra verification · High → manual review`.

Off-platform detection: phone numbers, WhatsApp asks, emails, external payment links, suspicious URLs. Warn — "For your protection, keep payment and communication on the platform" — without over-blocking legitimate content.

### Security testing before launch (FSD 8.10)

SAST · DAST · dependency scanning · container scanning · secrets scanning · API auth testing · **independent penetration test** before significant public launch.

---

## 11. CI/CD (FSD 7.15)

```
Git push → PR → Lint → Unit Tests → Security Scan → Build
        → Integration Tests → Staging → Smoke Tests
        → Manual Approval → Production
```

| Stage | Gate |
|---|---|
| PR | Lint + unit tests + SAST + secrets scan must pass |
| Build | Reproducible image, SBOM, pinned deps |
| Staging | Integration + smoke + migration dry-run |
| Production | Manual approval, automated rollback trigger |

### DR & observability (FSD 7.16)

- Define **RPO** and **RTO** with realistic MVP targets.
- Back up PostgreSQL, configuration, object metadata, audit records. **Test restoration.**
- Technical dashboard: API latency, 4xx/5xx, AI latency + cost, payment/booking/call/push failures, DB CPU + connections, Redis, queue depth.
- Business dashboard: DAU, MAU, new/paying customers, bookings, GMV, platform revenue, expert earnings, repeat rate, cancellation, refund, CAC, LTV.
- AI observability: prompt version, model, latency, tokens, cost, tool calls, outcome, user feedback, safety flags. **Minimize personal data in logs.**

---

## 12. Repository Layout

```
global-expert-platform/
├── apps/
│   ├── web/                    # Next.js — public site + expert console
│   ├── admin/                  # Next.js — operations portal (skeleton)
│   ├── mobile/                 # Flutter — customer + expert, feature flags
│   ├── mobile-rn/              # React Native (Expo) — runs with only Node installed
│   ├── watch-apple/            # SwiftUI + watchOS        (Phase 1.5 — empty)
│   └── watch-wear/             # Kotlin + Compose         (Phase 1.5 — empty)
├── services/
│   ├── backend/                # Java 21 + Spring Boot 3 modular monolith
│   ├── ai-platform/            # Python + FastAPI orchestrator
│   └── realtime/               # WebSocket gateway — EMPTY, Stage 6 not started
├── packages/
│   ├── contracts/              # OpenAPI + shared DTOs
│   ├── i18n/                   # Translation keys — locales/ is EMPTY, see Stage 10
│   └── config/                 # Linting standards — EMPTY
├── infra/
│   ├── terraform/              # AWS: VPC, ECS, RDS, Redis, S3, SQS, WAF
│   └── docker/                 # Local compose
├── docs/                       # Engineering documents (indexed in docs/README.md)
├── .github/workflows/          # CI/CD
└── README.md
```

> Marked **EMPTY** above: those directories exist in the tree but contain nothing. `services/realtime/`
> is the Stage 6 WebSocket gateway, `packages/i18n/locales/` is the translation catalogue, and
> `packages/config/` is the shared lint config. Each is a deliverable of a stage that is not built —
> they are listed so the gap is visible, not because anything is there. An earlier revision of this
> block also listed `packages/design-system/`; that package was never created and is not planned
> for the MVP — design tokens live in `apps/web/src/app/globals.css`.

---

## 13. Documentation Set (FSD 10.7 — the five engineering documents)

The FSD explicitly says: *do not start coding straight from the FSD.* These five are the gate for Stage 0.

| # | Document | Contents | Status |
|---|---|---|---|
| 1 | **PRD.md** | Every customer/expert/admin requirement with acceptance criteria | Complete |
| 2 | **UI_UX_SPEC.md** | ~80–120 screens across Web, Android, iOS, Admin + watch | Complete |
| 3 | **DATA_MODEL.md** | All tables, fields, indexes, relationships, audit, ledger | Complete |
| 4 | **API_SPEC.md** | Every REST/WS endpoint, request/response, auth, error codes | Complete (reconciled against implementation) |
| 5 | **SECURITY_THREAT_MODEL.md** | Architecture, payment flow, encryption, IAM, threats, DR, CI/CD | Complete |

Supporting documents — `DELIVERY_PLAN.md`, `AI_GUARDRAILS.md`, `MODEL_PROVIDER_SECURITY.md`,
`COMPLIANCE_MATRIX.md`, `MOBILE_WEB_SECURITY.md`, and the per-stage `STAGE_n_STATUS.md` files —
are indexed in [`docs/README.md`](README.md).

The **unit-economics model (Finance) remains outstanding**. That is the one Stage 0 documentation
gate still open, and it is not an engineering deliverable.

At that point this becomes something a team can estimate and build, rather than a business concept.

---

## 14. The Honest Open Questions

Items the FSD flags as unresolved, that must be answered before Stage 0 closes:

1. **Competitor gap study** — 30–50 companies, not done. The FSD states plainly: do not invest heavily in development before this.
2. **Which 3 verticals** — test AI & Technology, Career & Education, Home/Auto. Decide by measured demand, not by which idea sounds most exciting.
3. **Unit economics** — the ₹20/min and S$0.50/min splits are illustrative only. Real rates come from testing.
4. **Payment flow legal** — India PA requirements and Singapore PSA/MAS licensing need counsel. Never route customer money through a personal bank account with manual payouts.
5. **Regulated professions** — permitted categories and required credentials differ per jurisdiction. Compliance team must define this before Health/Legal/Finance open.
6. **Data residency** — one global DB is not automatically lawful. Design global metadata + regional personal data, decided country by country.
7. **Brand** — business name stays independent of any single category.
8. **First paying problem** — *"What is the first problem for which people will actually pay to get instant AI + human help?"* This matters more than the name, the logo, 196 countries, or 50 AI agents.

---

## 15. Next Step

Answer the open questions, then produce the five engineering documents, then build Stage 0.

```
Open questions  →  5 engineering docs  →  Stage 0 foundation  →  Stages 1-11  →  Pilot
   (2 weeks)         (2-3 weeks)            (1 week)          (11 weeks)      (live)
```

---

*Generated from `Global_AI_Expert_Platform_FSD.docx`. All figures, rates and targets trace to the FSD and are illustrative pending unit-economics testing and legal review.*
