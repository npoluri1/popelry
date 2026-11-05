# Stage 8 Status — Trust & Support

> Verification report for the trust and support stage. Read alongside
> [`STAGE_5_STATUS.md`](STAGE_5_STATUS.md) (refunds) and [`STAGE_6_STATUS.md`](STAGE_6_STATUS.md).

---

## Verdict

**Complete — the backend is built and tested, and the admin console that drives it is built, signed
in, and tested.** What is left is an operations adapter and an enterprise SSO federation.

`DELIVERY_PLAN.md` defines the gate as: *self-review, duplicate review and review-after-refund are
all blocked. A CRITICAL complaint auto-suspends and pages on-call.* Every clause of that gate is now
implemented and asserted.

| Deliverable | State |
|---|---|
| Reviews (5 dimensions) with anti-gaming rules | ✅ Expertise, communication, punctuality, value, overall |
| Self-review blocked | ✅ By service rule and a database trigger |
| Duplicate review blocked | ✅ 409 `DUPLICATE_REQUEST`, never a second row |
| Review-after-refund blocked | ✅ Explicit guard with its own code, ahead of the generic state check, asserted |
| Complaints with severity levels | ✅ `ComplaintService`, `GET/POST /v1/complaints` |
| CRITICAL auto-escalation | ✅ `ESCALATED` on creation, **expert auto-suspended, on-call paged** |
| Customer-initiated refund flow | ✅ Request → policy eligibility → staff approval queue → Stage 5 reversing entry |
| Technical dashboard | ✅ `GET /v1/admin/analytics/technical` |
| Business dashboard | ✅ `GET /v1/admin/analytics/business` (balances from the ledger) |
| Review abuse signals | ✅ Per-user submission limit + repeated-reviewer flag |
| Support agent tooling | ✅ Admin complaints queue + resolution endpoint; `apps/admin` support console for complaints, refunds and verification |

---

## Verification

| Suite | Result |
|---|---|
| `RefundPolicyTest` | ✅ 5 — eligibility clamping, full-remaining, partial, fully-refunded, proportional expert reversal |
| `ReviewAbuseGuardTest` | ✅ 1 — threshold boundary |
| `RefundFlowTest` | ✅ 2 — file → duplicate refused → staff queue → approve → booking `REFUNDED` → review-after-refund refused → second decision refused; and stranger cannot request |
| `ComplaintEscalationTest` | ✅ 2 — CRITICAL suspends (asserted in the database) and pages; MEDIUM is the control |
| `AnalyticsEndpointsTest` | ✅ 1 — technical/business shape to staff, 403 to a customer |
| `AdminComplaintQueueTest` | ✅ 1 — staff queue + resolution; customer refused; closing needs a note; closed is not reopened |
| `apps/admin` | ✅ **59** tests, eslint + `tsc --noEmit` + `next build` green (support console + signed-in operator session) |
| Full backend suite | ✅ **194/194** on a fresh `popelry_test` |

---

## What was built

- **`review/`** — `ReviewService` (with the explicit refund guard and abuse controls) and
  `ComplaintService` (auto-suspend + paging). `OnCallPager` is a seam with a local adapter; a real
  paging provider is an operations decision.
- **`refund/`** — `RefundPolicy` (pure), `RefundRequestRepository`, `RefundRequestService` and
  `RefundRequestController`. A customer files a request; eligibility is computed from the money
  tables; staff approve, which routes through `PaymentService.refund` — the customer never reaches
  the ledger.
- **`analytics/`** — `TechnicalAnalyticsService` and `BusinessAnalyticsService`, both read-only
  aggregates of the owning tables. Balances come from the ledger, never from summing `payments`.
- **`apps/admin` support console** — `lib/support.ts` typed client + same-origin proxy routes for
  the complaints, refund-request and verification queues, with complaint resolution and refund
  approval/rejection. The refund action sends a boolean and a note, never an amount, so the console
  cannot choose how much money moves.

## Defect fixed

Refunding a `COMPLETED` booking called a `@Transactional` transition inside a `try/catch`, so the
rejected transition marked the surrounding transaction rollback-only and the refund itself was
rolled back — a refund that silently did nothing. `moveBookingToRefunded` now checks the state
machine before transitioning, and `COMPLETED`/`IN_PROGRESS → REFUNDED` are legal in the map. Found
by D3's end-to-end test; the full suite confirms the money path is otherwise unchanged.

---

## Open items

| # | Item | Why it is open |
|---|---|---|
| 1 | **Real paging adapter** | The `OnCallPager` seam and a local adapter exist; a PagerDuty/Opsgenie adapter needs an account |
| 2 | **Enterprise OIDC / SSO** | Sign-in is real — password + MFA, four cookies, role allow-list, server-side gate on every console route ([`ADMIN_PORTAL.md`](ADMIN_PORTAL.md)). Federating to a corporate IdP means the callback sets the session cookie instead of our route handler; until then the local IdP is the supported path |

---

*The trust and support stage is complete and tested end to end. What remains is one operations
adapter (paging) and an optional IdP swap in the console's sign-in, neither of which changes the
backend contract.*
