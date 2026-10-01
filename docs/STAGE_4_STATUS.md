# Stage 4 Status — Booking

> Verification report. The test counts below come from running the suites, not from reading them.

---

## Verdict

**Stage 4 is complete and verified against its exit gate.**

`DELIVERY_PLAN.md` defines the gate as: *full state path `CREATED → PENDING_PAYMENT →
PAID → CONFIRMED → IN_PROGRESS → COMPLETED`, with illegal transitions rejected
server-side.*

| Half of the gate | State |
|---|---|
| Full state path completes | ✅ Driven end to end over real HTTP in `BookingFlowTest.stage4ExitGate` — create (201) → payment-intent → paid (system) → expert accepts → start (consultation row created) → complete (server-metered) |
| Illegal transitions rejected server-side | ✅ `start` on a `COMPLETED` booking → `400 INVALID_STATE_TRANSITION` with `details.current_state` / `details.requested`; `cancel` on a terminal booking → the same code |

Supporting assertions in the same test: replaying the creation `Idempotency-Key`
returns the original booking; a customer calling `accept` is a 403 (payment
confirmation and acceptance are not customer assertions); a stranger reading or
cancelling the booking is a 403; the expert reads the same booking from the other
side; a `SCHEDULED` booking requires a future `scheduled_start`.

---

## Verification

| Suite | Command | Result |
|---|---|---|
| Backend (all) | `bash scripts/test-backend.sh` | ✅ **85 passed**, 0 failed (82 prior + 3 new) |
| Booking flow | `bash scripts/test-backend.sh -Dtest=BookingFlowTest` | ✅ 3 passed |
| State machine (unit) | `BookingStateMachineTest` | ✅ 17 passed (unchanged) |
| AI platform | `uv run pytest` | ✅ 118 passed, 85% coverage |

---

## What was built

**Backend (`booking/`)**

- `BookingRepository` — bookings and consultations via `JdbcTemplate`. State is
  written with a compare-and-set (`WHERE id = ? AND state = ?`); two writers racing
  the same transition is the ordinary case (an expert double-tapping "accept"), and a
  lost race reports `updated = 0` rather than silently overwriting.
- `BookingService` — the only writer of `bookings.state`. Order of checks: legality
  (`BookingStateMachine.assertTransition` → `400 INVALID_STATE_TRANSITION`), then the
  compare-and-set (lost race → `409 CONCURRENT_MODIFICATION`). Creation is idempotent
  on a required `Idempotency-Key`; creation validates verified + published + active
  supply, market match, pricing model, price and category existence, and writes the
  immutable `price_snapshot`.
- `BookingController` — `POST /v1/bookings` (201, `Idempotency-Key` required),
  `GET /v1/bookings` (`role=customer|expert`), `GET /v1/bookings/{id}`,
  `POST …/{id}/payment-intent`, `/accept`, `/start`, `/complete`, `/cancel`,
  `/no-show`. No endpoint accepts a target state.
- `DevBookingController` — `POST /internal/dev/bookings/{id}/mark-paid`, the local-only
  stand-in for Stage 5's provider webhook, gated twice (config flag + shared secret)
  like `/internal/dev/token`. To be **deleted**, not switched off, when Stage 5 lands.
- `common/audit/AuditRepository` — the single writer for `audit_logs`. One method,
  because the table is append-only by trigger.

**Migration**

- `V8__stage4_booking_demo.sql` — a fixture customer and three demo bookings
  (`CREATED`, `CONFIRMED`, `IN_PROGRESS` with a consultation row) attached to V7's
  demo experts, so the booking read paths and the UI have data to render in every
  environment including CI. Idempotent; inserts are skipped if V7 fixtures are absent.
  No money moved — snapshots carry `"source": "expert_pricing"`.

---

## Defects found and fixed in this pass

| # | Defect | Why it mattered |
|---|---|---|
| 1 | **`ended_by` is `VARCHAR(20)`; the first implementation wrote the user's UUID (36 chars).** | Completion — the last step of the exit gate — returned `409` from a `DataIntegrityViolation`. Fixed by writing the *side* (`CUSTOMER` / `EXPERT` / `SYSTEM`), which is what the column exists to answer in a dispute: who ended the consultation. |
| 2 | **`cancel` accepted a client-supplied `by` label.** | Who cancelled determines how a cancellation reads in a dispute; a client must not choose it. The side is now derived from the caller's identity against the booking row. |
| 3 | **Transition responses re-ran participant authorization after the write.** | A system-driven transition (payment confirmation) has no participant principal, so the re-check would have broken `mark-paid` while looking like defence in depth. The transition path re-reads and renders without a second authorization pass; authorization happens once, on entry. |

---

## Notable design decisions

- **`PAID` is a system transition.** The platform learns payment from the provider
  (Stage 5 webhook), never from the customer. There is deliberately no
  customer-reachable endpoint that sets `PAID`; the dev seam exists so the lifecycle
  is testable before the webhook exists.
- **Idempotency is required at creation, not optional.** Mobile clients retry on
  flaky networks; a retry without a key is a second booking and, after Stage 5, a
  second charge. The pre-read is the fast path and the unique index on
  `idempotency_key` is the backstop.
- **The `price_snapshot` says what it is.** `"source": "expert_pricing"` states that
  no commission engine has run yet. A snapshot that implies pricing logic which never
  executed is a dispute waiting to be lost.
- **`allowed_next_states` is in every response.** The UI can render only the actions
  the server would accept — the same defence-in-depth shape as the state machine
  itself.
- **Audit writes never fail the request.** A booking that happened without an audit
  row is a monitoring gap; a booking refused because logging failed is a customer who
  could not get help. The failure is logged loudly instead.
- **Metering derives from server timestamps** (`started_at_server`, set once at
  `start`; `ended_at_server` at `complete`), capped at 8 hours. A client duration is
  not read, let alone trusted — non-negotiable rule 1 applied to money.

---

## Known limitations

- **`payment-intent` is a lifecycle seam, not a payment.** No money moves in Stage 4;
  `PENDING_PAYMENT` means "awaiting the Stage 5 flow".
- **Slot-conflict checking is not enforced against the expert's availability windows
  yet.** A `SCHEDULED` booking requires a future start but does not verify the expert
  has a matching slot; that lands with Stage 5's booking-payment transaction.
- **No `EXPIRED` sweeper.** `CREATED`/`PENDING_PAYMENT` bookings expire by
  state-machine rule but nothing sweeps them on a timer yet.
- **Refund eligibility is not computed.** Cancellation is accepted and audited; the
  refund path (amounts, reversing entries) is Stage 5.
- **Rate limiting** (`booking-per-hour: 10` in `application.yml`) is configured but
  not yet enforced — same gap as `/v1/intake` (Stage 3).
- **`no-show` records and stops.** It does not yet open a dispute case; Stage 8 owns
  that flow.

---

*Test counts re-derivable: `bash scripts/test-backend.sh`, `uv run pytest` in
`services/ai-platform`.*
