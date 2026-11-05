# Incident response — runbooks

*Stage 9, item E4. Companion to `SECURITY_THREAT_MODEL.md` (threats, topology) and
`COMPLIANCE_MATRIX.md` §6 (notification timelines). Linked from `docs/README.md`.*

A runbook is written so the person on call at 03:00 does not have to think. Each one is:
**detect → contain → preserve → notify → recover → review**, with the decision that only a human
may make called out explicitly. Nothing here can be executed by the AI organisation alone — an
incident declaration, a customer notification, and any statement to a regulator are on the human's
side of the line (`AI_ORG_MASTER_TEMPLATE.md` §I.3, hard stops S8/S9).

---

## 0. Roles and escalation

| Role | Held by | First action in any incident |
|---|---|---|
| **Incident commander (IC)** | on-call engineer, then staff eng | Owns the timeline; declares severity; freezes risky deploys |
| **Compliance lead** | human (policy analyst) | Owns authority notification and the clock in §6 of `COMPLIANCE_MATRIX.md` |
| **Comms owner** | human (support lead) | Owns customer-facing wording; nobody else posts publicly |
| **Scribe** | whoever is not IC | Maintains the incident log with timestamps (UTC) |

**Severity**

| Sev | Definition | Examples | Page |
|---|---|---|---|
| SEV1 | Money, safety, or personal data is at risk right now | Ledger imbalance, wrong emergency number served, PII exposure, auth bypass | Immediate, all hands |
| SEV2 | Core flow broken for everyone | Booking create failing, payments down, chat gateway down | On-call within 15 min |
| SEV3 | Degraded or partial | One locale broken, a dashboard wrong, retry storms | Next business day |
| SEV4 | Cosmetic | Copy, layout, non-blocking lint | Backlog |

**Declared by a human.** The AI organisation may detect, triage, contain and draft; the declaration
of a security incident, the decision to notify an authority, and the wording sent to customers are
hard stops.

---

## 1. Security breach or data leak (unauthorised access to personal data)

**Suspected when:** an access log shows a subject read by a principal that is not them; a token
appears in a log, bundle or screenshot; an alert on `audit_logs` reads an unusual export volume; a
researcher reports an IDOR.

1. **Contain.** Revoke the affected session families (`/v1/auth/sessions` revoke, or rotate
   `DEV_TOKEN_SECRET`/`JWT` keys if a signing key is implicated). Disable the offending credential,
   not the feature. If an auth path is suspect, put it behind a feature flag off.
2. **Preserve.** `audit_logs` is append-only — do not attempt to edit it. Snapshot relevant app
   logs, the CloudTrail/GuardDuty trail, and DB query logs to the incident bucket *before* anyone
   starts "cleaning up". Note every snapshot with a UTC timestamp.
3. **Scope.** Which subjects, which fields, which window? Query `data_requests`/`audit_logs` for
   the actor and the time range. The answer is required before any notification wording is drafted.
4. **Notify (human decision).** Compliance lead decides notification using
   `COMPLIANCE_MATRIX.md` §6 — **the shortest applicable window wins** (72 h under GDPR/DPDP-class
   regimes; Singapore PDPC as soon as practicable where significant harm is likely). Notify the
   Data Protection Board / PDPC / lead SA as applicable. Customer notice wording is the comms
   owner's.
5. **Recover.** Patch the path, add the regression test that fails on the original request, then
   restore normal operation. A fix with no test is not a fix.
6. **Review.** Post-incident review within 72 hours; corrective actions tracked to closure with an
   owner and a date (`COMPLIANCE_MATRIX.md` §7).

**Never:** delete data to "limit the leak" (it destroys evidence and is itself a records offence),
or pay a ransom (hard stop).

---

## 2. Data leak *by us* — export or erasure misuse

**Suspected when:** a DSAR export was generated for the wrong subject, or an erasure ran against an
account that did not request it.

1. Stop the path: the privacy endpoints are a small surface (`PrivacyController`) — flag it off
   first, investigate second.
2. Identify the request ids from `data_requests` (every export carries `request_id`, echoed to the
   UI) and the actor from `audit_logs`.
3. If the export was fetched, treat as §1 from step 3. If it was generated but never fetched,
   sweep it: exports are written to a bucket with a TTL (`popelry.privacy.dsar.export-ttl-hours`).
4. Erasure of the wrong account cannot be un-done: financial and audit rows survive by design, so
   the profile must be rebuilt from backups under the compliance lead's direction, and the affected
   customer is contacted by a human.

---

## 3. Wrong emergency number served (SEV1)

**Suspected when:** a customer reports a number that does not connect, or
`country_config.emergency_verified = FALSE` for a market serving traffic, or the reconcile job
reports a mismatch.

1. **Contain immediately.** Run `POST /v1/admin/emergency/reconcile` — a mismatch makes the country
   unverified. Point the intake emergency response at the universal number only (112 in India, 995
   in Singapore) until the reference is corrected.
2. **Correct the source, not the row.** Update `docs/EMERGENCY_NUMBERS.md` *and*
   `emergency-numbers.json` together, then reconcile again. Changing only the database row leaves
   the reference disagreeing and the next reconcile will revert it.
3. **Notify.** Any customer who received a wrong number is contacted by a human, with the correct
   number, as a priority — this is a safety incident, not a support ticket.
4. **Review** within 72 hours: how the value drifted, why the mismatch index did not alert sooner.

---

## 4. Payment webhook compromise or ledger imbalance (SEV1)

**Suspected when:** webhook signature verification fails repeatedly for a provider whose secrets are
valid; `LEDGER_IMBALANCE` appears; the dead-letter queue drains unexpectedly; a payout figure
disagrees with the ledger.

1. **Freeze money movement.** Disable capture and payouts (provider dashboard *and* config flag).
   Refunds and top-ups stop too. The ledger is append-only — correct with reversing entries only,
   never an UPDATE (non-negotiable rule 10).
2. **Rotate.** Rotate the provider webhook secrets (`RAZORPAY_WEBHOOK_SECRET`, `STRIPE_WEBHOOK_SECRET`)
   in the provider dashboard and in config; invalidate any API keys that appear in the timeline.
3. **Preserve** the provider's event ids and our `webhook_events` rows (dead-letter included) —
   they are the reconciliation source.
4. **Reconcile** against the provider's own dashboard/export, transaction by transaction, with a
   second person checking the totals. Record findings as reversing entries where we are wrong.
5. **Notify (human).** Compliance lead decides on regulator/customer notification; finance decides
   on customer make-goods. Never tell a customer "your money is safe" before the reconciliation
   finishes.
6. **Review** within 72 hours; the signature-verification and idempotency paths each get a
   regression test from the actual event payload (redacted).

---

## 5. AI guardrail bypass (SEV1 if it reached a tool, a price or a booking)

**Suspected when:** a prompt reached a prohibited tool, produced an unlabelled "professional
advice" answer, evaded the emergency halt, or a red-team report lands.

1. **Contain.** Disable the affected tool in the tool allowlist (configuration, not code) or the
   affected provider route. LLM output is a proposal — the server re-validation layer is the back
   stop, so failing the request closed is safer than serving an unvalidated answer.
2. **Preserve.** Capture the exact prompt, model, provider, route version and the re-validation
   notes (`observability.revalidation_notes`). Redact PII before storing — the incident record
   itself must not become a second leak.
3. **Classify** against `AI_GUARDRAILS.md` §1: which prohibition, which test is missing.
4. **Fix = test.** Add the attack to the injection corpus (`tests/test_injection_corpus.py`) and a
   blocking test for the prohibition (`G1` map). The gate must fail before the fix and pass after;
   that pair *is* the closure criterion.
5. **Notify.** If a customer received an unsafe answer, a human contacts them and says plainly
   that it was AI-generated and wrong. AI is always labelled — the label never gets removed to
   make an incident look smaller.
6. **Review** within 72 hours; provider governance records updated (`docs/PROVIDER_GOVERNANCE.md`).

---

## 6. Denial of service / platform outage (SEV2)

**Suspected when:** error rate or p95 latency alarms fire; the intake path rate-limits at scale;
a dependency (Postgres, Redis, LocalStack, the AI platform) is refusing connections.

1. **Contain:** scale or shed load — WAF rate rules, then the existing per-IP/per-user limits
   (`common/ratelimit/`, fails open with a warning when Redis is unreachable — check that warning
   is not the cause). Roll back the last deploy if the onset matches it.
2. **Check dependency health first:** `docker compose ps` locally; RDS/ElastiCache/ECS in AWS. Half
   the outage post-mortems start with "the app was fine".
3. **Preserve** metrics and traces for the window; do not restart away the evidence (capture logs
   first, then restart).
4. **Communicate:** status wording is the comms owner's; engineering supplies facts only.
5. **Recover**, then **review** within 72 hours with the latency/error graphs attached.

---

## 7. Secrets or credentials exposed in the repository (SEV1)

**Caught by:** the blocking `secrets` gate in CI (gitleaks scans working tree *and* history).

1. **Rotate first, rewrite second.** Assume the secret is live: rotate the key in the provider,
   then purge the commit (`git filter-repo` / force-push with coordination) — history rewriting
   without rotation accomplishes nothing.
2. Revoke any session/token issued with it; if it was a signing key, rotate and force re-auth.
3. The CI gate failing is the control working: do not "fix the build" by disabling the scan
   (hard stop).
4. Review: how it got committed (local dev config? an `.env` copied in?), and whether
   `.gitleaks.toml` needs an allow-list entry for a *test* fixture rather than a suppression.

---

## 8. Common close-out

Every incident ends with, within **72 hours**:

- a written timeline (UTC) of what was detected, decided and done, and by whom;
- at least one regression test or gate that fails on the original incident;
- tracked corrective actions with owners;
- the notification decision recorded — including the decision **not** to notify and why.

Notification timelines by jurisdiction: `COMPLIANCE_MATRIX.md` §6. Threat context:
`SECURITY_THREAT_MODEL.md`. The 10 hard stops that cannot be overridden by schedule pressure:
`AI_ORG_MASTER_TEMPLATE.md` §I.3.
