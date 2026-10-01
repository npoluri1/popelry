# Stage 0–5 Enhancement Features — Addendum to the FSD

> A proposal, not a shipped status doc. It answers one question: **which new features fit the
> already-built foundation (Stages 0–5) and move the product toward its stated goal — ask → AI
> understands → right human → instant connection → completed transaction — without opening a new
> stage?**
>
> Every feature below is scoped to data and services that already exist, is server-authoritative
> (rule 1), keeps prices and categories as configuration (rule 9), and has a surface on **web,
> Flutter, React Native and the watch**. Read alongside [`PRD.md`](PRD.md),
> [`DELIVERY_PLAN.md`](DELIVERY_PLAN.md), [`STAGE_5_STATUS.md`](STAGE_5_STATUS.md) and
> [`UI_UX_SPEC.md`](UI_UX_SPEC.md).

---

## 1. Selection criteria

A feature belongs in this addendum only if all of the following hold:

1. **It consumes existing backend capability.** Stages 0–5 built identity, catalog, intake,
   booking, pricing and the ledger. A feature that needs a new stage's infrastructure (calls,
   push, moderation) is out.
2. **It closes a conversion or trust gap in the AI → paid consultation path.** Stage 6–11 phases
   are where breadth lives; the enhancement is depth on the path that already works.
3. **It is server-authoritative.** No client computes a price, a duration or a state.
4. **It has a real surface on every client**, or an explicit reason it does not (e.g. the watch).

---

## 2. The features

### E1 — Consultation cost estimator ("your quote, before you book")

**Gap.** `PricingEngine` is server-authoritative and config-driven, but the customer only learns the
price after the booking is created. The most common drop-off in a per-minute marketplace is the
moment the price appears, and it appears late.

**Requirements**

| ID | Requirement | Acceptance criteria |
|---|---|---|
| FR-E1.1 | `GET /v1/pricing/estimate?expert_id=&minutes=&category_id=` returns the server-resolved rate, the estimated total, currency and the resolved component (expert override → expert default → subcategory → category → country) | The amount equals a booking's `price_snapshot` line for the same inputs; a client-supplied amount is ignored |
| FR-E1.2 | Is **display-only**; the booking still re-prices server-side | A tampered client estimate cannot change the charge |
| FR-E1.3 | Real clients render the breakdown | Reasoning is a first-class string, not a tooltip |
| FR-E1.4 | A missing price rule is an error, never zero | `PRICING_NOT_CONFIGURED` |

**Clients:** web expert profile + booking sheet; Flutter/RN booking sheet; watch shows a short
form ("₹X/min") on the expert card.

**Why it fits stages 0–5:** it is a read over the Stage 5 pricing engine and the Stage 2 catalog,
and it directly serves the conversion metric (AI → paid consultation ≥ 8%).

---

### E2 — "Book again" from history

**Gap.** Retention is the north-star metric (`DELIVERY_PLAN.md` §6), and the highest-intent repeat
moment is a customer who already paid one expert once.

**Requirements**

| ID | Requirement | Acceptance criteria |
|---|---|---|
| FR-E2.1 | `GET /v1/bookings?role=customer&state=COMPLETED` already exists; a client derives the "recent experts" view from it | No new table |
| FR-E2.2 | One tap creates a new booking against the same expert and category with a fresh idempotency key | A double-tap never creates two bookings |
| FR-E2.3 | The expert's current published/verified state is re-checked server-side | A suspended expert is refused (`EXPERT_NOT_VERIFIED`), never silently booked |

**Clients:** all four.

**Why it fits stages 0–5:** pure reuse of Stages 1–4 endpoints; the only new surface is UI.

---

### E3 — Scheduled-slot picker (customer side)

**Gap.** Stage 5 now enforces that a `SCHEDULED` booking lands inside an availability window
(`SLOT_UNAVAILABLE`), but no client can *see* the windows; `GET /v1/experts/{id}/availability`
exists and nothing calls it.

**Requirements**

| ID | Requirement | Acceptance criteria |
|---|---|---|
| FR-E3.1 | Client renders bookable windows in the customer's local timezone | A window in `Asia/Kolkata` shows the correct local time elsewhere |
| FR-E3.2 | Picking a time outside a window is not offered | The `409 SLOT_UNAVAILABLE` path becomes unreachable through the UI |
| FR-E3.3 | Blocked/one-off periods are reflected | A `BLOCK` removes the window |

**Clients:** all four (watch shows the next available slot only).

**Why it fits stages 0–5:** it makes an already-enforced Stage 2/4/5 rule usable, and turns a
rejected booking into a prevented one — the cheapest kind of correctness.

---

### E4 — Locale + country persistence across every client

**Gap.** `country_config` drives locale, currency and payment provider (FR-2.3) and the web serves
ten locales, but the mobile clients hold language and market in local state. A customer switching
language on the phone gets an English confirmation.

**Requirements**

| ID | Requirement | Acceptance criteria |
|---|---|---|
| FR-E4.1 | Language and country chosen at registration persist server-side (Stage 1 profile) | A second device sees the same locale |
| FR-E4.2 | Every client resolves display strings and currency from the server's config, not a hard-coded map | An untranslated key renders humanised, never blank (FR-2.2) |

**Clients:** all four.

**Why it fits stages 0–5:** it makes Stages 1–2's promises true on the clients that have not
honoured them yet.

---

## 3. Recommended order

| Order | Feature | Why first |
|---|---|---|
| 1 | **E3 — slot picker** | Turns a just-added server guard into a prevented error; smallest, highest certainty |
| 2 | **E1 — cost estimator** | Directly targets the conversion gate; read-only over Stage 5 |
| 3 | **E2 — book again** | Retention; pure UI over existing endpoints |
| 4 | **E4 — locale persistence** | Cross-cutting; best done once, after the surfaces above settle |

## 4. Explicitly **not** proposed here

- **Server-backed shortlist ("saved experts").** `apps/web/src/lib/shortlist.ts` defers this to a
  later stage with a stated reason — it is a session artifact until a customer asks for it. Moving
  it server-side is a product hypothesis, not an enhancement.
- Anything needing Stage 7+ infrastructure: calls, push, attachments, moderation.
- Anything that lets a client compute a price or a state.

---

## 5. Implementation log

### E3 — scheduled availability (in progress)

| Surface | State | Evidence |
|---|---|---|
| Backend | ✅ Already present | `GET /v1/experts/{id}/availability` (`ExpertController`), public |
| Web | ✅ Already present | `lib/expert-profile.ts` (`parseAvailability`, `nextAvailableSlots`, `fetchExpertAvailability`) + `expert-profile.test.ts` |
| React Native | ✅ Implemented | `src/availability.ts`, `src/components/AvailabilityStrip.tsx`, wired in `App.tsx`/`ExpertCard.tsx`; `availability.test.ts` (12 tests) |
| Flutter | 🟡 Written, **unverified** | `features/expert/availability.dart`, `availability_strip.dart`, `test/availability_test.dart`; the Flutter SDK is not installed in this environment |
| Apple Watch | 🟡 Written, **unverified** | `Sources/PopelryWatch/Availability.swift`, `fetchAvailability`, `ExpertListView` next-slot; `Tests/.../AvailabilityTests.swift`; the Swift toolchain is not installed |
| Wear OS (Kotlin) | ⬜ Not started | `apps/watch-wear/` is **empty** — see §6 |

**Unverified means unverified.** The Flutter and Swift code is written to the existing conventions and cannot be compiled or run here; treat it as a proposal until `flutter test` and `swift test` run green.

### Watch decision — read this before promising a watch feature

The plan says *do not start with the watch*, and the reason still holds. There is also a hard
hardware question:

- **`apps/watch-apple`** is a real SwiftUI watchOS target, in a pure-Swift package that compiles
  and tests without a simulator. It is the target to keep.
- **`apps/watch-wear`** does not exist. An Android watch needs a Kotlin/Wear OS app; there is none.
- **A Noise "digital watch" is not necessarily `watchOS` or `Wear OS`.** Many Noise models run a
  closed RTOS and cannot install third-party apps at all; only some run Wear OS. Before building a
  wearable surface, confirm the specific model exposes an app runtime. If it does not, the honest
  answer is that the phone app is the client and the watch is not a target — not that a feature was
  skipped.

A companion-client surface is scoped in [`WATCH_CLIENT_PARITY.md`](WATCH_CLIENT_PARITY.md).

### E1 — consultation cost estimator (implemented)

| Surface | State | Evidence |
|---|---|---|
| Backend | ✅ Implemented | `GET /v1/pricing/estimate` (`PricingEstimateController`), public. Resolution extracted to `ExpertPriceResolver` and **shared with `BookingService`**, so the quote and the charge cannot drift. `ExpertPriceResolverTest` (6) + an HTTP estimate assertion in `ExpertSupplyTest`; backend **103/103** |
| Web | ✅ Implemented | `src/lib/pricing.ts` (+ `pricing.test.ts`), `EstimateLine`, rendered on the expert profile; `profile.estimate` key added to all six locale files. Web **206/206**, typecheck clean |
| React Native | ✅ Implemented | `src/pricing.ts` (+ `pricing.test.ts`), estimate line on `ExpertCard`, fetched per expert in `App.tsx`. RN **45/45**, typecheck clean |
| Flutter | 🟡 **Data layer only, unverified** | `features/expert/pricing.dart`, `test/pricing_test.dart`; no Flutter SDK here. The home screen does not yet fetch a live directory, so there is nothing to estimate — screen wiring is the remaining step |
| Apple Watch | 🟡 **Data layer only, unverified** | `Estimate.swift`, `fetchEstimate`, `WatchFormatting.amountLabel`, row support; `EstimateTests.swift`; no Swift toolchain here. The view model now carries estimates; the scene that fills it is outside this package |
| Wear OS | ⬜ Not started | `apps/watch-wear` is empty — see [`WATCH_CLIENT_PARITY.md`](WATCH_CLIENT_PARITY.md) |
| API contract | ✅ Updated | `packages/contracts/openapi/openapi.yaml` documents the endpoint |

The estimator is **display-only**: the booking re-prices server-side, no request body carries an
amount, and a missing rule is `PRICING_NOT_CONFIGURED`, never zero.

### E2 / E4

Not started. See §2 for the requirements and §3 for the order.

---

## 6. Definition of done for each enhancement

Reuses `DELIVERY_PLAN.md` §8, plus:

- [ ] Backend endpoint (if any) has unit + HTTP tests; authorization is resource-level
- [ ] No client computes a price, duration or state
- [ ] Rendered on web, Flutter, React Native; watch decision recorded
- [ ] `API_SPEC.md` and `UI_UX_SPEC.md` updated
- [ ] i18n keys added to `packages/i18n/locales/`, no hard-coded display strings
