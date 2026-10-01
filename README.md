# popelry

**Global Expert + Services + AI Platform** — India + Singapore MVP, global-ready architecture.

Ask anything → AI understands the problem → finds the right human or service → connects instantly → completes the transaction.

---

## Platform Concept

```
CUSTOMER (text / voice / photo / video / document)
      ▼
AI ORCHESTRATOR ──► AI answer | HUMAN EXPERT | LOCAL SERVICE
      ▼
SMART MATCHING → CHAT / AUDIO / VIDEO → BOOK / HIRE / BUY
      ▼
PAYMENT → COMPLETION → REVIEW + FOLLOW-UP
```

Two layers, always: the **AI Layer** understands need, translates language and matches. The **Human Layer** supplies verified experts and licensed professionals. AI assists with intake and explanation; qualified humans give professional advice.

---

## Status

| Stage | Scope | State |
|---|---|---|
| **Stage 0** | Foundation — architecture, schema, contracts, CI, local infra | **Code complete and verified.** Docs gate 7 of 8 (unit economics outstanding) |
| **Stage 1** | Identity and core actors | **Complete and verified** — auth, OTP, MFA, RBAC. See [`docs/STAGE_1_STATUS.md`](docs/STAGE_1_STATUS.md) |
| **Stage 2** | Catalog and supply | **Complete and verified** — catalogue, expert profiles, verification, availability, trust score. See [`docs/STAGE_2_STATUS.md`](docs/STAGE_2_STATUS.md) |
| **Stage 3** | AI intake and matching | **Complete and verified for text** — ranked, explained expert lists, and the emergency halt. Photo and voice input are not wired. See [`docs/STAGE_3_STATUS.md`](docs/STAGE_3_STATUS.md) |
| **Stage 4** | Booking | **Complete and verified** — idempotent creation, server-enforced state machine, server-side consultation metering, audit on every transition. See [`docs/STAGE_4_STATUS.md`](docs/STAGE_4_STATUS.md) |
| **Stage 5** | Payments and ledger | **Engineering gate met** — config-driven pricing, idempotent charge, three-layer balanced ledger, reversing-entry refunds, and a signature-verified provider webhook with a dead-letter queue. Backend suite 89/89; the dev seams are deleted. The independent ledger review and outbound provider SDK adapters are open. See [`docs/STAGE_5_STATUS.md`](docs/STAGE_5_STATUS.md) |
| **Stage 6** | Chat | **Near-complete** — HTTP messaging, off-platform warnings, sequence replay, a durable backend-backed realtime store, attachments (presign → moderate → attach), presence snapshots and gateway metrics are live and tested (`services/realtime` 42 tests including a restart replay). `apps/web` renders a conversation and opens the socket; the React Native screen waits on mobile sign-in. See [`docs/STAGE_6_STATUS.md`](docs/STAGE_6_STATUS.md) |
| Stage 7 | Audio/video and notifications | **Partial** — call signaling over the gateway, short-lived call tokens behind a provider interface, and server-metered call sessions are built and tested; device-token registration and a push-sender seam exist. A managed WebRTC provider and real FCM/APNs adapters are `[EXTERNAL]` vendor decisions. See [`docs/STAGE_7_STATUS.md`](docs/STAGE_7_STATUS.md) |
| Stage 8 | Trust and support | **Partial** — five-dimension reviews with anti-gaming rules (including an explicit review-after-refund guard), CRITICAL complaints that auto-suspend the expert and page on-call, customer-initiated refund requests with a staff approval queue, technical/business dashboards, review-abuse signals, and a support console in the admin portal (complaints, refunds, verification). See [`docs/STAGE_8_STATUS.md`](docs/STAGE_8_STATUS.md) |
| Stage 9 | Security, privacy, compliance | **Partial** — consent store, append-only `audit_logs` enforced by trigger. No retention jobs; CI security gates are not yet blocking. See [`docs/STAGE_9_STATUS.md`](docs/STAGE_9_STATUS.md) |
| Stage 10 | Web, SEO, growth | **Partial** — Next.js public site with locale routing, category pages and Ask AI; production build green. Ten locales served from generated catalogues in `packages/i18n/locales/` (200/200 i18n tests; 29 keys human-authored, rest generated); no localized SEO pages; admin portal is a skeleton. See [`docs/STAGE_10_STATUS.md`](docs/STAGE_10_STATUS.md) |
| Stage 11 | Pilot | Not startable — depends on payments, calls and legal. See [`docs/STAGE_11_STATUS.md`](docs/STAGE_11_STATUS.md) |
| Stage 12 | AI guardrails, responsible AI & model governance | **Partial** — safety pipeline, emergency halt, tool allowlist and output re-validation exist; provable controls, provider DPAs and red-team are open. See [`docs/STAGE_12_STATUS.md`](docs/STAGE_12_STATUS.md) |

Post-MVP: watch apps (1.5) → multilingual (V2) → multimodal (V3) → AI agents (V4) → project hiring (V5) → local services (V6) → business (V7) → international (V8).

**Do not start with the watch.**

---

## Tech Stack

| Layer | Technology |
|---|---|
| Mobile (customer + expert) | Flutter (Android, iOS) |
| Web + admin | Next.js + React + TypeScript |
| Backend | Java 21 + Spring Boot 3.x — modular monolith |
| AI platform | Python + FastAPI, LangGraph/LangChain, provider-neutral |
| Database | PostgreSQL 16 + pgvector |
| Cache | Redis |
| Object storage | S3 (KMS-encrypted) |
| Messaging | SQS now, Kafka later |
| Real-time | WebRTC via managed provider |
| Push | FCM + APNs |
| Payments | Razorpay (India) + Stripe (Singapore) |
| Cloud / IaC | AWS + Terraform |
| CI/CD | GitHub Actions |
| Monitoring | OpenTelemetry + CloudWatch + Grafana |
| Auth | OAuth2/OIDC, JWT + refresh rotation, MFA for expert/admin |

**Not in the MVP:** 196 countries, 50 languages, 100 categories, 30 AI agents · own payment wallet · own video infrastructure · blockchain · Kubernetes · premature microservices · autonomous agents controlling money.

---

## Repository Layout

```
popelry/
├── apps/
│   ├── web/              # Next.js — public site + expert console
│   ├── admin/            # Next.js — operations portal
│   ├── mobile/           # Flutter — customer + expert, feature flags (production app)
│   ├── mobile-rn/        # React Native (Expo) — runs with only Node installed
│   ├── watch-apple/      # SwiftUI + watchOS          (Phase 1.5)
│   └── watch-wear/       # Kotlin + Jetpack Compose  (Phase 1.5)
├── services/
│   ├── backend/          # Java 21 + Spring Boot modular monolith
│   ├── ai-platform/      # Python + FastAPI orchestrator
│   └── realtime/         # WebSocket gateway + call signaling
├── packages/
│   ├── contracts/        # OpenAPI + shared DTOs
│   ├── i18n/             # Translation keys: en, hi, te, ta, zh, ms
│   └── config/           # Lint and language standards
├── infra/
│   ├── terraform/        # AWS: VPC, ECS, RDS, Redis, S3, SQS, WAF
│   └── docker/           # Local compose
├── scripts/              # smoke.sh — end-to-end checks
├── docs/                 # Engineering documents
└── .github/workflows/    # CI/CD
```

Stage 0 status and verification evidence: [`docs/STAGE_0_STATUS.md`](docs/STAGE_0_STATUS.md).

---

## Quick Start

### Docker-free — AI platform, web, mobile

Needs only Node 20 and Python 3.12. No Docker, Postgres, Redis or JDK. The AI
platform serves the Wave 1 catalog from a built-in seed.

```bash
node scripts/dev.mjs   # starts the AI platform and the web app together
make smoke             # end-to-end assertions
make mobile-rn         # Expo — press `w` for web, or scan the QR code
```

`node scripts/dev.mjs` needs Node only, which is why it exists: `make dev-ai` and
`make dev-web` are the documented commands, but `make` is not installed on Windows by
default. The individual targets still work (`make dev-ai`, `make dev-web`, or
`make dev` which wraps the script).

Open <http://localhost:3000/en> and use the Ask AI box.

### Full stack in Docker

```bash
make up                   # Postgres, Redis, LocalStack (S3)
make migrate              # Flyway migrations
make up-apps              # backend :8080 + AI platform :8000, built from source
make smoke                # all checks, including the backend and its catalog
make test-backend-docker  # backend tests in Docker — no local JDK needed
```

The backend builds inside Docker, so a local JDK is only needed for `make backend`
and `make test-backend`. Flutter additionally needs the Flutter SDK.

Full command list: `make help`.

---

## Non-Negotiables

These are the constraints most easily eroded under delivery pressure. Each is enforced in code, not convention, and each has an enforcement mechanism and a human veto recorded in [`docs/AI_ORG_MASTER_TEMPLATE.md`](docs/AI_ORG_MASTER_TEMPLATE.md) §I.3.

1. **Server decides, client requests.** Booking states, prices, durations, refund amounts are all server-authoritative.
2. **The ledger is the source of truth.** Balances derive from double-entry, never from UI transaction sums.
3. **Idempotency on every money path.** A retried request never double-charges.
4. **LLM suggests, server decides.** Model output is a proposal, re-validated before use.
5. **AI never has unrestricted access.** No payments, no ledger, no identity documents.
6. **AI is always labelled.** Never presented as human professional advice.
7. **Emergencies route out.** The platform does not impersonate emergency services.
8. **Paid placement never overrides safety or qualification.**
9. **Categories and prices are configuration, never code.**
10. **Financial and audit records are append-only.** Corrections are reversing entries.

---

## Documentation

| Document | Purpose |
|---|---|
| **[`docs/AI_ORG_MASTER_TEMPLATE.md`](docs/AI_ORG_MASTER_TEMPLATE.md)** | **How this company is run by AI.** The constitution: end goal, 10 global laws, 80/20 split, 7-phase lifecycle with gates, 10 hard stops, 26 role cards with master prompts, orchestration, compliance constitution, globalization playbook, reusable templates |
| [`docs/README.md`](docs/README.md) | Index and reading orders |
| [`docs/MASTER_PLAN.md`](docs/MASTER_PLAN.md) | Concept, stack, architecture, flows, waves, stages |
| [`docs/DATA_MODEL.md`](docs/DATA_MODEL.md) | ERD, ledger design, indexing, migrations (54 tables + 10 partitions) |
| [`docs/API_SPEC.md`](docs/API_SPEC.md) | REST + WebSocket contracts, error codes, rate limits |
| [`docs/SECURITY_THREAT_MODEL.md`](docs/SECURITY_THREAT_MODEL.md) | AWS topology, IAM, threats, DR, CI/CD |
| [`docs/DELIVERY_PLAN.md`](docs/DELIVERY_PLAN.md) | Waves, stages, gates, risks, metrics |
| [`docs/STAGE_0_STATUS.md`](docs/STAGE_0_STATUS.md) | Stage 0 verification evidence, defects fixed, known limitations |
| [`docs/STAGE_1_STATUS.md`](docs/STAGE_1_STATUS.md) | Stage 1 — identity, auth, MFA, RBAC — verification evidence and limitations |
| [`docs/STAGE_2_STATUS.md`](docs/STAGE_2_STATUS.md) | Stage 2 — catalog, supply, verification, availability, trust score — evidence and limitations |
| [`docs/STAGE_3_STATUS.md`](docs/STAGE_3_STATUS.md) | Stage 3 — AI intake, safety pipeline, matching — evidence and limitations |
| [`docs/STAGE_4_STATUS.md`](docs/STAGE_4_STATUS.md) | Stage 4 — booking lifecycle — verification evidence and limitations |
| [`docs/STAGE_5_STATUS.md`](docs/STAGE_5_STATUS.md) | Stage 5 — pricing, double-entry ledger, capture, refunds, verified webhook — evidence and open items |
| [`docs/STAGE_6_STATUS.md`](docs/STAGE_6_STATUS.md) | Stage 6 — chat: REST messaging, realtime gateway, replay, de-duplication — evidence and open items |
| [`docs/STAGE_7_STATUS.md`](docs/STAGE_7_STATUS.md) | Stage 7 — audio/video + notifications — not-started statement |
| [`docs/STAGE_8_STATUS.md`](docs/STAGE_8_STATUS.md) | Stage 8 — trust and support — reviews, complaints, refunds, dashboards |
| [`docs/STAGE_9_STATUS.md`](docs/STAGE_9_STATUS.md) | Stage 9 — security, privacy, compliance — consent, audit, retention, CI gates |
| [`docs/STAGE_10_STATUS.md`](docs/STAGE_10_STATUS.md) | Stage 10 — web, SEO, growth — public site, localization, funnels |
| [`docs/STAGE_11_STATUS.md`](docs/STAGE_11_STATUS.md) | Stage 11 — pilot — what must be true before it can start |
| [`docs/STAGE_12_STATUS.md`](docs/STAGE_12_STATUS.md) | Stage 12 — AI guardrails and model governance — enforcement vs provable controls |
| [`docs/STAGE_0_5_ENHANCEMENTS.md`](docs/STAGE_0_5_ENHANCEMENTS.md) | Proposed features that fit Stages 0–5, across web/mobile/watch |
| [`docs/PRD.md`](docs/PRD.md) | Product requirements: personas, journeys, acceptance criteria, NFRs |
| [`docs/UI_UX_SPEC.md`](docs/UI_UX_SPEC.md) | ~80–120 screens, WCAG 2.1 AA, localization, design tokens |
| [`docs/AI_GUARDRAILS.md`](docs/AI_GUARDRAILS.md) | Provider-neutral AI safety policy, PII, injection, tool permissions, self-evaluation |
| [`docs/MODEL_PROVIDER_SECURITY.md`](docs/MODEL_PROVIDER_SECURITY.md) | Per-provider (Claude, OpenAI, Gemini, DeepSeek, …) security, keys, routing, DPAs |
| [`docs/COMPLIANCE_MATRIX.md`](docs/COMPLIANCE_MATRIX.md) | Data protection, subject rights, retention, breach timelines, change control |
| [`docs/MOBILE_WEB_SECURITY.md`](docs/MOBILE_WEB_SECURITY.md) | Client security guardrails (OWASP ASVS / MASVS) for web and mobile |
| [`docs/PENDING_STAGES_PLAN.md`](docs/PENDING_STAGES_PLAN.md) | **The work queue.** Open items in waves, each with its test; what code can close vs what only humans can |

Outstanding: the unit-economics model (Finance) — current rates are illustrative.

---

## How This Is Run

This project is executed by a **26-role AI organisation** defined in
[`docs/AI_ORG_MASTER_TEMPLATE.md`](docs/AI_ORG_MASTER_TEMPLATE.md). It is the operating
system for the build, not a description of it.

```
THE CONTRACT
  AI carries ~80% of the work. The human keeps the ~20% that carries legal,
  financial, and reputational weight: gate go/no-go, anything touching customer
  money, legal sign-off, credential verification, security incident declaration,
  model-provider enablement, design taste, real relationships, kill/pivot calls,
  and changes to the constitution itself.
```

**How a session works.** Part I of that file is injected as the system prompt. Exactly one
role card from Part II is added. You type a short intent — `advance the stage`,
`where are we really`, `verify the gate`, `red team this` — and the role reads its own
state from the repository, works autonomously to its gate, and stops only where a human
decides. You never write a detailed prompt.

**The 26 roles** sit in four councils: Strategy & Direction (orchestrator, strategist,
market researcher, policy analyst, ethicist), Product & Experience (PM, designer, pricing,
localization, data), Engineering & Intelligence (architect, ML lead, backend, client, data,
model/eval, QA, SRE), and Trust, Growth & Customers (security, trust & safety ops, support,
sales, retention, marketing, finance & legal, talent).

**Gates, not dates.** A stage is done when its evidence exists. Any role that reports
"done" without artifacts has failed. Ten hard stops (`S1`–`S10`) cannot be overridden by
schedule pressure — an unbalanced ledger, a model that can reach a price without validation,
an untested emergency path, or an uncleared market all halt the line.

> **Status note.** This directory is not yet under git version control. There is no `.git`,
> so there is no history and no rollback. See `docs/README.md` §Status.

---

## Outstanding Before Launch

Three things can stop this project independently of engineering quality:

- **Competitor gap study** — 30–50 companies. Not done. The FSD says do not invest heavily in development before it. Owner: R03 Market Researcher.
- **Legal review** — India RBI Payment Aggregator rules, Singapore Payment Services Act / MAS, PDPA, DPDP. This is a Week 1 task, not a Week 10 task. If counsel requires a marketplace licence, the payment architecture changes. Owner: R04 Policy Analyst. **Requires counsel.**
- **Liquidity** — enough experts *and* customers in the same category. Wave discipline exists for this reason. Owners: R26 Talent + R22 Sales. **Requires real verification and real relationships.**

Also open: data residency per country (a schema decision, cheap in Week 3, expensive in Week 6), unit economics (current rates are illustrative), and the regulated-profession credential matrix.

Each of these is tracked as `[EXTERNAL]` in
[`docs/PENDING_STAGES_PLAN.md`](docs/PENDING_STAGES_PLAN.md) — code cannot close them.

---

## The One Question

> *"What is the first problem for which people will actually pay to get instant AI + human help?"*

This matters more than the name, the logo, 196 countries, or 50 AI agents.

---

*Source specification: `Global_AI_Expert_Platform_FSD.docx` (repository root). All figures and targets are illustrative pending unit-economics testing and legal review.*
