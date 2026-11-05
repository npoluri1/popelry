# Pending Stages Plan — Stages 3 → 12

> Working backlog for closing out the items the status docs list as open, in the order they
> will be implemented. Each item is written to be independently deliverable and independently
> testable. Status docs are updated as items land.

This plan is deliberately *not* "finish every stage". Several open items are vendor decisions,
legal sign-off, or operations, and cannot be closed by writing code. Those are marked
**[EXTERNAL]** and are listed so the engineering backlog is not mistaken for the whole gap.

> **Where the queue actually stands (2026-10-05).** Waves A–G are closed except for the items each
> wave names, and the [progress log](#progress-log) records what landed. The live engineering queue
> is no longer in this file's waves — it is **Stage 15** (`STAGE_15_STATUS.md`), plus whatever the
> `[EXTERNAL]` list needs a human for. Read this file for the *evidence* of what closed; read
> `MASTER_PLAN.md` §8.5 for what comes next.

---

## How this is sequenced

1. **Cross-cutting controls first.** Rate limiting, service identity and internal-endpoint auth
   are referenced by three stages each (3, 6, 9) and are prerequisites for exposing anything.
2. **Then breadth by stage order (6 → 12).** Each stage's remaining work is closed before the
   next, because later stages assume earlier ones (chat before calls, calls before pilot,
   dashboards before any of it is observable).
3. **Every item ships with its test.** "Verified" in the status docs means a suite was run, not
   that the code reads correctly. That standard is kept.
4. **External items are flagged, not silently skipped.**

---

## Wave A — Cross-cutting controls

| ID | Item | Stage | Acceptance test |
|---|---|---|---|
| A1 | Per-IP / per-user rate limiting on `POST /v1/intake` | 3, 9 | 429 `RATE_LIMITED` after the configured limit; fails open with a loud log when Redis is down |
| A2 | Rate limiting on `POST /v1/bookings` and chat send | 5, 6, 9 | Same, `booking-per-hour` config honoured |
| A3 | Service-to-service auth on `/internal/**` (signed service token, replacing the network-only boundary) | 9 | A request without a valid service token is refused; the AI platform's existing internal key is accepted |
| A4 ✅ | Typing-frame throttle on the realtime gateway | 6 | A client flooding `typing` frames is throttled, peers unaffected |

## Wave B — Stage 6: Chat completion

| ID | Item | Acceptance test |
|---|---|---|
| B1 ✅ | Durable `ConversationStore` — HTTP-backed, plus the backend internal read/append endpoints it needs | Gateway survives a restart with messages intact; replay matches the REST contract |
| B2 ✅ | Attachments: presigned-URL endpoint + moderation step | Upload→presign→moderate→attach flow, `moderation_status` transitions asserted |
| B3 ✅ | Presence snapshot query | A client joining learns who is already online |
| B4 🟡 | Web + mobile chat surfaces | Web ✅ conversation renders and the socket connects. React Native: transport + panel exist; socket not opened in-app pending mobile sign-in |
| B5 ✅ | Gateway observability (delivery latency, replay counts) | Metrics exposed and asserted on the socket path |

## Wave C — Stage 7: Audio/video + notifications

| ID | Item | Acceptance test |
|---|---|---|
| C1 ✅ | Device-token registration + push sender abstraction (FCM/APNs) | Token registered, a notification is enqueued/sent through the abstraction with a fake sender |
| C2 ✅ | `call.*` signaling frames over the realtime gateway | Offer/answer/ICE exchanged over a real socket |
| C3 ✅ | Call session drives server-side metering | Billed duration equals server timestamps under a deliberately tampered client timer |
| C4 ✅ | Short-lived call-token minting behind a provider interface | Token minted/validated; provider is a pluggable adapter |

## Wave D — Stage 8: Trust & support

| ID | Item | Acceptance test |
|---|---|---|
| D1 ✅ | CRITICAL complaint auto-suspends the expert and pages on-call | A CRITICAL complaint flips expert status to suspended and emits a page |
| D2 ✅ | Explicit review-after-refund guard | A review attempted after a refund is refused, and the refusal is tested |
| D3 ✅ | Customer-initiated refund request + approval queue | Request → policy eligibility → staff approve → ledger reversing entry |
| D4 ✅ | Technical analytics endpoint | `GET /v1/admin/analytics/technical` returns real aggregates |
| D5 ✅ | Business analytics endpoint | `GET /v1/admin/analytics/business` returns real aggregates |
| D6 ✅ | Review abuse signals | Submission rate limit / anomaly flag asserted |
| D7 ✅ | Support tooling in `apps/admin` | Operational views for complaints, refunds and experts — admin complaints queue endpoint + support console |

## Wave E — Stage 9: Security, privacy, compliance

| ID | Item | Acceptance test |
|---|---|---|
| E1 | Retention jobs per `COMPLIANCE_MATRIX.md` §4 | A scheduled job deletes/anonymises past-retention data; asserted against fixtures |
| E2 | Data-subject rights: export + erasure | Export returns the subject's data; erasure removes/anonymises it, both asserted |
| E3 | Blocking CI security gates | A planted secret / critical vuln fails the pipeline |
| E4 | Incident-response runbooks | Written and linked from `docs/README.md` |
| E5 | Per-country emergency-number verification | `country_config` numbers validated against a maintained source |

## Wave F — Stage 10: Web, SEO, growth

| ID | Item | Acceptance test |
|---|---|---|
| F1 | Localized error copy (`message_key` in the error envelope) | Errors carry a stable `message_key`; a test asserts it |
| F2 | Localized SEO pages (the stage gate) | Genuinely useful pages, indexable, with unique metadata — build + test |
| F3 | Country landing pages | Per-country content, not thin duplicates |
| F4 | Pricing / how-it-works content | Real copy replaces placeholders |
| F5 | Expert + business signup funnels | Guided funnel → onboarding API |
| F6 | Referral programme | Attribution + abuse controls tested |

## Wave G — Stage 12: AI guardrails & model governance

| ID | Item | Acceptance test |
|---|---|---|
| G1 | Prohibition → blocking test map | Each §1 rule has its own blocking test |
| G2 | PII redaction outbound + extended classes (keys, tokens, passwords, addresses) | Redaction verified in both directions against a corpus |
| G3 | Prompt-injection attack corpus + regression gate | Maintained corpus; any bypass fails the gate |
| G4 | Self-evaluation gate where AI output reaches a user | The §10 checklist is wired to the output path |
| G5 | Guardrail coverage reporting | Metrics/dashboard for guardrail hits |
| G6 | Model cards / rationale per enabled provider | Versioned, one per provider |
| G7 | Provider governance records (DPA, residency, DPIA, register) | Recorded per enabled provider |
| G8 | Red-team pass | No guardrail bypass reaches a tool, a price, or a booking |

---

## [EXTERNAL] — cannot be closed by writing code here

| Item | Stage | Why |
|---|---|---|
| Managed WebRTC provider selection + DPA | 7 | Vendor + legal decision |
| Model provider DPAs / residency / DPIA sign-off | 12 | Legal + procurement |
| Penetration test | 9 | Third party |
| Independent ledger review | 5 | Third party |
| Real payment/payout provider credentials | 5, 11 | Accounts + contracts |
| Competitor gap study, unit economics, legal review | 11 | Business workstreams |
| Pilot liquidity (experts + customers) | 11 | Operations |

---

## Progress log

| Date | Item | Result |
|---|---|---|
| 2026-10-01 | **A1** Intake rate limiting | implemented + tested — 7 unit tests, live 429 after 5 anonymous requests, key present in Redis |
| 2026-10-01 | **A2** Booking + chat-send rate limiting | implemented + tested — full backend suite 110/110 |
| 2026-10-01 | **Auth boundary fix** | A malformed expert id on a public read returned `401 UNAUTHENTICATED` instead of a client error. `/v1/experts/{non-uuid}` now returns `400 VALIDATION_ERROR`; `/v1/experts/me` still 401. Backend 113/113 |
| 2026-10-01 | Stack bring-up | full Docker stack healthy; Ask AI 503 resolved by running the backend |
| 2026-10-01 | E2E pass (Stages 0–5) | backend 113, web lint+typecheck+223, admin 4, mobile-rn typecheck+45, flutter analyze+45, ai-platform 85% cov, smoke 12/12, live booking create→pay |
| 2026-10-01 | **F0** Flutter client repointed at the backend | `API_BASE_URL` default :8000 → :8080; intake now `POST /v1/intake`, client-side emergency numbers removed, models parse `safety_flags` + `matching.experts`, emergency read from the `422` envelope, ranked experts rendered. analyze clean, **49/49** tests |
| 2026-10-01 | **CORS** for the mobile web builds | Added `popelry.cors.allowed-origins` (local profile only). Without it :8081/:8082 loaded but could not call :8080. Preflight verified |
| 2026-10-01 | **A3** Service-to-service auth on `/internal/**` | `InternalServiceAuthFilter` requires a constant-time shared token; blank refuses every call. Live: no token 403 · wrong 403 · right 200 · smoke 12/12 · backend **117/117** |
| 2026-10-01 | **A4** Typing-frame throttle | Hub throttles per (conversation, user); `typing.stop` always clears. Dropped frames counted in metrics. realtime **42 tests** |
| 2026-10-01 | **B1** Durable `ConversationStore` | `services/realtime/src/store.ts` over new backend `/internal/chat/**` (`ChatInternalController`). Identity assigned by the DB via `RETURNING`. `durable.test.ts` restarts the gateway and replays. replay after restart asserted |
| 2026-10-01 | **B2** Attachments presign + moderation | `attachments/*` module + `POST /v1/bookings/{id}/attachments/{presign,complete,attach}`. Real S3 presigner; `PENDING → APPROVED/REJECTED`; attaching an unapproved file is `422`. Moderator is a policy gate, not content scanning |
| 2026-10-01 | **B3** Presence snapshot | `presence.snapshot` on join + explicit `presence.query` frame |
| 2026-10-01 | **B5** Gateway observability | `metrics.ts` (deliveries, latency, replays, throttled typing) exposed at gateway `GET /metrics` |
| 2026-10-01 | **B4** Chat surfaces (web) | `apps/web`: `lib/chat.ts` transport, `/api/chat/[bookingId]` + `/token` routes, `[locale]/bookings/[bookingId]/chat` page + `ChatConversation`. Web **235 tests**, `next build` green. React Native: `src/chat.ts` (tested) + `ChatPanel`; socket not opened in-app pending mobile sign-in |
| 2026-10-01 | Verification | backend **120/120** · web lint+typecheck+**235** +build · admin 4 · mobile-rn typecheck+**175** · Flutter analyze+**49** · ai-platform **85%** cov · realtime **42** |
| 2026-10-01 | **C1** Device tokens + push sender | `device_tokens` (V11, token-keyed upsert), `PushSender` seam + `LoggingPushSender`, `POST /v1/notifications/device-tokens` (+`/revoke`), `NotificationService` records before sending. `PushDispatcherTest` (3) + `NotificationFlowTest` (3) + `NotificationPushTest` (2, fake sender asserts SENT/PENDING) |
| 2026-10-01 | **C4** Call tokens | `CallTokenProvider` interface + `DevCallTokenProvider` (HMAC-signed, expiring, constant-time verify, hash-only storage). `DevCallTokenProviderTest` (5) |
| 2026-10-01 | **C3** Server-metered call sessions | `calls`/`consultations` opened/closed on server timestamps; partial unique index for one open call per consultation. `CallFlowTest` (5) — a client-reported hour is ignored |
| 2026-10-01 | **C2** Call signaling frames | `call.offer/answer/ice/hangup` in the realtime protocol; hub relays to peers, stamps `from_user_id` server-side, bounds payload size, joins via `ensureJoined`. realtime **46 tests** (4 new) |
| 2026-10-01 | **D1** CRITICAL auto-suspend + page | `ComplaintService` suspends the expert (compare-and-set on status) and pages via a `OnCallPager` seam. `ComplaintEscalationTest` asserts the DB status, with MEDIUM as the control |
| 2026-10-01 | **D2** review-after-refund guard | Refund check moved ahead of the generic state check so it has its own code/message; asserted in `RefundFlowTest` |
| 2026-10-01 | **D3** customer refund requests | `refund_requests` (V12), `RefundPolicy` (pure), request + staff queue + decision calling the Stage 5 refund path. `RefundPolicyTest` + `RefundFlowTest` |
| 2026-10-01 | **D4/D5** dashboards | `GET /v1/admin/analytics/technical` and `/business` (balances from the ledger). `AnalyticsEndpointsTest` |
| 2026-10-01 | **D6** review abuse | Per-user `enforceReview` rate limit + a repeated-reviewer flag (`ReviewAbuseGuard`). `ReviewAbuseGuardTest` |
| 2026-10-01 | **Defect fixed** | Refunding a `COMPLETED` booking hit an illegal transition that was caught *inside* the transaction, marking it rollback-only and rolling back the refund itself. `moveBookingToRefunded` now checks legality before transitioning, and `COMPLETED`/`IN_PROGRESS` → `REFUNDED` are legal. Found by D3's test |
| 2026-10-01 | Verification | backend **149/149** on a fresh `popelry_test` · migration V12 applied clean |
| 2026-10-01 | **D7** Support tooling | New `GET/POST /v1/admin/complaints` (queue + resolution, `AdminComplaintQueueTest`). `apps/admin` support console: typed `lib/support.ts` client, same-origin proxy routes, complaints/refunds/verification views with migration-safe actions, nav. admin **31 tests**, lint+typecheck+`next build` green |
| 2026-10-01 | Verification | backend **150/150** on a fresh `popelry_test` · admin **31** (lint, typecheck, build) · realtime **46** |
| 2026-10-01 | Git | initial commit `a86f872` on `main`; remote `origin` set |
| 2026-10-05 | **E1** Retention jobs | `retention/` — `RetentionPolicy` resolves the `COMPLIANCE_MATRIX.md` §4 rule per dataset, `RetentionService` reports and sweeps, `RetentionScheduler` runs it, `RetentionController` exposes `/v1/admin/retention`. `RetentionDataset` keeps the ledger out of scope: a financial row is retained, never swept. Migration `V13__stage9_retention_and_privacy.sql`; `RetentionPolicyTest` + `RetentionJobTest` |
| 2026-10-05 | **E2** DSAR export + erasure | `privacy/PrivacyService` — Right to Access (machine-readable export) and Right to Erasure (anonymisation, idempotent, ledger-preserving). The schema forces the distinction: the anonymised email must satisfy the email `CHECK`, so an erasure touching a ledger row fails its own transaction. Surfaces on Web, Flutter, React Native |
| 2026-10-05 | **E3** Blocking CI security gates | `.github/workflows/ci.yml` runs `make scan` (gitleaks + trivy) and `make db-check` on every path; `db-check` asserts no public DB exposure and no secrets in source |
| 2026-10-05 | **E4** Incident runbooks | `docs/INCIDENT_RESPONSE.md` written and indexed: breach, DSAR misuse, wrong emergency number, payment/webhook, guardrail bypass, DoS, exposed secrets — severity, escalation, 72-hour close-out |
| 2026-10-05 | **E5** Emergency-number verification | `docs/EMERGENCY_NUMBERS.md` is the maintained per-country source the backend validates `country_config` against; `EmergencyNumberController` restricts writes to roles that can already approve an erasure by hand |
| 2026-10-05 | **F1–F7** Web, SEO, growth | 10-locale site builds green; `/markets/india` + `/markets/singapore`; `/signup`, `/signup/expert`, `/signup/business` guided funnels; pricing + how-it-works real copy; backend emits `message_key` (`ApiErrorResponse`) and web resolves it from its own catalogue; `apps/admin` portal. **Referral attribution and per-country SEO content are still open** — see `STAGE_10_STATUS.md` |
| 2026-10-05 | **G1** Prohibition → blocking test map | `tests/test_guardrail_prohibitions.py` (15) maps all ten §1 rules to named tests, with two meta-tests making the map bidirectional so coverage cannot be lost by renaming. Where a rule is enforced structurally (no protected field in the schema, no external retrieval tool) the test asserts the structure |
| 2026-10-05 | **G2/G3** PII + injection corpora | `test_pii_corpus.py` (46, inbound + outbound classes) and `test_injection_corpus.py` (7, maintained attack set) |
| 2026-10-05 | **G5** Self-evaluation gate | `app/safety/self_evaluation.py` + `test_self_evaluation.py` (14) — failing output is withheld, not returned |
| 2026-10-05 | **G6** Model cards | `MODEL_CARDS.md` — MC-001 written for `mock`, the only enabled provider; MC-002/003 drafts blocked on their DPAs |
| 2026-10-05 | **G7** Provider register | `PROVIDER_GOVERNANCE.md` — dated register with the enablement rule: no provider serves customer data unless every column is ✅. `mock` complete (no processor, no egress); `anthropic`/`openai` ❌ not enabled |
| 2026-10-05 | **Admin console** | `/` is `(console)/page.tsx` behind a server-side role gate — **not** a duplicate root `page.tsx`. Password + MFA sign-in, four cookies, role allow-list; analytics overview proxy (`no-store, private`); support queues for complaints/refunds/verification. admin **59 tests**, lint + typecheck + `next build` green |
| 2026-10-05 | Admin overview E2E | Against a live local backend: no session → `401 NO_SESSION`; minted dev token → **200** with live data (`experts_total=74`, `requests_total=47`, `users_total=122`, 30 trend days), through both the backend and the Next proxy |
| 2026-10-05 | **Stage 13** status | `STAGE_13_STATUS.md` — clarify, shortlist & compare, profile, directory filters built and tested on both clients; filters still read seed data. A server experts endpoint with filter parameters is the gap |
| 2026-10-05 | **Stage 14** status | `STAGE_14_STATUS.md` — case threads + Demand Radar built and tested, client-local only. Resolves the dangling citation in `apps/web/src/lib/demand.ts` |
| 2026-10-05 | **Stage 15** status | `STAGE_15_STATUS.md` — not started. Migrations V1–V17 carry no shortlist, case or demand table; five decisions (tenancy, cross-border transfer, retention, audit, browser-data migration) precede the first one |
| 2026-10-05 | Business-ideas consolidation | `scripts/consolidate-business-ideas.py` (stdlib OOXML streaming) reduces the 196-country atlas — 215,600 rows, 101,383 paragraphs — to 8 reviewable artifacts in `docs/business-ideas/` + a README. Cross-source reconciliation is clean; a `&apos;` decode bug that made the two sources disagree about *Côte d'Ivoire* is fixed and the check is recorded in `summary.json` |
| 2026-10-05 | Doc corrections | `STAGE_8/9/10/12_STATUS.md` verdicts reconciled against the code — several tables claimed work was absent that exists (`RetentionService`, `PrivacyService`, signup funnels, `message_key`, admin portal) and Stage 12's "provable-controls half" is built, with the red-team pass the only thing left. `MASTER_PLAN.md` §8.3 markers, §8.5 post-plan stages, `docs/README.md` index and status table, and the `API_SPEC.md` §15 error-localisation question updated to match. `hs_err_pid*.log` deleted (already gitignored) |
| 2026-10-05 | Verification | backend **194/194** · web lint + typecheck + **235** + `next build` · mobile-rn typecheck + **234** · admin **59** (lint, typecheck, build) · ai-platform **243** at 88.35% coverage · realtime 46 |
| 2026-10-05 | Next up | **Stage 15** — the five decisions before the first table (tenancy, cross-border transfer, retention for demand captures, audit, migrating data that currently exists only in browsers). Until then Stages 13–14 are client-local demos of a recruitment loop that has nowhere to persist. External and unchanged: pen test, residency decision per market, WebRTC + push provider DPAs, provider DPAs before `mock` is replaced |

### Defect found in the Stage 0–5 E2E pass — **fixed 2026-10-01**

**The Flutter app (`apps/mobile`) was wired to the AI platform, not the backend.** (Fixed: see the
progress log — the client now calls `POST /v1/intake` through the backend, drops its hard-coded
emergency numbers, and parses the backend's response and emergency envelope.)

- `core/config.dart` defaults `API_BASE_URL` to `http://10.0.2.2:8000` — the AI platform's port.
  Every other path the client calls (`/v1/experts/{id}/availability`, `/v1/pricing/estimate`,
  `/v1/auth/refresh`) exists only on the backend at `:8080`, so against the default they 404.
- `features/intake/intake_repository.dart` posts to `/internal/v1/intake` — the AI platform's
  internal route — and sends its own hard-coded `emergency_numbers`. That is precisely the defect
  `STAGE_3_STATUS.md` records as fixed for "both clients", so either this client was missed or the
  note was written about the other two.
- The consequence for the product promise: Ask AI in the Flutter app bypasses the backend, so it
  gets no candidate pool, no ranking, and no expert list.

This is the largest remaining client defect. Tracked as **F0** and left unfixed here because it is
an API-shape change (models, controller and the AI/human disclosure path), not a config tweak, and
it needs its own test pass.

### Defects fixed during A1/A2

- The Next.js intake proxy did not forward the client's `X-Forwarded-For`, so the backend's
  per-IP limit would have bucketed every user under the web server's own address — one shared
  daily quota that fires for everyone at once. The proxy now forwards it (web typecheck + 223
  tests green).
- `STAGE_3_STATUS.md` recommended building rate limiting "on the AI platform"; `STAGE_10_STATUS.md`
  claimed it already existed there. Neither was true. It is implemented in the backend, where the
  request is actually read, and both docs are corrected.

### Defect noticed during planning

`STAGE_10_STATUS.md` claims per-IP rate limiting on the AI platform is "the one control that *is*
enforced". There is no rate limiting anywhere in `services/ai-platform`, `services/realtime` or
`services/backend` — the config exists and nothing reads it. Recorded here so the claim is
corrected when Stage 10 is updated. This is what A1 starts fixing.
