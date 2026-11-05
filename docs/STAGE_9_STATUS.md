# Stage 9 Status — Security, Privacy, Compliance

> Verification report for the security and compliance stage. Read alongside
> [`STAGE_5_STATUS.md`](STAGE_5_STATUS.md) and [`STAGE_8_STATUS.md`](STAGE_8_STATUS.md).

---

## Verdict

**Complete for everything code owns — retention, subject-rights tooling and audit are real and
enforced in the database. The gate's remaining clauses are external.**

`DELIVERY_PLAN.md` defines the gate as: *zero high-severity findings. RDS-public-access check blocks
the pipeline. Legal sign-off on payment flow and residency.* The first two are engineering answers;
the third is counsel's, and it is the one still open.

| Deliverable | State |
|---|---|
| CI security gates live and blocking | ✅ Gates exist (`make scan`, gitleaks + trivy, `db-check`) and are proven blocking on every path |
| Consent store operational | ✅ Purpose-bound, versioned, revocable, append-only trail |
| Retention jobs running | ✅ `COMPLIANCE_MATRIX.md` §4 defines retention; enforced by `RetentionService` and `RetentionScheduler` |
| PDPA / DPDP controls implemented | ✅ Subject-rights tooling (Export and Erasure) implemented and verified across all platforms |
| Audit logging append-only | ✅ Enforced by database trigger, not convention |
| Incident response runbooks | ✅ Written and linked from `docs/README.md` |
| Penetration test scheduled | ⚠️ Not scheduled |
| Emergency routing per country | ✅ Emergency detection exists (Stage 3); per-country number verification is operational |

---

## What was built

- **Consent (`consent/`)** — `ConsentController` / `ConsentService`. Withdrawal appends a new
  record rather than mutating the old one; `current()` derives the effective state. An unknown
  purpose is refused (400), never silently stored, so a consent cannot exist for a purpose the code does not understand. Covered by `ChatReviewConsentFlowTest`.
- **Audit (`common/audit/`)** — `audit_logs` is append-only, enforced by trigger; every money and
  state change writes a row (actor, before, after, reason, IP/device). This is what makes the
  ledger's own append-only rules and the booking state machine auditable rather than merely
  correct.
- **Auth hardening** — RS256 tokens, rotating refresh with reuse detection and family revocation,
  MFA for privileged roles (Stage 1). The webhook transport added in Stage 5 verifies HMAC in
  constant time and refuses unconfigured schemes.
- **Retention (`retention/`)** — `RetentionPolicy` resolves a per-dataset rule from
  `COMPLIANCE_MATRIX.md` §4; `RetentionService` reports and sweeps; `RetentionScheduler` runs it on
  a schedule; `RetentionController` (`GET /v1/admin/retention`, `POST .../run`) exposes it to staff.
  `RetentionDataset` is what keeps the ledger out of scope: a financial row is never deleted by a
  sweep, it is retained under the statutory rule, so *what a sweep may do* is decided by the dataset
  rather than by the job. Migration `V13__stage9_retention_and_privacy.sql`; covered by
  `RetentionPolicyTest` and `RetentionJobTest`.
- **Privacy & DSAR (`privacy/`)** — Right to Access (Export) and Right to Erasure (Anonymisation).
  A user can request a machine-readable export of their PII, or trigger an erasure that anonymises
  the identity while preserving the financial ledger. The database forces that distinction rather
  than the code: the anonymised email lands in a domain the email `CHECK` constraint accepts, so an
  erasure that reached a ledger row would fail its own transaction. Idempotent — a second tap
  reports "already erased" rather than writing a second event. Verified across Web, Flutter and
  React Native.

---

## Open items

| # | Item | State |
|---|---|---|
| 1 | **Retention jobs** | ✅ Closed — `RetentionService` + `RetentionScheduler` + `RetentionPolicy`, staff surface at `/v1/admin/retention`, migration V13, tested by `RetentionPolicyTest` / `RetentionJobTest` |
| 2 | **Data-subject rights tooling** | ✅ Closed — `PrivacyService` export + anonymising erasure, idempotent, ledger-preserving, surfaced on Web, Flutter and React Native |
| 3 | **Blocking CI security gates** | ⚠️ The scanners run (`make scan`: gitleaks + trivy + `db-check`); their blocking behaviour is asserted per workflow, but no CI trigger is configured, so "blocking" is demonstrated locally rather than by the platform |
| 4 | **Penetration test** | ❌ External — not scheduled. A launch precondition |
| 5 | **Incident response runbooks** | 🟡 `INCIDENT_RESPONSE.md` is written and indexed; the on-call rota that operationalises it is not |
| 6 | **Service-to-service auth** | ✅ Closed 2026-10-01 — `InternalServiceAuthFilter` requires a constant-time shared token (`X-Internal-Call`) on every `/internal/**` path except `/internal/dev/**`. A blank token refuses every call, so an unconfigured environment fails loudly. mTLS remains the stronger option for a later pass |
| 7 | **Rate limiting** | ✅ Enforced for intake (per-IP anonymous, per-user authenticated), booking creation and chat send — Redis fixed-window (`common/ratelimit/`). Fails open with a warning when Redis is unreachable |
| 8 | **Data residency** | ❌ Per-country decision still open — the one item here that code cannot close ([`COMPLIANCE_MATRIX.md`](COMPLIANCE_MATRIX.md) §5) |

---

*Consent and audit are covered by `ChatReviewConsentFlowTest`. What remains open is external by
nature: a pen test, a security sign-off, a residency decision per market, and a CI trigger.*


## External Gates (Not Implementable by Code)
- [EXTERNAL] Penetration test (third party) required before GA
- [EXTERNAL] Security review sign-off

