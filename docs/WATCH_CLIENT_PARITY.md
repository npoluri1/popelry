# Watch Client Parity — FSD Addendum

> How the features on web and phone reach a wrist, and what to do when the wrist cannot run an app.
> Read alongside [`STAGE_0_5_ENHANCEMENTS.md`](STAGE_0_5_ENHANCEMENTS.md) and
> [`UI_UX_SPEC.md`](UI_UX_SPEC.md).

---

## 1. The principle

A watch is a **glance surface, not a client**. It may show what the server already decided; it may
not decide anything. Every rule that binds the phone binds the watch:

- no client computes a price, a duration or a booking state;
- the watch never calls the AI platform directly — it calls the backend;
- nothing is shown that the server did not send, and a missing value renders as nothing, never as a
  plausible placeholder.

The value the watch proves is narrow and real: *a customer with a problem on their wrist sees who
can help this minute, and when the next window is.* Nothing longer than a glance belongs on the
phone.

---

## 2. Target platforms and their true state

| Target | Path | State | Notes |
|---|---|---|---|
| **watchOS (Apple)** | `apps/watch-apple` | ✅ Real target | Pure-Swift package (no WatchKit import), so it compiles and unit-tests under Linux CI. SwiftUI views for the list; models and formatting are testable without a simulator. |
| **Wear OS (Android)** | `apps/watch-wear` | ❌ **Empty** | The directory exists and contains nothing. A Wear OS app is a Kotlin/Compose build that does not exist yet. |
| **Closed-RTOS watches (e.g. many Noise models)** | — | ⚠️ Not programmable | If the watch has no app runtime and no companion SDK, no third-party feature can ship to it. The phone app is the client. |

### Decision required before any watch work

> **Confirm the specific watch model exposes an app runtime.** A Noise "digital watch" may run a
> closed RTOS that cannot install third-party apps; only some models run Wear OS. This is a hardware
> question, not an engineering one, and it determines whether "the same features on the watch" is
> achievable at all. Do not promise a watch surface until this is answered.

---

## 3. Feature mapping (Stage 0–5 enhancements on a wrist)

| Feature | watchOS | Wear OS | Closed RTOS |
|---|---|---|---|
| **E3 — next available window** | ✅ `WatchAvailability.nextSlotLabel` renders `Thu 09:00` on the expert row | ⬜ same label in a Compose card | ⬜ not possible |
| **E1 — cost estimate** | ✅ price already on the row (`WatchFormatting.priceLabel`) | ⬜ | ⬜ |
| **E2 — book again** | ⬜ phone hands off; a watch booking is out of MVP scope | ⬜ | ⬜ |
| **E4 — locale** | ⚠️ watch has no locale picker; it inherits the phone's | ⬜ | ⬜ |

---

## 4. watchOS — what to build (and what is built)

**Implemented (unverified in this environment — no Swift toolchain):**

- `Sources/PopelryWatch/Availability.swift` — `WatchAvailabilitySlot`, lenient `parse` for both
  envelope shapes, `nextSlot` (skips closed/unavailable, one minute of clock-skew grace),
  `label(for:timeZone:)` (`Thu 09:00`), and `nextSlotLabel`.
- `WatchAPIClient.fetchAvailability(expertId:)` — `GET /v1/experts/{id}/availability`.
- `ExpertListView.ViewModel.nextSlots: [String: String]` and a `nextSlot` line on `ExpertRow`.
- `Tests/PopelryWatchTests/AvailabilityTests.swift`.

**Remaining:** a scene that calls `fetchAvailability` per visible expert and fills `nextSlots`
(mirroring `apps/mobile-rn/App.tsx`), and the complication.

---

## 5. Wear OS — FSD for the missing app

`apps/watch-wear` is empty. To reach parity with watchOS, the minimum is:

- **Module.** Kotlin + Jetpack Compose for Wear OS, `minSdk` per the Wear OS floor.
- **Models.** Port `WatchExpert` and `WatchAvailabilitySlot`; the JSON is the same contract the
  phone decodes.
- **Client.** A Ktor/OkHttp client calling the backend (`/v1/experts`, `/v1/experts/{id}/availability`),
  never the AI platform.
- **UI.** A `ScalingLazyColumn` of expert cards (name, price, rating, next slot), then the phone
  takes over. No booking, no payment, no intake.
- **Auth.** The watch carries a short-lived token from the paired phone; the phone is the identity
  source. No token is minted on the watch.
- **Tests.** JUnit tests for parsing and next-slot selection, mirroring the three existing client
  suites so all four agree on the contract.

---

## 6. Definition of done

Reuses [`STAGE_0_5_ENHANCEMENTS.md`](STAGE_0_5_ENHANCEMENTS.md) §6, plus:

- [ ] The target's app runtime is confirmed on the actual hardware before work starts
- [ ] Parsing and next-slot logic are unit-tested on the target platform
- [ ] The watch shows nothing it was not sent, and a missing value is blank, never invented
- [ ] The phone hand-off is the only path to booking, payment and intake
