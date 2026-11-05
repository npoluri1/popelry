# Documentation Index

Derived from `Global_AI_Expert_Platform_FSD.docx` (Parts 1–10).

## Read this first: two kinds of document live here

| Kind | What it is | Who owns it | Changes when |
|---|---|---|---|
| **Engineering docs** | Architecture, contracts, data model, security, stage evidence | Engineering | With the code |
| **Operating system** | How the AI organisation is run — roles, gates, authority, the 80/20 split | Founder | Only by Founder decision |

> ### ⚠ There is exactly ONE operating system: `AI_ORG_MASTER_TEMPLATE.md`
>
> `AI_Product_Operating_System_Template.md` and `popelry_AI_Product_Operating_System.md`
> are **earlier generic drafts** retained for reference only. They are superseded and are
> **not** to be injected into any AI session. If a role card and those drafts disagree,
> `AI_ORG_MASTER_TEMPLATE.md` wins. Having two live constitutions is how an AI organisation
> silently develops two policies — see anti-pattern A20 in that file.

## The operating system

> Loaded automatically by [`../CLAUDE.md`](../CLAUDE.md). The split files below are what an
> AI session actually loads; `AI_ORG_MASTER_TEMPLATE.md` is the complete single-file source.

| Document | Purpose | Read it when |
|---|---|---|
| **[`../CLAUDE.md`](../CLAUDE.md)** | **Entry point.** The contract, session-start procedure, 10 laws, 10 hard stops, human-only decisions, definition of done, where truth lives | **Every session, automatically** |
| [`CONSTITUTION.md`](CONSTITUTION.md) | Part I — end goal, 10 global laws, 80/20 model, lifecycle spine with gates, 10 hard stops, org chart, RACI, Stage Locator. Injected verbatim every session | **Every AI session, always** |
| [`OUTPUT_CONTRACT.md`](OUTPUT_CONTRACT.md) | Part I §I.8 — the fixed response envelope every role must return | **Every AI session** |
| [`roles/`](roles/) | **26 role cards**, one file each (`R01`–`R26`). Each has mandate, authority, 80/20 split, stops, master prompt, output contract, commands | **Exactly one per session** |
| [`ORCHESTRATION_AND_GOVERNANCE.md`](ORCHESTRATION_AND_GOVERNANCE.md) | Part III — orchestration and handoff protocol, compliance/guardrail constitution, provider governance, globalization playbook, 4 reusable templates, 20 anti-patterns, operating rhythm, repo mapping, change control | When coordinating roles or setting up a new project |
| [`AI_ORG_MASTER_TEMPLATE.md`](AI_ORG_MASTER_TEMPLATE.md) | The complete single-file source of all of the above | When you want the whole thing in one read, or to amend it |

### The 26 roles at a glance

| Council | Roles |
|---|---|
| **A · Strategy & Direction** | `R01` Orchestrator · `R02` Strategist · `R03` Market Researcher · `R04` Policy & Regulation Analyst · `R05` Ethicist |
| **B · Product & Experience** | `R06` Product Manager · `R07` Product Designer · `R08` Pricing & Unit Economics · `R09` Localization & Culture · `R10` Data Analyst |
| **C · Engineering & Intelligence** | `R11` Solution Architect · `R12` AI/ML Lead · `R13` Backend Lead · `R14` Client Lead · `R15` Data Platform Lead · `R16` Model & Evaluation · `R17` QA / Verification · `R18` SRE |
| **D · Trust, Growth & Customers** | `R19` Security · `R20` Trust & Safety Ops · `R21` Customer Support · `R22` Sales & Growth · `R23` Customer Success · `R24` Marketing & SEO · `R25` Finance & Legal Ops · `R26` Talent & People Ops |

**Suggested order to bring them online:** `R01` (orchestrator) → `R03` (gap study — blocking) →
`R04` (legal — blocking) → `R06` (PM) → `R17` (QA), then the engineering and growth roles as
the current stage demands. Do not activate all 26 at once.

## The engineering documents

| # | Document | Purpose | Read it when |
|---|---|---|---|
| 0 | **`MASTER_PLAN.md`** | Concept, tech stack, architecture, end-to-end flows, waves, stages | **Start here** |
| 1 | `DATA_MODEL.md` | ERD, ledger design, indexing, migrations (54 tables + 10 partitions) | Stage 0 / before schema work |
| 2 | `API_SPEC.md` | All REST + WebSocket contracts, error codes, rate limits, idempotency | Stage 0 / before any endpoint |
| 3 | `SECURITY_THREAT_MODEL.md` | AWS topology, IAM, encryption, STRIDE threats, DR, CI/CD | Stage 0, and before every deploy |
| 4 | `DELIVERY_PLAN.md` | Waves, 12 stages with gates, risks, metrics, critical path | Planning and tracking |
| 5 | `STAGE_0_STATUS.md` | Stage 0 verification evidence, defects fixed, known limitations | **When asking "is Stage 0 done"** |
| 6 | `STAGE_1_STATUS.md` | Stage 1 identity/auth/MFA verification, defects fixed, known limitations | **When asking "is Stage 1 done"** |
| 7 | `STAGE_2_STATUS.md` | Stage 2 catalogue/expert-supply verification, defects fixed, known limitations | **When asking "is Stage 2 done"** |
| 8 | `STAGE_3_STATUS.md` | Stage 3 intake/matching verification, the emergency halt, defects fixed, known limitations | **When asking "is Stage 3 done"** |
| 9 | `STAGE_4_STATUS.md` | Stage 4 booking verification: state machine, idempotency, metering, audit | **When asking "is Stage 4 done"** |
| 10 | `STAGE_5_STATUS.md` | Stage 5 payments/ledger verification: pricing, double-entry, capture, refunds, verified webhook | **When asking "is Stage 5 done"** |
| 11 | `STAGE_6_STATUS.md` | Stage 6 chat verification: REST messaging, realtime gateway, replay, de-duplication | **When asking "is Stage 6 done"** |
| 12 | `STAGE_7_STATUS.md` | Stage 7 audio/video + notifications: not started | **When asking "is Stage 7 done"** |
| 13 | `STAGE_8_STATUS.md` | Stage 8 trust/support: reviews, complaints, refunds, dashboards | **When asking "is Stage 8 done"** |
| 14 | `STAGE_9_STATUS.md` | Stage 9 security/privacy/compliance: consent, audit, retention, CI gates | **When asking "is Stage 9 done"** |
| 15 | `STAGE_10_STATUS.md` | Stage 10 web/SEO/growth: public site, localization, funnels | **When asking "is Stage 10 done"** |
| 16 | `STAGE_11_STATUS.md` | Stage 11 pilot: what must be true before it can start | **When asking "is Stage 11 done"** |
| 17 | `STAGE_12_STATUS.md` | Stage 12 AI guardrails/model governance: enforcement vs provable controls | **When asking "is Stage 12 done"** |
| 18 | `PRD.md` | Customer/expert/admin requirements + acceptance criteria | Stage 0 / before any feature |
| 19 | `UI_UX_SPEC.md` | ~80–120 screens across Web, Android, iOS, Admin; WCAG 2.1 AA; i18n | Stage 0 / before any screen |
| 20 | `AI_GUARDRAILS.md` | Provider-neutral AI safety, PII, injection, tools, RAG, self-evaluation | **Before any AI-facing change** |
| 21 | `MODEL_PROVIDER_SECURITY.md` | Per-provider (Claude/OpenAI/Gemini/DeepSeek/…) security, keys, routing, DPAs | Before enabling a provider |
| 22 | `COMPLIANCE_MATRIX.md` | Data protection, subject rights, retention, breach timelines, change control | Before any launch or new market |
| 23 | `MOBILE_WEB_SECURITY.md` | Client security guardrails (OWASP ASVS / MASVS) for web + mobile | Before any client release |
| 24 | `STAGE_0_5_ENHANCEMENTS.md` | Proposed features that fit the built Stages 0–5, with acceptance criteria and client surfaces | When planning depth work on the built stages |
| 25 | `WATCH_CLIENT_PARITY.md` | How the same features reach watchOS / Wear OS, and the hardware caveat | Before promising a watch surface |
| 26 | `PENDING_STAGES_PLAN.md` | **The actual work queue.** Cross-cutting items in waves, then breadth per stage (Stage 7 done; Wave D next), each with its test. Separates what code can close from what only humans can (ledger review, pen test, DPAs, legal, liquidity) | **Before starting any work.** This is the "what next" file |
| 27 | `AI_Product_Operating_System_Template.md` | ⚠️ **Superseded generic draft.** Reference only — do not inject | Only to see what was considered |
| 28 | `popelry_AI_Product_Operating_System.md` | ⚠️ **Superseded generic draft.** Reference only — do not inject | Only to see what was considered |
| 29 | `INCIDENT_RESPONSE.md` | Runbooks: breach, DSAR misuse, wrong emergency number, payment/webhook, guardrail bypass, DoS, exposed secrets — with severity, escalation and the 72-hour close-out | **During any incident**, and for the on-call rota |
| 30 | `EMERGENCY_NUMBERS.md` | The maintained per-country emergency-number source the backend validates `country_config` against (E5) | When a number changes, or before a new market launches |
| 31 | `MODEL_CARDS.md` | Versioned model cards: capability, limits, safety, residency, evaluation per enabled provider (G6) | Before enabling or changing a model provider |
| 32 | `PROVIDER_GOVERNANCE.md` | Provider register: DPA, residency, DPIA, model card, review dates (G7) | Before enabling a provider; at every governance review |
| 33 | `ADMIN_PORTAL.md` | How `apps/admin` signs an operator in: the four cookies, the role allow-list, how to grant the first ADMIN, the `ADMIN_DEV_TOKEN` preview seam (S11) | When granting access, debugging console sign-in, or wiring OIDC |
| 34 | `STAGE_13_STATUS.md` | Stage 13 customer decision surfaces: clarification loop, shortlist & compare, expert profile, directory filters | **When asking "is Stage 13 done"** |
| 35 | `STAGE_14_STATUS.md` | Stage 14 continuity (case threads) and the Demand Radar — including why the recruitment shortlist it feeds cannot be produced yet | **When asking "is Stage 14 done"** |
| 36 | `STAGE_15_STATUS.md` | Stage 15 client stores → server tables: **not started**, and the five decisions that have to be answered first | **When asking "is Stage 15 done"** |
| 37 | `business-ideas/README.md` | The 215,600-row Global Ideas Atlas (`.docx` + `.xlsx`) consolidated into reviewable artifacts, with what it does not prove | **Before quoting any number from that atlas** |

**Every stage from 0 to 12 has a status document, and the open work has a queue.**
Each status doc states a verdict, the evidence, and an explicit open-items list, so
"is Stage N done" has one place to look and the answer is allowed to be no.
Partial stages (6, 7, 8, 9, 10, 12) say which half is real and which is not.
`PENDING_STAGES_PLAN.md` is where you look to find out **what to build next**.

**Stages 13–15 are post-plan.** `DELIVERY_PLAN.md` §3 ends at Stage 12; the numbering continues
because the code already cites it — `apps/web/src/app/globals.css` marks the Stage 13 and Stage 14
sections, and `lib/shortlist.ts` names Stage 15 as the decision that moves a shortlist to a server
table. They are recorded in `STAGE_13/14/15_STATUS.md` so those citations resolve, and they are
**not** part of the 12-week plan or its gates.

---

## The five engineering documents (FSD §10.7)

The FSD is explicit: **do not start coding straight from it.** All five are complete,
and the Stage 0 Exit B gaps (PRD, UI/UX) plus the AI guardrail/compliance set now exist.

```
[✅] MASTER_PLAN          architecture, stack, flows, waves, stages
[✅] DATA_MODEL           tables, fields, indexes, ledger, audit
[✅] API_SPEC             endpoints, contracts, auth, error codes
[✅] SECURITY_THREAT_MODEL  AWS, IAM, encryption, threats, DR, CI/CD
[✅] DELIVERY_PLAN        stages, gates, risks, metrics  (+ Stage 12 guardrails)
[✅] PRD                  requirements + acceptance criteria
[✅] UI_UX_SPEC           screens, WCAG 2.1 AA, i18n
[✅] AI_GUARDRAILS        provider-neutral AI safety policy
[✅] MODEL_PROVIDER_SECURITY  per-provider security & governance
[✅] COMPLIANCE_MATRIX    data protection, retention, breach, change control
[✅] MOBILE_WEB_SECURITY  OWASP ASVS / MASVS client guardrails
[ ] Unit-economics model  ← remaining gap (Finance, not engineering)
```

---

## Reading order

| Audience | Order |
|---|---|
| **Any AI session** | `AI_ORG_MASTER_TEMPLATE.md` Part I → exactly one role card from Part II → one command |
| **Engineering** | MASTER_PLAN → DATA_MODEL → API_SPEC → SECURITY_THREAT_MODEL → DELIVERY_PLAN → PENDING_STAGES_PLAN |
| **Product** | AI_ORG_MASTER_TEMPLATE (R06 Product Manager card) → MASTER_PLAN → DELIVERY_PLAN → PRD |
| **Design** | MASTER_PLAN → UI_UX_SPEC → AI_ORG_MASTER_TEMPLATE (R07 Designer card) |
| **Leadership** | MASTER_PLAN §1, §8 → DELIVERY_PLAN §6, §7, §10 → AI_ORG_MASTER_TEMPLATE §III.10 |
| **Security review** | SECURITY_THREAT_MODEL in full, then MASTER_PLAN §10, then AI_ORG_MASTER_TEMPLATE §III.2 |
| **Non-engineering work** (legal, market, unit economics, supply) | AI_ORG_MASTER_TEMPLATE §I.5 "three blockers" → PENDING_STAGES_PLAN `[EXTERNAL]` list |

### Non-engineering work is not optional

Three things can kill this project on their own, and **no amount of engineering progress
substitutes for any of them.** They are tracked in `PENDING_STAGES_PLAN.md` as `[EXTERNAL]`:

```
1. Competitor gap study (30–50 companies)  — blocks heavy dev investment
2. Legal: payment licensing (India RBI PA, Singapore PSA/MAS), privacy (DPDP, PDPA),
   data residency                                          — blocks launch
3. Liquidity: verified experts AND paying customers in the same category and city
                                                        — blocks every wave
```

The AI organisation in `AI_ORG_MASTER_TEMPLATE.md` assigns an owner to each
(R03 Market Researcher, R04 Policy Analyst, R26 Talent + R22 Sales) — but the decisions
themselves are `[HUMAN]` and require counsel, real verification, and real relationships.

---

## Non-negotiables (from the FSD)

Repeated here because they are the constraints most likely to be eroded under delivery pressure.
These are the same ten laws as `AI_ORG_MASTER_TEMPLATE.md` §I.3, where each has its
enforcement mechanism and its human veto.

1. **Server decides, client requests.** Booking states, prices, durations, refund amounts — all server-authoritative.
2. **The ledger is the source of truth.** Balances derive from double-entry, never from UI transaction sums.
3. **Idempotency on every money path.** A retried request never double-charges.
4. **LLM suggests, server decides.** Model output is a proposal, re-validated before use.
5. **AI never has unrestricted access.** No payments, no ledger, no identity documents.
6. **AI is always labelled.** Never presented as human professional advice.
7. **Emergencies route out.** The platform does not impersonate emergency services.
8. **Paid placement never overrides safety or qualification.** Promotion is a separate visible signal.
9. **Categories and prices are configuration, never code.**
10. **Financial and audit records are append-only.** Corrections are reversing entries.

---

## Running the suites

| Suite | Command | Needs |
|---|---|---|
| Everything that needs no database | `make test` | — |
| Web · admin · mobile-rn | `make lint && make typecheck` | Node |
| AI platform | `make test-ai` | Python (`uv`) |
| Backend | `make test-backend` | **JDK 21, a `popelry_test` database, and `SPRING_DATASOURCE_PASSWORD` in the environment** |
| Backend, no local setup | `make test-backend-docker` | Docker only |

**The backend trap, so it is not mistaken for a bug.** `make up` creates the `popelry` database;
the suite runs against `popelry_test`, and the test profile's hardcoded password
(`application.yml:327`) matches neither. So a bare `mvn test` fails with
`password authentication failed for user "popelry"` — which reads as a broken suite rather than a
missing database. `make test-backend` now refuses up front and says so instead of surfacing Spring's
error. To run it locally:

```bash
createdb popelry_test                    # once
export SPRING_DATASOURCE_PASSWORD=...    # the password your local Postgres actually uses
make test-backend
```

Or skip all of it with `make test-backend-docker`, which creates the database, injects the
credentials and runs Maven in a container.

**On Windows:** `make` from GnuWin32 executes recipes through `cmd.exe`, where the POSIX syntax this
Makefile and `scripts/test-backend.sh` already use (`until … do`, `[ -z … ]`, `$$(…)`) will not run.
Use Git Bash or WSL, or invoke the package scripts directly.

---

## Status

Full verification evidence, defect list and known limitations:
[`STAGE_0_STATUS.md`](STAGE_0_STATUS.md).

| Item | Status |
|---|---|
| FSD parsed and mapped | ✅ Complete |
| Stage 1 — identity and core actors | ✅ Complete and verified ([`STAGE_1_STATUS.md`](STAGE_1_STATUS.md)) |
| Stage 2 — catalog and expert supply | ✅ Complete and verified ([`STAGE_2_STATUS.md`](STAGE_2_STATUS.md)) |
| Stage 3 — AI intake and matching | ✅ Complete and verified for text; photo/voice not wired ([`STAGE_3_STATUS.md`](STAGE_3_STATUS.md)) |
| Stage 4 — booking lifecycle | ✅ Complete and verified ([`STAGE_4_STATUS.md`](STAGE_4_STATUS.md)) |
| Stage 5 — payments and ledger | ✅ Engineering gate met; independent ledger review + provider SDK adapters open ([`STAGE_5_STATUS.md`](STAGE_5_STATUS.md)) |
| Stage 6 — chat | 🟡 REST messaging + realtime delivery/replay verified; durable store, attachments, clients open ([`STAGE_6_STATUS.md`](STAGE_6_STATUS.md)) |
| Stage 7 — audio/video + notifications | 🟡 Engineering paths built and tested; provider selection, DPA and credentials not made ([`STAGE_7_STATUS.md`](STAGE_7_STATUS.md)) |
| Stage 8 — trust & support | 🟡 Reviews + complaints + refunds + admin console built and tested ([`STAGE_8_STATUS.md`](STAGE_8_STATUS.md)) |
| Stage 9 — security, privacy, compliance | ✅ Retention jobs, subject-rights tooling and audit enforced in the database; CI security gates and pen test open ([`STAGE_9_STATUS.md`](STAGE_9_STATUS.md)) |
| Stage 10 — web, SEO, growth | ✅ Public site builds green with localized SEO pages, country landings, funnels and localized error copy ([`STAGE_10_STATUS.md`](STAGE_10_STATUS.md)) |
| Stage 11 — pilot | ⬜ Not startable — depends on payments, calls and legal ([`STAGE_11_STATUS.md`](STAGE_11_STATUS.md)) |
| Stage 12 — AI guardrails & model governance | 🟡 Enforcement exists; provider DPAs and the red-team pass remain open ([`STAGE_12_STATUS.md`](STAGE_12_STATUS.md)) |
| Stage 13 — customer decision surfaces (post-plan) | 🟡 Built and tested on both clients; directory filters still on seed data ([`STAGE_13_STATUS.md`](STAGE_13_STATUS.md)) |
| Stage 14 — continuity + Demand Radar (post-plan) | 🟡 Built and tested on both clients; the recruitment loop it feeds needs Stage 15 ([`STAGE_14_STATUS.md`](STAGE_14_STATUS.md)) |
| Stage 15 — client stores → server tables (post-plan) | ⬜ Not started ([`STAGE_15_STATUS.md`](STAGE_15_STATUS.md)) |
| Global Ideas Atlas consolidation | ✅ 215,600 rows reduced to reviewable artifacts, both sources reconciled ([`business-ideas/README.md`](business-ideas/README.md)) |
| Architecture and tech stack | ✅ Documented |
| End-to-end flows | ✅ 6 flows diagrammed |
| Waves and stages | ✅ 3 waves, 12 stages, gates defined |
| Data model | ✅ 54 tables + 10 partitions, ledger, indexing |
| API surface | ✅ REST + WS, error catalogue, rate limits |
| Security and threat model | ✅ 60+ threats with controls |
| Delivery plan | ✅ gates, risks, metrics, critical path |
| PRD | ✅ Complete |
| UI/UX spec | ✅ Complete |
| AI guardrails & provider security | ✅ Complete |
| Compliance matrix | ✅ Complete |
| Mobile/web client security | ✅ Complete |
| Code scaffold | ✅ Backend, AI platform, web, admin, Flutter, React Native |
| End-to-end smoke test | ✅ 12 assertions, `make smoke` |
| Mobile clients | ✅ Flutter source complete; React Native bundles and runs |
| AI organisation | ✅ 26 role cards, gates, 80/20 split, hard stops ([`AI_ORG_MASTER_TEMPLATE.md`](AI_ORG_MASTER_TEMPLATE.md)) |
| Work queue | ✅ Sequenced with tests, code-closeable vs human-only ([`PENDING_STAGES_PLAN.md`](PENDING_STAGES_PLAN.md)) |
| Competitor gap study (30–50 companies) | ⬜ Outstanding — **blocks heavy dev investment** |
| Legal review (India PA, Singapore PSA, PDPA, DPDP) | ⬜ Outstanding — **blocks launch** |
| Unit economics | ⬜ Outstanding — illustrative rates only |
| Git version control | ✅ Repository on `main` with `origin` set, `.gitignore` + `.gitleaks.toml` in place. **No CI trigger configured yet**, so "verified" below means run locally |
| Root-level JVM crash logs | ✅ `hs_err_pid*.log` deleted and already covered by `.gitignore` |

---

*All figures, pricing and targets trace to the FSD and are illustrative pending unit-economics testing and legal review.*
