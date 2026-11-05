# PENDING ACTIVITIES — MVP SHOWCASE STATUS

*Updated 2026-10-06. Supersedes the snapshot in `PENDING_COMPREHENSIVE.md` for day-to-day
tracking; `docs/PENDING_STAGES_PLAN.md` remains the wave backlog for Stages 6–12.*

**Legend:** ✅ DONE · 🟡 IN PROGRESS · ⏳ PENDING · 🔶 EXTERNAL (code cannot close it)

---

## 0. Why this file exists

The goal for this pass: **an MVP that shows every business feature to clients**, across
**Web (Next.js) — React Native — Swift watch → Spring Boot → DB — Python FastAPI**, with
**all signup and login screens** and the full option set of a consumer consultation platform.
AstroTalk (astrotalk.com) is the reference for option coverage: chat/call/video consult,
online-now experts, per-minute pricing, free first consultation, daily horoscope, kundli,
kundli matching, wallet/recharge, reports, live sessions, language picker, consultation
history, expert signup funnel.

Both run modes must work:

| Mode | Command | Covers |
|---|---|---|
| Full stack | `make up && make migrate && make up-apps` | auth, wallet, bookings — everything real |
| Docker-free | `node scripts/dev.mjs` | AI platform + web; astro features and all screens render, backend-backed screens degrade with a plain message |

---

## 1. Signup & login screens (all of them)

| ID | Item | Surface | Status |
|---|---|---|---|
| S1 | Customer sign-up (email/phone + password → session) | Web `/[locale]/signup` | 🟡 |
| S2 | Login — password tab + phone-OTP tab | Web `/[locale]/login` | 🟡 |
| S3 | OTP verification step (6-digit, resend timer) | Web (inside login) | 🟡 |
| S4 | Session plumbing: httpOnly cookies, refresh-on-expiry, `/api/auth/*` routes | Web | 🟡 |
| S5 | Header: Log in / Sign up controls + account menu (replaces the "no sign-in button" stub) | Web | 🟡 |
| S6 | Account page — profile, active sessions, logout | Web `/[locale]/account` | 🟡 |
| S7 | Expert signup funnel (4 steps) — already built | Web `/[locale]/signup/expert` | ✅ |
| S8 | Business signup funnel (multi-step → business application) | Web `/[locale]/signup/business` | 🟡 |
| S9 | RN auth screens — login, signup, OTP, session persistence | React Native | ✅ |
| S10 | RN socket opens after mobile sign-in (closes backlog item **B4**) | React Native | ✅ |
| S11 | Admin portal login | `apps/admin` | ✅ |
| S12 | Watch sign-in shares the phone session (no separate credential on wrist) | watchOS | 🔶 deferred to Phase 1.5 |

Backend endpoints for all of the above **already exist and are tested**: `POST /v1/auth/{register,login,otp/request,otp/verify,social,refresh,logout}`, `GET /v1/auth/sessions`, MFA + WebAuthn. ✅

---

## 2. AstroTalk option map → this project

| # | AstroTalk option | Popelry implementation | Status |
|---|---|---|---|
| 1 | Chat with expert (instant text consult) | Existing chat (web ✅, RN panel ✅ after sign-in) | ✅ backend, 🟡 RN gating |
| 2 | Call / video consult | Existing call signaling + metered sessions (Stage 7) | ✅ |
| 3 | First consultation free | Signup credit granted into wallet on first balance read | 🟡 |
| 4 | Online-now expert list, rating, experience, ₹/min | Experts directory + availability + server-side estimate (exists); "Live now" page surfaces it | 🟡 |
| 5 | Daily / weekly / monthly / yearly horoscope | FastAPI `GET /internal/v1/astrology/horoscope` + Web `/[locale]/horoscope` + RN screen | ✅ |
| 6 | Kundli (birth chart) | FastAPI `POST /internal/v1/astrology/kundli` (sun/moon/ascendant, nakshatra, dosha) + Web `/[locale]/kundli` + RN screen | ✅ |
| 7 | Kundli matching (guna milan, 36 points) | FastAPI `POST /internal/v1/astrology/match` + Web matching tab | 🟡 |
| 8 | Wallet / recharge | Backend `wallet` module (V16): balance, top-up, transactions + Web `/[locale]/wallet` + RN screen | ✅ |
| 9 | Paid reports (career/love/marriage) | FastAPI `POST /internal/v1/astrology/report` + Web `/[locale]/reports` | 🟡 |
| 10 | Live sessions | "Live" page listing online-now experts with consult CTA (real availability data) | 🟡 |
| 11 | Language picker (13+ languages) | 10 locales exist; header becomes a real locale switcher | 🟡 |
| 12 | Consultation history | Existing bookings + case list (web ✅, RN ✅) | ✅ |
| 13 | Reviews / trust | Stage 8 reviews + trust score (exists) | ✅ |
| 14 | Expert/astrologer onboarding funnel | Expert 4-step funnel (exists), business funnel added this pass | ✅ / 🟡 |
| 15 | Referral | Backend `referral` module (V17) with abuse-control tests ✅ · share/claim UI ⏳ | 🟡 |

---

## 3. Cross-stack implementation items

| ID | Item | Stack | Status |
|---|---|---|---|
| M1 | Astrology API: horoscope, kundli, match, report + tests (real sun/moon/ascendant math, AI-labelled, disclaimed) | Python/FastAPI | 🟡 |
| M2 | `wallet` module: migration V16, service, endpoints, signup credit, idempotent top-up, tests | Spring Boot → DB | 🟡 |
| M3 | `business_applications` (V16) + `POST/GET /v1/onboarding/business` | Spring Boot → DB | 🟡 |
| M4 | Auth routes + cookie session + `/api/auth/*` proxy, `authedJson` prefers real session | Web/Next | 🟡 |
| M5 | Astro + wallet + live + reports pages, nav, locale switcher, i18n keys | Web/Next | 🟡 |
| M6 | Auth screens, session store, option screens, socket-after-sign-in | React Native | ✅ |
| M7 | Watch API client audit vs Spring Boot (base URL, paths, decoding) | Swift → Spring Boot | ⏳ |
| M8 | AI platform: register astrology router, CORS unchanged, pytest green | Python/FastAPI | 🟡 |

---

## 4. Stage backlog (from `docs/PENDING_STAGES_PLAN.md`) — unchanged items

Wave A cross-cutting: A1 ✅ A2 ✅ A3 ✅ A4 ✅
Wave B (Stage 6): B1 ✅ B2 ✅ B3 ✅ B4 🟡 (RN socket = S10) B5 ✅
Wave C (Stage 7): C1 ✅ C2 ✅ C3 ✅ C4 ✅
Wave D (Stage 8): D1–D7 ✅
Wave E (Stage 9): E1 ⏳ retention jobs · E2 ✅ DSAR export/erasure (verified) · E3 ⏳ blocking CI gates · E4 ✅ incident runbooks (`docs/INCIDENT_RESPONSE.md`, 8 runbooks) · E5 ✅ emergency-number verification (reference file + `/v1/admin/emergency/*` + test)
Wave F (Stage 10): F1 ✅ `message_key` in error envelope (emitted + consumed) · F2 ✅ localized SEO pages (pricing + market pages, hreflang sitemap) · F3 ✅ country landing pages (IN/SG, distinct copy) · F4 ✅ pricing/how-it-works copy · F5 🟡 funnels (expert ✅, business this pass) · F6 ✅ referral — backend + 7 tests ✅, share/claim UI ⏳
Wave G (Stage 12): G1 ✅ prohibition test map · G2 ✅ outbound PII redaction · G3 ✅ injection corpus · G4 ✅ self-evaluation gate · G5 ✅ guardrail metrics endpoint · G6 ✅ model cards · G7 ✅ provider governance · G8 ⏳ red-team exercise
Known defect: **F0** Flutter intake repoint — fixed 2026-10-01 ✅ (see `docs/PENDING_STAGES_PLAN.md`)

---

## 5. Verification matrix

| Check | Command | Status |
|---|---|---|
| Web lint / typecheck / tests / build | `cd apps/web && npm run lint && npm run typecheck && npm test && npm run build` | ✅ 235 tests, build green |
| Web i18n catalogue freshness | `npm run i18n:check` | ✅ 654 keys current |
| AI platform tests | `cd services/ai-platform && uv run pytest` | ✅ 247 tests, 89.9% coverage |
| RN typecheck / tests | `cd apps/mobile-rn && npm run typecheck && npm test` | ✅ 236 tests |
| Admin lint / typecheck / tests / build | `cd apps/admin && npm run lint && npm run typecheck && npm test && npm run build` | ✅ 59 tests, build green |
| Admin sign-in E2E (live backend) | login → cookies → proxies → logout | ✅ 403 no-role, 401 bad password, 200 operator |
| Backend build + tests (needs Docker for Testcontainers) | `cd services/backend && ./mvnw test` | ✅ 194 tests, 0 failures (incl. new signup assertions) |
| Full-stack smoke | `make smoke` | ✅ 12 passed, 0 failed (exit 0) |
| Docker-free demo | `node scripts/dev.mjs` | ⏳ host dev servers not running |
| Watch build | requires Swift toolchain (not installed on this machine) | 🔶 |
| Docker full-stack | `make up-apps` | ✅ 8 containers, 7 healthy; `make help` exit 0, `make smoke` 12/12 |

---

## Progress log

| Date | Item | Result |
|---|---|---|
| 2026-10-03 | Status sweep | Created this file; mapped the full AstroTalk option set onto concrete files; baseline captured: Waves A–D done, E/F/G open, web has no customer auth screens, RN has no auth, no astrology/wallet features anywhere |
| 2026-10-03 | M1 | 🟡 in progress |
| 2026-10-05 | F2 / F3 / F4 (web) | ✅ pricing page, India + Singapore market landings (distinct copy), hreflang sitemap, footer Markets/Pricing nav; `npm run i18n` regenerated to 646 keys; lint, typecheck, 235 tests and `next build` all green |
| 2026-10-05 | S9 / S10 (React Native) | ✅ `auth/api.ts` + `auth/session.ts` (hydrate, single-flight refresh, MFA challenge), AuthScreen/AccountScreen, consultations gated on sign-in with the socket opened by the session token; 34 auth/session tests |
| 2026-10-05 | M6 (React Native) | ✅ option screens — horoscope, kundli, wallet behind a Tools tab; `astrology.ts`/`wallet.ts` parsers tested and then checked against a **live** AI platform (`/internal/v1/astrology/{horoscope,kundli}`) rather than fixtures; RN total 234 tests, tsc clean |
| 2026-10-05 | S11 (admin portal) | ✅ `/api/auth/{login,mfa,logout,session}`, httpOnly session/refresh/roles cookies, `(console)` server-side gate, sign-in page and session nav; verified against a running backend: customer account **403**, wrong password **401**, operator **200 + cookies**, proxy routes 200 with that cookie, logout → redirect to `/login`; admin 59 tests, lint/typecheck/build green |
| 2026-10-05 | F6 (referral) | 🟡 backend done: `V17__referral_programme.sql` (UNIQUE referee, no-self CHECK, `REFERRAL_REWARD` wallet type), `ReferralService` + `GET /v1/referral` + `POST /v1/referral/claim`, `WalletService.grant`; 7 tests covering self-referral, unknown code, repeat claim, both-wallet payout, SGD and the transaction row. Share/claim UI still open |
| 2026-10-05 | E4 / E5 / G1–G7 | ✅ incident runbooks, emergency-number reconciliation (`/v1/admin/emergency/*`), guardrail metrics endpoint, self-evaluation gate, injection corpus, prohibition→test map, outbound PII redaction, model cards, provider governance |
| 2026-10-05 | Verification sweep | web ✅ 235 tests + build · ai-platform ✅ 243 tests (88.3% coverage) · RN ✅ 234 tests · admin ✅ 59 tests + build · backend ✅ 194 tests, 0 failures |
| 2026-10-05 | `make` + Docker full-stack | ✅ `make` installed (GNU Make 3.81 via winget GnuWin32); `make help` exit 0 (35 targets); `apps/web/Dockerfile` + `.dockerignore` created (node:24-alpine 2-stage, `npm ci --omit=dev` after `npm run build`); `apps/mobile-rn/Dockerfile` + `.dockerignore` created (expo export → nginx:1.27-alpine); compose `web` service on port **3003** (port 3000 was occupied by another app), `mobile-web` on 3002, CORS origins updated; `docker compose --profile apps config --services` exit 0; `make smoke` 12/12 pass; all 7 containers healthy; `make up-apps` brings the full stack — `docker compose --profile apps ps` ✅ green |
| 2026-10-06 | Web bookings gate fix | ✅ "Booking is switched off in this environment." root-caused: `devAuthEnabled()` needed `POPELRY_DEV_AUTH=1` (set nowhere) and the web/backend dev-token secrets mismatched. Added `hasWebSession()` (real cookie **or** dev auth), re-exported as `bookingSessionEnabled`, updated 7 gate call sites to await it; compose now sets backend `DEV_TOKEN_SECRET: local-dev-only` (matching web) and web `POPELRY_DEV_AUTH: "1"`. Web lint/typecheck/235 tests/build green. Rebuild with `docker compose -f infra/docker/docker-compose.yml --profile apps up -d --build web backend`; logs: `docker logs popelry-web` (backend if the token call 403s) |
| 2026-10-06 | Free AI models (OpenRouter) | ✅ ai-platform: `Settings.llm_base_url` added and passed to the OpenAI SDK client, so OpenAI-compatible gateways are a config change (FSD 7.3); `LLM_PROVIDER=openrouter` alias registered (wire protocol reuse, breaker/audit rows name the gateway); `:free` models costed at zero so they cannot burn the daily ceiling. Compose `x-ai-env` passes `LLM_PROVIDER/LLM_BASE_URL/LLM_MODEL/LLM_API_KEY`. Usage: set `OPENROUTER_API_KEY`, `LLM_PROVIDER=openrouter`, `LLM_BASE_URL=https://openrouter.ai/api/v1`, `LLM_MODEL=google/gemini-2.0-flash-exp:free`. 247 tests (4 new), 89.9% coverage |
| 2026-10-06 | Signup expansion (customer + expert) | ✅ backend: `V18__signup_expansion.sql` (`user_profiles.bio`, `expert_translations.portfolio_url`); register chain carries optional `bio` + `interests` (trimmed, case-insensitively de-duplicated, capped 20×40 chars; bio ≤500) through `RegisterRequest → RegistrationCommand → UserRepository.create` (TEXT[] bound via the statement connection — `createArrayOf`); social provisioning passes empty extras. Expert funnel PROFILE now validates bio (≤500) and portfolio_url (http(s), ≤300 — rejects `javascript:`) and persists it per-locale on submit. AuthFlowTest asserts bio + interests land in `user_profiles`; ExpertOnboardingFlowTest asserts the caps and persistence. Backend 194/194 green |
| 2026-10-06 | Signup expansion (web + RN) + i18n | ✅ web: register route passes `bio`/`interests` through; signup form gains About-you + Interests (comma-separated) fields; expert ProfileStep gains bio + portfolio link. RN: `RegisterInput` extended, AuthScreen signup gains the same two optional fields, `LANGUAGE_LABELS` exported and the hero languages stat now derives from it (the hard-coded "10" is gone). i18n regenerated to 654 keys across all locales. Web 235 tests + build green; RN typecheck + 236 tests green. Skipped deliberately: an HOURLY pricing tier — `PricingEngine` supports PER_MINUTE/FIXED only and FIXED already covers it; adding a third model would ripple through bookings and payments and is its own work item. Customer per-language fluency also skipped: no `user_languages` table exists; `preferred_language` covers customers, fluency stays expert-side (`expert_languages`) |
