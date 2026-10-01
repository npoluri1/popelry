# Delivery Plan — Waves, Stages & Gates

> Source: FSD §5.3–5.14, §10.1–10.6. Execution order, gates, owners, and the parallel workstreams that do not block engineering.

---

## 1. Delivery Principles

| Principle | Why |
|---|---|
| **Liquidity before breadth** | A marketplace needs experts *and* customers in the same category. Five categories with no supply in three of them is worse than two working ones. |
| **Gates, not dates** | A stage is done when its exit criteria pass, not when the week ends. Dates slip; gates hold. |
| **Waves, not a big launch** | Wave 1 needs no field network. Wave 2 introduces location. Each wave is a separate proof. |
| **No premature scale** | Modular monolith, SQS, pgvector. Extraction paths exist; extraction is not automatic. |
| **The ledger is not deferrable** | Retrofitting double-entry onto live transactions is the most expensive mistake available in this build. Build it in Stage 5. |
| **Security is a stage, not a phase** | Threat modelling from Stage 0. Pen test before launch, not after. |

---

## 2. Category Waves

| Wave | Categories | Rationale | Supply model | Gate to next wave |
|---|---|---|---|---|
| **Wave 1** | AI & Technology; Career & Education | No physical-service network. Pure expert supply, remote delivery. Matches the founder's technical background. | Individual experts | ≥ 20 paid consultations/week, repeat rate > 20% |
| **Wave 2** | Home Services; Auto | Introduces location-aware matching, the provider layer, dispatch, and on-site execution | Individual providers + businesses | Provider utilization > 40%, dispute rate < 5% |
| **Wave 3** | Fashion & Interior | Design-led categories, higher ticket, strong repeat potential | Businesses | Repeat rate > 25%, NPS > 40 |

### Wave 1 category detail
| Category | Services | Notes |
|---|---|---|
| **AI & Technology** | AI/ML engineering, Python, Java, web development, automation, cloud, DevOps, cybersecurity, data/analytics | Fits the technical background; easiest expert supply to recruit first |
| **Career & Education** | Career guidance, resume review, interview prep, coding tutoring, language tutoring, study guidance, professional skills | Large addressable base, naturally repeat — best retention test |
| **Home Services** | Electrician, plumbing, AC, appliance repair, cleaning, interior, moving | Large but crowded. Compete on AI-first diagnosis, not on supply |
| **Auto** | Car, bike, EV, diagnostics, maintenance, used-car inspection | Location-based; strong AI→technician chain |
| **Fashion & Interior** | Styling, personal shopping, wedding styling, interior design, furniture planning | Later wave; higher ticket |

---

## 3. Engineering Stages (12 weeks)

### Stage 0 — Foundation · Week 1
| Deliverable | Owner |
|---|---|
| PRD with acceptance criteria | Product |
| UI/UX specification (~80–120 screens) | Design |
| Database ERD | Backend + DBA |
| API contract (OpenAPI) | Backend |
| Architecture + threat model | Architecture + Security |
| Unit-economics model v1 | Finance |

**Exit gate:** all five engineering documents signed off. No code written before this.
> FSD §10.7 is explicit: *do not start coding straight from the FSD.*

---

### Stage 1 — Identity & Core Actors · Week 2
| Deliverable |
|---|
| OAuth2/OIDC auth, JWT + refresh rotation, reuse detection |
| OTP (India +91, Singapore +65), Google, Apple sign-in |
| MFA (TOTP + WebAuthn) for expert/admin roles |
| Country, language, city selection at registration |
| RBAC: 9 roles, `COUNTRY_ADMIN` scoping |
| Customer, Expert, Admin base modules |

**Exit gate:** register → verify → login → MFA → role-scoped access. Cross-user access returns 403.

---

### Stage 2 — Catalog & Supply · Week 3
| Deliverable |
|---|
| Category/Subcategory/Service/Skill tables + admin CRUD |
| `translations` key store, fallback chain `te → en` |
| `country_config` driven locale, currency, payment provider |
| Expert profile, documents, verification workflow |
| Availability model + `AVAILABLE_NOW` cache |
| Trust score components |

**Exit gate:** a verified expert publishes a complete profile with skills, languages, prices and slots — and a category is added via admin with no code change.

---

### Stage 3 — AI Intake & Matching · Week 4
| Deliverable |
|---|
| AI Gateway + FastAPI orchestrator, provider abstraction |
| Intake agent: text, voice, image, video, document |
| Safety pipeline: PII, safety classification, injection detection, output validation |
| Skills graph + matching engine with explainable weights |
| Clarification loop (≤ 3 questions) |
| AI observability: prompt version, model, tokens, cost, latency |
| `ai_actions` tool-permission audit |

**Exit gate:** a free-text request in Telugu and a photo of a noisy engine both return a ranked, explained expert list. `422 EMERGENCY_DETECTED` fires correctly on "my house is on fire".

---

### Stage 4 — Booking · Week 5
| Deliverable |
|---|
| Booking state machine, server-enforced, explicit allow-map |
| Consultation lifecycle, `started_at_server` |
| Idempotent booking creation |
| Slot conflict handling |
| Push notification templates |

**Exit gate:** full state path `CREATED → PENDING_PAYMENT → PAID → CONFIRMED → IN_PROGRESS → COMPLETED`. Illegal transitions rejected server-side.

---

### Stage 5 — Payments · Week 6
| Deliverable |
|---|
| Razorpay (IN) + Stripe (SG), tokenized, no raw card data |
| Idempotency keys enforced on all money endpoints |
| Pricing engine (config-driven, never hard-coded) |
| Commission engine |
| **Double-entry ledger** with balanced-sum constraint |
| Refund state machine, admin approval, reversing entries |
| Webhook signature verification + dead-letter queue |

**Exit gate:** idempotent charge (retry never double-charges), balanced ledger, refund posts reversing entries. **Independent review of the ledger before proceeding.**

---

### Stage 6 — Chat · Week 7
| Deliverable |
|---|
| WebSocket conversation service, presence, typing |
| Attachments via S3 presigned URLs + moderation |
| Reconnect with replay from last sequence |
| At-least-once delivery with client de-duplication |
| Off-platform contact detection + warning |

**Exit gate:** real-time delivery holds through a network drop. Kill the app mid-conversation and reconnect without message loss.

---

### Stage 7 — Audio / Video + Notifications · Week 8
| Deliverable |
|---|
| WebRTC provider integration, short-lived call tokens |
| Call signaling over WebSocket |
| **Server-side metering** — client timer is display-only |
| FCM + APNs, all notification templates
| SMS/WhatsApp where lawful and commercially appropriate |

**Exit gate:** end-to-end video call completes, and the billed duration matches server timestamps to the second under deliberate client tampering.

---

### Stage 8 — Trust & Support · Week 9
| Deliverable |
|---|
| Reviews (5 dimensions) with anti-gaming rules |
| Complaints with severity levels, auto-escalation on CRITICAL |
| Refund flows end to end from the customer side |
| Technical dashboard, business dashboard
+ Support agent tooling

**Exit gate:** self-review, duplicate review and review-after-refund are all blocked. A CRITICAL complaint auto-suspends and pages on-call.

---

### Stage 9 — Security, Privacy, Compliance · Week 10
| Deliverable |
|---|
| Full CI security gates live and blocking |
| Consent store operational, retention jobs running |
| PDPA / DPDP controls implemented |
| Audit logging complete and verified append-only |
| Incident response runbooks written |
| Penetration test scheduled
| Emergency routing verified per country |

**Exit gate:** zero high-severity findings. RDS-public-access check blocks the pipeline. Legal sign-off on payment flow and residency.

---

### Stage 10 — Web, SEO & Growth · Week 11
| Deliverable |
|---|
| Public site: home, categories, experts, how-it-works, pricing |
| Country + language landing pages |
| Localized SEO pages ("AI Experts in Singapore", "Python Experts in Bangalore") |
| Expert signup + business signup funnels
| Referral programme

**Exit gate:** localized pages indexed with genuinely useful content. No auto-generated thin pages.

> SEO is a stated reason for using Next.js instead of Flutter Web. This stage is why.

---

### Stage 11 — Pilot · Week 12
| Deliverable |
|---|
| Expert recruitment: 20–50 India, 10–20 Singapore |
| 100–300 real users |
| Real payment rails, real payouts |
+ Live monitoring, daily metric review

**Exit gate:** **the first real paid consultation completes end to end** — intake, match, call, server-timed billing, ledger posting, payout. Nothing else counts.

---

### Stage 12 — AI Guardrails, Responsible AI & Model Governance · after pilot

Added because the AI layer's policy (`AI_GUARDRAILS.md`) and the per-provider rules
(`MODEL_PROVIDER_SECURITY.md`) need their own exit gate. Much of the enforcement
already exists (the safety pipeline, the tool allowlist, output re-validation); this
stage closes the gaps and makes the controls provable.

| Deliverable |
|---|
| Every §1 prohibition in `AI_GUARDRAILS.md` has a **blocking** test |
| PII redaction extended: API keys, tokens, passwords, full addresses (in and out) |
| Prompt-injection detection exercised against a maintained attack corpus |
| Rationale/model card per enabled provider, stored and versioned |
| Provider governance: DPA, residency decision, DPIA entry, sub-processor register entry for every enabled provider |
| Self-evaluation gate wired where AI output reaches a user |
| Guardrail coverage reported on the AI observability dashboard |
| Red-team pass on the intake and tool-authorization paths |

**Exit gate:** a red-team pass finds no guardrail bypass that reaches a tool, a price,
or a booking; every enabled provider has a signed DPA and a recorded residency
decision; PII redaction is verified in both directions.

> Stage 9 audits the platform's compliance; Stage 12 audits the *model layer's* policy
> and its providers. They are separate gates because they fail differently.

---

## 4. Post-MVP Roadmap

| Version | Capability | Entry gate | Scope |
|---|---|---|---|
| **1.5** | Apple Watch (SwiftUI) + Wear OS (Compose) | MVP validated, repeat usage proven | Voice "Ask Expert", experts available now, upcoming consultation, complications |
| **V2** | Multilingual AI — en ↔ hi ↔ te ↔ ta ↔ kn ↔ ml ↔ bn ↔ mr | Moderation + translation quality validated | Cross-language customer ↔ expert |
| **V3** | Photo / video understanding | Moderation pipeline mature | Diagnostic photo/video intake |
| **V4** | AI agents (Career, Home, Auto, Business) | Tool-permission framework proven | AI-to-human handoff |
| **V5** | Project hiring | Escrow + commission proven | Multi-expert teams, project commission |
| **V6** | Local services | Wave 2 live | Provider layer, dispatch, warranty |
| **V7** | Business / SMB | Provider layer stable | Company accounts, employee booking, reporting |
| **V8** | UAE → UK → AU → US → EU | Per-country legal + payment cleared | `country_config` row + catalog |

**Do not start with the watch.** It is a distribution channel, not a business. Watches consume two additional platform teams' effort (Swift and Kotlin ecosystems) before a single new category is live.

---

## 5. Parallel Non-Engineering Workstreams

These do not block engineering, and delaying them blocks launch.

| Workstream | Owner | Window | Critical output |
|---|---|---|---|
| Competitor gap study | Product | Weeks 1–3 | 30–50 companies analysed. **Blocks heavy dev investment** (FSD §4.4) |
| Customer validation | Product | Weeks 1–4 | Interviews across all 3 verticals; willingness to pay |
| Expert recruitment | Operations | Weeks 2–11 | 20–50 IN, 10–20 SG verified experts |
| Unit economics | Finance | Weeks 1–4 | Real rates replacing the illustrative ₹20/min, S$0.50/min |
| Legal — payments | Legal | Weeks 1–6 | India PA + Singapore PSA/MAS position |
| Legal — privacy | Legal | Weeks 1–8 | PDPA + DPDP review, DPO appointed |
| Regulated professions | Compliance | Weeks 2–5 | Credential matrix per jurisdiction |
| Brand | Marketing | Weeks 2–6 | Name independent of any single category |
| Data residency | Legal + Arch | Weeks 1–3 | Per-country decision |
| Incident runbooks | Security | Weeks 6–10 | Notification timelines per regime |

---

## 6. Success Metrics

### MVP gates (FSD §10.1)
| Area | Metric | Target |
|---|---|---|
| Customer | Activation rate | Baseline in Week 12, improve after |
| Marketplace | Expert availability | ≥ 60% of listed experts available in peak hours |
| Conversion | AI → paid consultation | ≥ 8% |
| Economics | Revenue per customer | Positive contribution margin |
| Retention | 30-day repeat rate | ≥ 25% |
| Supply | Expert utilization | ≥ 30% |

**Do not obsess over downloads.** The MVP success definition is 100 experts and 1,000 customers willing to pay for an AI-selected expert.

### Tracking cadence
| Metric | Cadence | Owner |
|---|---|---|
| Technical (latency, errors, AI cost) | Continuous + daily | Engineering |
| Business (activation, conversion, revenue) | Daily during pilot | Product |
| AI quality (intake accuracy, match acceptance, safety flags) | Weekly | AI Engineering |
| Trust (rating, complaints, refund rate) | Weekly | Operations |
| Unit economics (CAC, LTV, margin) | Weekly | Finance |

---

## 7. Risk Register

| # | Risk | Likelihood | Impact | Mitigation |
|---|---|---|---|---|
| R1 | Competitor gap study never happens, so we build the wrong thing | Medium | **Critical** | Hard gate before heavy dev investment. Weeks 1–3, parallel |
| R2 | Liquidity failure — experts sign up, customers do not | **High** | **Critical** | Wave discipline. Measure activation and repeat, not signups |
| R3 | Payment licensing blocks launch | Medium | **Critical** | Counsel from Week 1, not Week 11. Fallback: launch on one market's compliant rail |
| R4 | LLM cost per consultation exceeds revenue | Medium | High | Per-user quotas, token ceilings, caching, smaller models for classification. Track cost per consultation from Stage 3 |
| R5 | Voice/video quality fails in India networks | Medium | High | Managed provider, adaptive bitrate, chat as a first-class fallback. Pilot on real Indian networks early |
| R6 | Expert supply in Home/Auto is too thin to launch Wave 2 | High | Medium | Start fewer cities. Hyderabad first, not five |
| R7 | Scope creep from "AI agents marketplace" | **High** | High | §10.4 is binding. AI agents are V4, not MVP |
| R8 | Data residency forces a late re-architecture | Medium | **Critical** | Decide per country by Week 3, while the schema is still cheap to change |
| R9 | Double-entry ledger slips, becomes a retrofit | Medium | **Critical** | Built in Stage 5 with independent review. Not optional, not later |
| R10 | Safety failure — the platform is treated as an emergency or medical authority | Medium | **Critical** | Emergency detection tested in every stage. Mandatory AI disclosure. Regulated-domain gating |
| R11 | Expert verification fraud | Medium | High | Verification workflow with expiry. `403 EXPERT_NOT_VERIFIED` server-side |
| R12 | Pilot demand is real but unit economics are negative | Medium | High | Test willingness to pay in Weeks 1–4, before the pilot. Do not discover this in Week 12 |

---

## 8. Definition of Done

A stage is complete only when all of the following hold:

- [ ] Exit gate criteria pass
- [ ] Unit + integration tests written and passing
- [ ] Lint, SAST, secrets scan, dependency scan, container scan all clean
- [ ] Audit logging written for every new sensitive operation
- [ ] Authorization checked on every new endpoint — resource-level, not role-only
- [ ] Idempotency on every new money-touching endpoint
- [ ] No PII in logs
- [ ] Guardrails updated (`AI_GUARDRAILS.md`): no new model behaviour without a blocking test
- [ ] No new provider enabled without a DPA, residency decision and register entry (`MODEL_PROVIDER_SECURITY.md` §7)
- [ ] Metrics and traces instrumented
- [ ] Runbook updated if operational behaviour changed
- [ ] Documentation updated (`API_SPEC.md`, `DATA_MODEL.md`)
- [ ] Code reviewed by someone other than the author
- [ ] Rollback path documented

---

## 9. Critical Path

```
Week 1   Stage 0 foundation  ──┐
                               │
Week 2   Stage 1 identity     ──┤
Week 3   Stage 2 catalog      ──┤  Sequential — each stage
Week 4   Stage 3 AI           ──┤  depends on the prior
Week 5   Stage 4 booking      ──┤  one being stable.
Week 6   Stage 5 payments     ──┤
Week 7   Stage 6 chat         ──┤
Week 8   Stage 7 audio/video  ──┤
Week 9   Stage 8 trust        ──┤
Week 10  Stage 9 security     ──┤
Week 11  Stage 10 web/SEO     ──┤
Week 12  Stage 11 pilot       ──┤
After    Stage 12 guardrails  ──┘

Parallel from day 1:
  Competitor study · Customer validation · Expert recruitment
  Legal (payments + privacy) · Unit economics · Brand
```

**The critical path is engineering, but three parallel workstreams can kill the project on their own:** the competitor study (R1), legal/payment clearance (R3), and liquidity (R2). None of them wait for engineering, and none of them can be compressed later.

---

## 10. The One Question That Matters

> *"What is the first problem for which people will actually pay to get instant AI + human help?"*

This matters more than the name, the logo, 196 countries, or 50 AI agents. Stage 0 and the competitor study exist to answer it. Everything downstream is execution.

---

*Traceable to FSD §5.3–5.14, §10.1–10.7. Targets are illustrative pending pilot measurement and unit-economics validation.*
