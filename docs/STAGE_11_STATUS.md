# Stage 11 Status — Pilot

> Verification report for the pilot stage. Read alongside [`STAGE_5_STATUS.md`](STAGE_5_STATUS.md)
> and [`STAGE_9_STATUS.md`](STAGE_9_STATUS.md).

---

## Verdict

**Not started, and not startable yet.** This stage is operations, not engineering, but it depends on
engineering and legal gates that are open.

`DELIVERY_PLAN.md` defines the gate as: *the first real paid consultation completes end to end —
intake, match, call, server-timed billing, ledger posting, payout. Nothing else counts.*

| Deliverable | State |
|---|---|
| Expert recruitment: 20–50 India, 10–20 Singapore | ❌ Not started (Operations) |
| 100–300 real users | ❌ Not started |
| Real payment rails | ❌ Provider SDK adapters are open (`STAGE_5_STATUS.md` item 2); the inbound webhook transport is done |
| Real payouts | ❌ No payout run (`STAGE_5_STATUS.md` item 4) |
| Live monitoring, daily metric review | ❌ Dashboards are open (`STAGE_8_STATUS.md` item 4) |

---

## What must be true before the pilot can start

This is the honest ordering. Each is elsewhere in the docs; it is restated here because the pilot
gate depends on all of them at once.

1. **Payments.** Outbound provider integration and a payout run. Inbound capture is verified and
   idempotent, so the money-path invariants hold; what is missing is the calls out to the provider.
2. **Calls.** Stage 7 is not started, and the pilot gate names a call. Chat completing is not a
   substitute for the gate as written.
3. **Legal.** India PA / Singapore PSA positions and the privacy review (`docs/README.md`,
   "Outstanding Before Launch"). Counsel from Week 1, not Week 11.
4. **Liquidity.** Experts *and* customers in the same category. Wave 1 exists for this reason.
5. **Observability.** Technical and business dashboards, so the daily review has numbers.
6. **Competitor gap study** (R1) and **unit economics** — the two parallel workstreams that can stop
   the project independently of engineering quality.

---

## The one thing that counts

> The first real paid consultation completing end to end. Downloads, signups and demo bookings are
> not evidence.

---

*No code verification is possible for this stage; it is measured in real transactions. It should not
be marked started until items 1–5 above are true.*
