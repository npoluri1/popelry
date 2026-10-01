# Stage 5 Status — Payments & Ledger

> Verification report for the payments stage. Read this alongside
> [`STAGE_4_STATUS.md`](STAGE_4_STATUS.md). The dev seams both status docs referred to
> (`DevBookingController`, `DevPaymentController`) have now been **deleted**, not disabled, and the
> signature-verified webhook is the transport that replaced them.

---

## Verdict

**Stage 5's engineering gate is met.** Idempotent charge, a balanced double-entry ledger, refunds as
reversing entries, and a signature-verified provider webhook with a dead-letter queue are all in
place and exercised by the backend suite. The one remaining gate is the **independent ledger
review**, which is a human gate no test can discharge.

`DELIVERY_PLAN.md` defines the gate as: *idempotent charge (retry never double-charges), balanced
ledger, refund posts reversing entries. Independent review of the ledger before proceeding.*

| Half of the gate | State |
|---|---|
| Idempotent charge — retry never double-charges | ✅ `PaymentFlowTest.stage5ExitGate` replays a capture and asserts the ledger leg count is unchanged |
| Balanced ledger | ✅ `LedgerBalanceTest` (17 tests) plus three independent enforcement layers, one of them in the database |
| Refund posts reversing entries | ✅ `PaymentFlowTest.refundPostsReversingEntries` asserts the exact three mirroring legs and the movement of all three accounts |
| Signature-verified webhook transport + DLQ | ✅ `PaymentWebhookController` / `WebhookSignatureVerifier` / `AdminWebhookController`; the money-path tests confirm through signed webhook deliveries, not the dev seam |
| **Independent review of the ledger** | ❌ **Open.** A human gate. No test can discharge it — see [Open items](#open-items) |

The engineering gate passes. The independent review is deliberately *not* claimed as met:
`PaymentFlowTest` states this in its own javadoc, because a test asserting "the review happened"
would be the review, and would also be worthless.

---

## Verification

| Suite | Command | Result |
|---|---|---|
| Backend | `bash scripts/test-backend.sh` | ✅ **97 passed, 0 failures** — run for this report against a freshly created `popelry_test` |
| Realtime | `npm test` in `services/realtime` | ✅ **24 passed** (8 hub unit + 12 verifier unit + 4 real-socket gateway) |
| AI platform | `uv run pytest` (in `services/ai-platform`) | ✅ 116 passed, 85% coverage — unchanged by this pass |

Two defects in the working tree were fixed to get the backend suite running at all, and both are
recorded here because they had the same shape: a money-path behaviour that was built but never
executed.

1. **The backend did not compile.** `AdminWebhookController.deadLetter()` declared
   `ApiResponse<List<Map<String, Object>>>` and returned the repository's row type, so
   `mvn test` failed before a single test ran. The controller now maps rows to the declared
   snake_case view. A stage whose tests cannot compile is a stage whose gate is unverified, whatever
   the status doc says.
2. **The test profile had no webhook secret.** The tests sign `payment.captured` deliveries with
   `test-razorpay-webhook-secret`, but `application.yml`'s `test` profile never set
   `popelry.payments.webhook.razorpay-secret`, so the verifier — correctly — refused every signed
   delivery and five tests failed with `Signature verification failed`. The secret is now set in the
   test profile. The failure was the security control working; the gap was configuration.

> **Shared-database flakiness.** The suite runs against one `popelry_test` database that is not
> dropped between runs, so a run that fails mid-test can leave expert profiles behind. The public
> expert search is capped at 50 rows and `ExpertSupplyTest` asserts a freshly published expert is
> discoverable in that window, so enough leaked profiles push the fresh one off the page. Recreate
> `popelry_test` before a gate run. Hardening the harness (a per-run schema, or a search filter that
> does not depend on pool size) is the durable fix and is tracked as an open item.

---

## What was built

**Pricing (`payment/service/`)** — server-authoritative, config-driven.

`PricingEngine` resolves a price by first match, and **no match is an error, never a fallback to
zero**:

```
expert override (this category) → expert default → subcategory → category → country default
```

A client-supplied amount is *discarded, not validated* (rule 9). A charge of zero is a revenue leak
that surfaces during reconciliation weeks later, so `PRICING_NOT_CONFIGURED` is the deliberate
failure. Commission is `platform_fee_bps` off the gross, expert share is the remainder, and tax is
applied on the gross — with GST deliberately left at `0` bps pending counsel.

**Ledger (`ledger/`)** — double-entry, enforced three times over.

| Layer | Mechanism |
|---|---|
| Java | `LedgerLeg` / `LedgerEntry` constructors reject malformed legs and unbalanced groups at construction |
| DB, per row | `CHECK ((debit_minor > 0) <> (credit_minor > 0))` — a leg is one side or the other, never both, never neither |
| DB, at commit | `CONSTRAINT TRIGGER ledger_balance_check`, `DEFERRABLE INITIALLY DEFERRED`, sums the whole `entry_group_id` |

The deferred trigger is the part that matters. A per-row balance check would reject the *first* leg
of a valid three-leg posting; verifying the group at COMMIT lets the posting be atomic and still
proved balanced.

Append-only is enforced too: `ledger_no_update` and `ledger_no_delete` both call
`forbid_ledger_mutation()`, which raises `insufficient_privilege` (rule 10). Corrections are
reversing entries, so there is no `UPDATE` path into the ledger even by accident.

The charge is three legs — `CUSTOMER_PAYABLE` debit, `EXPERT_PAYABLE` credit, `PLATFORM_REVENUE`
credit — and zero legs are omitted rather than written as zero, because `LedgerLeg` rejects a leg
that is neither a debit nor a credit. A 100% commission and a 100% expert share are both legitimate
pricing; both are tested, and neither produces a malformed entry.

**Payments (`payment/`)** — capture, confirmation, refunds.

- `PaymentService` — capture, confirmation, refunds. The capture is keyed on the booking's own
  idempotency chain; `markCaptured` is a conditional update that returns 0 when someone else
  captured first, so two concurrent confirmations race a compare-and-set rather than a
  read-then-write.
- `payments.idempotency_key` is `UNIQUE` — the database is the backstop behind the service check.
- `payment_transactions` is an immutable journal of provider calls, one row per call, never updated.
- `PaymentController` — amounts are read from the booking's `price_snapshot`. No request body
  carries an amount the server would trust for a charge.
- Refunds are **staff-only by method security** (`ROLE_SUPPORT`/`COMPLIANCE`/`ADMIN`/
  `SUPER_ADMIN`/`COUNTRY_ADMIN`). Moving money out of the platform is a governance decision, not a
  UI gate.
- `GET /v1/payments/ledger/balances` reads from `ledger_entries` and never from the `payments`
  table — the derivation rule that makes rule 2 true rather than aspirational.

**Webhook transport (`payment/webhook/`)** — the transport that replaced the dev seams.

- `PaymentWebhookController` exposes `POST /v1/webhooks/payments/razorpay` and
  `.../stripe`. Public by transport, private by construction: the HMAC verifier is the security
  boundary, and nothing that fails it is persisted.
- `WebhookSignatureVerifier` — Razorpay hex HMAC over the raw body; Stripe `t=…,v1=…` over
  `t + "." + body` with a five-minute replay tolerance. Both comparisons are constant-time, and an
  empty secret means the scheme is **unconfigured and refuses** — a provider is enabled by setting
  its secret, never by forgetting it.
- `ProviderEventRepository` (`provider_events`, V10) journals every delivery before applying it, so
  a crash mid-processing leaves a `RECEIVED` row to replay rather than a charge that arrived and
  vanished. Dedup is the database's `UNIQUE(provider_event_id)`; a concurrent retry that loses the
  race reads back the original row.
- `PaymentWebhookService` is honest about outcomes: applied → `PROCESSED` / 200; authentic but not
  applicable → `FAILED` / 200 (the provider should stop retrying); stored but unresolvable →
  `DEAD_LETTERED` / 202 (held for operator replay).
- `AdminWebhookController` (`/v1/admin/webhooks/payments/dead-letter` and `/{eventId}/replay`) is
  staff-only. Replay re-runs the stored verbatim payload; the journal is evidence and is never
  edited to make an event apply.

**Scheduling integrity (`booking/service/BookingExpirySweeper`, `expert/service/ExpertAvailabilityService`)**

- **`EXPIRED` sweeper.** `BookingExpirySweeper` drives `CREATED → EXPIRED` and
  `PENDING_PAYMENT → EXPIRED` on a one-minute schedule with two windows (30 minutes for `CREATED`,
  24 hours for `PENDING_PAYMENT`), because a slow provider webhook must never expire a booking
  whose payment lands late. Every write goes through the compare-and-set `transition` with the
  expected from-state, so a booking that moved between read and write is skipped, and every expiry
  is audited as a `SYSTEM` action.
- **Slot-conflict enforcement (open item #5, now closed).** A `SCHEDULED` booking may only be
  created inside a window the expert actually offered. `ExpertAvailabilityService.isBookableAt`
  evaluates the standing schedule in each slot's own timezone, treats the window as half-open
  `[start, end)`, honours `valid_from`/`valid_to`, and lets an explicit `BLOCK` override a
  covering recurring slot. Enforcement is at creation — the earliest point the promise is made and
  before the charge — and a failure is `409 SLOT_UNAVAILABLE`, a distinct code so a client offers
  another time rather than retrying the same payload. Covered by `SlotAvailabilityTest` (8 tests),
  including the timezone case that a naive UTC comparison would silently pass.

**Migration** — `V9__stage5_pricing_rules.sql` seeds the Wave 1 country defaults (20% platform fee,
0% tax) so the payment service is never blocked by missing configuration. Idempotent; commission
changes are a row in `pricing_rules`, never a code change.

---

## The dev seams are gone

All removed, not disabled:

- `payment/api/DevPaymentController.java` — **deleted**, superseded by the verified webhook.
- `booking/api/DevBookingController.java` — **deleted**, superseded by the same webhook.
- `auth/DevTokenController.java` — **kept**, because administrators cannot self-register and local
  tests need to mint role tokens. It stays config-gated: it is off unless a shared secret is
  supplied, so it cannot be enabled by a bare boolean in a deployed environment.
- `PaymentController`'s authenticated `POST /v1/payments/{id}/capture` remains as an exercisable,
  auditable path, but the money-path tests confirm through the webhook, which is the production
  transport.

---

## Open items

| # | Item | Why it is still open |
|---|---|---|
| 1 | **Independent ledger review** | Human gate, and the one the FSD treats as non-skippable. Deliberately unclaimed above |
| 2 | **Razorpay / Stripe SDK adapters** | The signature-verified inbound transport exists; no provider SDK integration calls out. `provider` is recorded on the payment row and the webhook applies captures, but initiation (payment intents, refund submission) is still manual |
| 3 | **GST / tax configuration** | `tax_rate_bps` is `0` in V9. GST treatment of platform fees is a counsel question, not an engineering one, and is open in `COMPLIANCE_MATRIX.md` |
| 4 | **Settlement and payouts** | `LedgerService.providerSettlement` and `expertPayout` build the postings, but no settlement job or payout run drives them yet |
| 5 | **Refund eligibility** | Refunds are staff-initiated. A customer-initiated request path and its auto-eligibility rules are Stage 8 |
| 6 | **Rate limiting** | `booking-per-hour` is configured but not enforced — same open gap as `/v1/intake` (Stage 3) |
| 7 | **Test-harness isolation** | The backend suite shares one un-dropped `popelry_test` database; accumulated data can push `ExpertSupplyTest` off the 50-row search window (see the note under Verification) |

---

*Backend test counts require `bash scripts/test-backend.sh` (JDK or Docker); recreate `popelry_test`
first for a deterministic run. Realtime: `npm test` in `services/realtime`. AI platform:
`uv run pytest` in `services/ai-platform`. Commission rates in `V9` are illustrative pending
unit-economics validation; tax is zero pending counsel.*
