# Emergency numbers — maintained source

*Stage 9, item E5. Machine-readable half: `services/backend/src/main/resources/emergency-numbers.json`.*

A wrong emergency number is one of the few values in this system that can physically hurt someone.
This document is the record of **what the right number is, where that came from, and when a human
last checked it**. The JSON file above is its machine-readable twin; the two are updated together,
and `POST /v1/admin/emergency/reconcile` only stamps `country_config.emergency_verified = TRUE`
when the database agrees with the JSON.

## Rules

1. **Nothing is verified by matching the database against itself.** The reference lives outside
   `country_config` for exactly this reason.
2. **Verification is the output of a comparison, never an input.** There is no endpoint that marks
   a country verified without comparing it to this reference.
3. **A mismatch makes the row unverified**, whatever it said before. The columns record a fact
   about a comparison, not an opinion about a row.
4. **Re-check cadence: every 6 months, and immediately on any civil-defence change.** The
   `last_checked` date in the JSON is the last time a person confirmed the number against the
   source cited below.

## India (`IN`)

| Service | Number | Source | Last checked |
|---|---|---|---|
| All-in-one emergency | **112** | National Emergency Response Support System (NERSS), Government of India — 112 is the single universal emergency number | 2026-10-05 |
| Fire | **101** | National fire service short code, widely published by state fire services | 2026-10-05 |
| Ambulance | **108** | State emergency ambulance services (EMRI/108) across the launched states | 2026-10-05 |
| Women helpline | **181** | Women Helpline (One Stop Centre scheme), Ministry of Women & Child Development | 2026-10-05 |

## Singapore (`SG`)

| Service | Number | Source | Last checked |
|---|---|---|---|
| Police | **999** | Singapore Police Force emergency line | 2026-10-05 |
| Fire / Ambulance | **995** | Singapore Civil Defence Force (SCDF) — one number covers both | 2026-10-05 |

## Changing a number

1. Update this document: the number, the source, and today's date under *Last checked*.
2. Update `emergency-numbers.json` to match — same keys, same values, same `last_checked`.
3. Run `POST /v1/admin/emergency/reconcile` (COMPLIANCE, ADMIN, SUPER_ADMIN or COUNTRY_ADMIN).
   Matching countries become verified; a country you forgot to update becomes **unverified**, which
   is the system telling you the two halves disagree.
4. The run is written to `audit_logs` as `EMERGENCY_NUMBERS_RECONCILED`.

## Why `country_config.emergency_verified` exists

The intake path reads `emergency_numbers` on every emergency response (see `IntakeService`), and
V13 added `emergency_verified`, `emergency_verified_at`, `emergency_verified_by` and
`emergency_source` so "never checked" and "checked and found stale" are distinguishable by a query
alone — plus a partial index over the unverified rows so they are cheap to alert on.

Related: [`INCIDENT_RESPONSE.md`](INCIDENT_RESPONSE.md) §3 (a wrong number reaching a customer),
`COMPLIANCE_MATRIX.md` §4.
