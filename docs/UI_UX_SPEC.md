# UI/UX Specification

> The missing Stage 0 design document (`STAGE_0_STATUS.md` Exit B). Covers the Web site,
> the Admin portal, the customer and expert mobile apps (Flutter production; React
> Native run-and-see), and the Phase-1.5 watches.
>
> Companion docs: `PRD.md`, `MASTER_PLAN.md` §5 (flows), `AI_GUARDRAILS.md` (AI
> disclosure rules), `COMPLIANCE_MATRIX.md` (consent UI).

---

## 1. Design principles

1. **Ask anything.** The first interaction is a prompt box, not a category picker.
   Never make the customer choose a taxonomy they cannot see.
2. **Server decides, UI reflects.** No screen computes a price, a state, a duration or
   a refund. It renders what the server returned and may only *request* a transition.
3. **AI is always labelled.** When the response comes from the AI layer, the UI says
   so, from `disclosure` in the payload — never a hard-coded string.
4. **Emergencies route out, loudly.** The emergency screen is unmissable and cannot be
   dismissed into a booking flow.
5. **Explainability is a feature.** "Why this expert" is rendered from the ranking
   components, not invented by the card.
6. **Trust is legible.** Trust score components are shown, not hidden behind a star.
7. **Locale-native, not locale-decorated.** Layout tolerates longer strings; no
   truncation-dependent meaning; no meaning carried by colour alone.
8. **Calm under load.** Loading, empty, degraded and error states are designed, not
   left to the framework default.

---

## 2. Accessibility — WCAG 2.1 AA (mandatory)

| Requirement | Rule |
|---|---|
| Contrast | Body text ≥ 4.5:1; large text ≥ 3:1; focus indicators ≥ 3:1 |
| Keyboard | Every interactive element reachable and operable; logical focus order; visible focus ring |
| Screen readers | Semantic roles/labels; live regions for async results (intake result, new messages) |
| Images | Meaningful `alt`; decorative images empty `alt`; ID-document thumbnails never auto-described with PII |
| Motion | Respect `prefers-reduced-motion`; no essential meaning in animation |
| Forms | Label + error associated programmatically; errors announced; not colour-only |
| Text | Plain language; no all-caps blocks; supports 200% zoom / OS font scaling |
| Targets | ≥ 44×44 pt (iOS) / 48×48 dp (Android) touch targets |
| Media | Captions/transcripts for audio/video where feasible; call UI exposes controls to AT |

Acceptance: automated axe/Lighthouse pass **plus** a manual keyboard + screen-reader
pass on the critical flows before each release.

---

## 3. Localization & internationalization

- **No stored display strings.** Every label resolves from a translation key
  (`API_SPEC.md`, `TranslationService`); `te → en → humanised` fallback.
- **Locales at MVP:** en, hi, te, ta, zh, ms (+ market-enabled set). India activates
  en/hi/te/ta per demand; Singapore en/zh/ms/ta.
- **Formats** follow the market: dates, times, numbers, currency (₹ / S$) from
  `country_config`.
- **Original + translation, never silent replacement** for legal/safety text and for
  cross-language conversations.
- **Layout:** allow ~40% string growth vs English; avoid images containing text.
- **RTL:** not required for MVP locales, but no layout may hard-code left/right where
  `start/end` works.

---

## 4. Design tokens (shared web + mobile)

| Token | Purpose |
|---|---|
| `color.brand.*`, `color.surface.*`, `color.text.*` | Themeable palette; AA-checked pairs |
| `color.status.success|warning|danger|info` | Both colour **and** icon/label |
| `space.1..12` (4pt base) | Spacing scale |
| `radius.sm|md|lg|pill` | Corners |
| `type.display|title|body|label|caption` | Type roles with min sizes |
| `elevation.0..3` | Shadows (web) / elevation (Android) |
| `motion.fast|base|slow` | Durations; all gated by reduced-motion |
| `z.toast|sheet|modal|emergency` | Fixed layers |

Tokens are one source of truth. Today they live in `apps/web/src/app/globals.css` (CSS custom
properties), which the web app consumes directly; `apps/mobile/lib/theme.dart` mirrors them as
Dart constants.

> This section previously named `packages/design-system` as the token package. That package does not
> exist and is not planned for the MVP. Extracting a shared token package is a reasonable
> refactor once a second web surface needs the tokens — it is not a stage deliverable, and
> referencing it here granted a source of truth that was never built.

---

## 5. Screen inventory

Target **~80–120 screens**. Grouped, with the MVP-critical ones marked ★.

### 5.1 Web — public (Next.js)

| # | Screen | Notes |
|---|---|---|
| W1 ★ | Home (Ask anything) | Prompt box above the fold; category rail from API |
| W2 | How it works | AI layer vs human layer explained |
| W3 ★ | Intake result | Classification, ranked experts with "why", AI disclosure |
| W4 ★ | Emergency | Local numbers, halt messaging, no booking CTA |
| W5 | Category landing | Localized; real DB content |
| W6 | Expert search | Filters: category, language, availability, price |
| W7 ★ | Expert profile | Trust breakdown, skills, languages, price, availability |
| W8 | Pricing | Per-minute and fixed, per market |
| W9 | Become an expert | Recruiting funnel |
| W10 | Legal: privacy, terms, cookies | Per-market documents |
| W11 | Login / register | Country + language at registration |
| W12 | OTP / MFA | Step-up for privileged roles |

### 5.2 Web — expert console (Next.js)

| # | Screen | Notes |
|---|---|---|
| E1 ★ | Onboarding checklist | `missing_for_publication` rendered verbatim |
| E2 | Profile: headline, bio, skills, languages | Localized headline per locale |
| E3 | Documents & verification | Private upload; status only |
| E4 ★ | Pricing | Zero price refused; currency from market |
| E5 ★ | Availability / slots | Duplicate slot refused |
| E6 | Publish / unpublish | Preconditions surfaced |
| E7 | Bookings list / detail | State transitions offered only if allowed |
| E8 | Earnings | Read from ledger, never computed |
| E9 | Reviews received | |

### 5.3 Admin portal (Next.js)

| # | Screen | Notes |
|---|---|---|
| A1 ★ | Verification queue | Claim/decide with mandatory rejection reason |
| A2 | Catalog CRUD | Add category/subcategory/service/skill + translations |
| A3 | Translations coverage | Shows missing locales before editing |
| A4 | Users & roles | MFA status; scoped by country |
| A5 | Bookings | Filter by state/country |
| A6 | Payments & refunds | Refund requires approved role |
| A7 ★ | Ledger entries | Read-only, append-only |
| A8 | Complaints | Severity, escalation |
| A9 | Audit log viewer | Read-only |
| A10 | Dashboards (technical + business) | |
| A11 | Consent & data requests | Access/correction/erasure workflow |

### 5.4 Mobile — customer (Flutter; mirrored in React Native)

| # | Screen | Notes |
|---|---|---|
| M1 ★ | Home / Ask anything | Voice/photo/video shown **disabled** until wired |
| M2 ★ | Intake result | Ranked experts, reasons, AI label |
| M3 ★ | Emergency | Non-dismissable into booking |
| M4 | Expert profile | |
| M5 ★ | Booking create | Idempotency key handled by client; server state shown |
| M6 | Booking detail / status | Server-authoritative state timeline |
| M7 | Payment | Provider token only; no card data in app |
| M8 ★ | Consultation: chat | Reconnect + replay; attachments |
| M9 | Consultation: audio / video | Server-timed; client timer display-only |
| M10 | Summary + follow-up | AI summary labelled |
| M11 | Review | 5 dimensions |
| M12 | Profile, settings, language, consents | Purpose-bound consent toggles |
| M13 | Notifications | |

### 5.5 Mobile — expert

| # | Screen | Notes |
|---|---|---|
| X1 ★ | Onboarding checklist | Same source as E1 |
| X2 | Availability toggle ("available now") | Self-expiring; shows expiry |
| X3 | Incoming booking | Accept/decline |
| X4 | Consultation | Chat/audio/video |
| X5 | Earnings & payouts | Ledger-derived |

### 5.6 Watches (Phase 1.5 — do not start early)

`WatchAsk` (voice "Ask Expert"), `WatchAvailability`, `WatchUpcoming`, `WatchComplication`.

---

## 6. Critical flows (wireframed behaviour)

### 6.1 Ask → match

```
Home ──▶ [prompt] ──▶ POST /v1/intake
        │                    │
        │            ┌───────┴────────┐
        │        EMERGENCY        CLASSIFIED
        │            │                │
        │            ▼                ▼
        │      Emergency screen   Result: intent, category,
        │      (numbers, halt)    AI disclosure, ranked experts
        │                          + "why this expert" per card
        │                                │
        │                          [Book] ──▶ register if anonymous
```

- While submitting: skeleton with an explicit "understanding your request…" state.
- On `degraded: true`: a visible notice that the order is not personalised.
- On no supply: an honest empty state offering notify-me — never a fake expert.

### 6.2 Book → consult → complete

State timeline renders `CREATED → PENDING_PAYMENT → PAID → CONFIRMED → IN_PROGRESS →
COMPLETED → REVIEWED`. The UI shows the timeline and offers only actions the server
would allow. Illegal actions are not drawn (defence in depth: the server still rejects).

### 6.3 Emergency

Full-bleed, high-contrast, local numbers as tappable `tel:` links, explicit "popelry is
not an emergency service", and **no** path into booking from this screen.

---

## 7. Content and AI-disclosure patterns

- **AI label.** A persistent chip on AI-generated content: "AI assistant". Sourced from
  `disclosure`; the client switches to human-handoff wording from `recommended_action`.
- **Disclaimers.** Regulated-domain responses carry the professional-advice disclaimer,
  and the AI is never styled to look like a named professional.
- **Confidence.** Where the response includes confidence, show it in plain language
  (e.g. "we are not fully sure — here are three options") rather than a bare number.
- **Translations.** Show original and translation together for anything legal or safety.

---

## 8. States, errors and resilience

| State | Behaviour |
|---|---|
| Loading | Skeleton matching final layout; no layout shift |
| Empty | Explains what to do next; never a blank panel |
| Degraded | Names the degradation (`degraded: true`) |
| Error | `ErrorCode` → human message; `422` safety/emergency rendered distinctly from `5xx` |
| Offline (mobile) | Queued actions clearly marked "will send when online"; money actions never optimistically confirmed |
| Rate-limited | `429` with a friendly retry hint |

---

## 9. Motion and performance budgets

- Motion is functional, ≤ 300 ms, and disabled under reduced-motion.
- Web: LCP < 2.5 s, CLS < 0.1 on the home and result pages (field data).
- Mobile: first meaningful paint and intake submission feel instant; the intake result
  may stream placeholders, not a blank screen.
- Images: responsive, lazy, `width/height` set; no CLS from media.

---

## 10. Design deliverables and sign-off

1. This spec + tokens.
2. Flow diagrams for §6.
3. Component library (web + admin; mobile theme).
4. Accessibility checklist per flow (§2).
5. Localization review per locale before a market opens.

**Stage 0 Exit B closes when this spec and `PRD.md` are signed off.**
