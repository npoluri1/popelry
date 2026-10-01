# Stage 9 Status — Security, Privacy, Compliance

> Verification report for the security and compliance stage. Read alongside
> [`STAGE_5_STATUS.md`](STAGE_5_STATUS.md) and [`STAGE_8_STATUS.md`](STAGE_8_STATUS.md).

---

## Verdict

**Partial — consent and audit are real and enforced in the database; the retention, CI-gate and
external-assessment halves are not done.**

`DELIVERY_PLAN.md` defines the gate as: *zero high-severity findings. RDS-public-access check blocks
the pipeline. Legal sign-off on payment flow and residency.*

| Deliverable | State |
|---|---|
| CI security gates live and blocking | ⚠️ Gates exist (`make scan`, gitleaks + trivy, `db-check`) but are not proven blocking on every path |
| Consent store operational | ✅ Purpose-bound, versioned, revocable, append-only trail |
| Retention jobs running | ❌ `COMPLIANCE_MATRIX.md` §4 defines retention; no job enforces it |
| PDPA / DPDP controls implemented | ⚠️ Consent and audit are the parts that exist; subject-rights tooling is not built |
| Audit logging append-only | ✅ Enforced by database trigger, not convention |
| Incident response runbooks | ❌ Not written |
| Penetration test scheduled | ❌ Not scheduled |
| Emergency routing per country | ⚠️ Emergency detection exists (Stage 3); per-country number verification is open |

---

## What was built

- **Consent (`consent/`)** — `ConsentController` / `ConsentService`. Withdrawal appends a new
  record rather than mutating the old one; `current()` derives the effective state. An unknown
  purpose is refused (400), never silently stored, so a consent cannot exist for a purpose the code
  does not understand. Covered by `ChatReviewConsentFlowTest`.
- **Audit (`common/audit/`)** — `audit_logs` is append-only, enforced by trigger; every money and
  state change writes a row (actor, before, after, reason, IP/device). This is what makes the
  ledger's own append-only rules and the booking state machine auditable rather than merely
  correct.
- **Auth hardening** — RS256 tokens, rotating refresh with reuse detection and family revocation,
  MFA for privileged roles (Stage 1). The webhook transport added in Stage 5 verifies HMAC in
  constant time and refuses unconfigured schemes.

---

## Open items

| # | Item | Why it is open |
|---|---|---|
| 1 | **Retention jobs** | No scheduled job deletes or anonymises data per `COMPLIANCE_MATRIX.md` §4 |
| 2 | **Blocking CI security gates** | The scanners are wired but their blocking behaviour is not demonstrated end to end |
| 3 | **Data-subject rights tooling** | Export and erasure flows are not implemented |
| 4 | **Penetration test** | External, and a launch precondition |
| 5 | **Incident response runbooks** | Per-regime notification timelines written but not operationalised |
| 6 | **Service-to-service auth** | ✅ Closed 2026-10-01 — `InternalServiceAuthFilter` requires a constant-time shared token (`X-Internal-Call`) on every `/internal/**` path except `/internal/dev/**`. A blank token refuses every call, so an unconfigured environment fails loudly. mTLS remains the stronger option for a later pass |
| 7 | **Rate limiting** | ✅ Enforced for intake (per-IP anonymous, per-user authenticated), booking creation and chat send — Redis fixed-window (`common/ratelimit/`). Fails open with a warning when Redis is unreachable |
| 8 | **Data residency** | Per-country decision still open (`docs/README.md`, `COMPLIANCE_MATRIX.md`) |

---

*Consent and audit are covered by `ChatReviewConsentFlowTest`. Items 1–5 are primarily process and
configuration work; item 6 is the one with a live security consequence.*
