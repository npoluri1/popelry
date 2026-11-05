# Stage 12 Status — AI Guardrails, Responsible AI & Model Governance

> Verification report for the model-governance stage. Read alongside
> [`AI_GUARDRAILS.md`](AI_GUARDRAILS.md), [`MODEL_PROVIDER_SECURITY.md`](MODEL_PROVIDER_SECURITY.md),
> [`MODEL_CARDS.md`](MODEL_CARDS.md), [`PROVIDER_GOVERNANCE.md`](PROVIDER_GOVERNANCE.md)
> and [`STAGE_3_STATUS.md`](STAGE_3_STATUS.md).

---

## Verdict

**Partial — every provable control is built and tested; the gate itself is a human act that has not
happened yet.**

`DELIVERY_PLAN.md` defines the gate as: *a red-team pass finds no guardrail bypass that reaches a
tool, a price, or a booking; every enabled provider has a signed DPA and a recorded residency
decision; PII redaction is verified in both directions.*

Both halves that code can own are now closed. The provider half is satisfied by construction — the
only enabled provider is `mock`, which has no processor and no egress, so there is no DPA to sign
yet. What remains is the red-team pass, which cannot be written by the same team that wrote the
controls.

| Deliverable | State |
|---|---|
| Every §1 prohibition has a **blocking** test | ✅ `tests/test_guardrail_prohibitions.py` — 15 tests. `RULE_TESTS` maps all ten rules; two meta-tests make the map bidirectional, so renaming or deleting a test fails the suite |
| PII redaction extended (keys, tokens, passwords, addresses, in and out) | ✅ `tests/test_pii_corpus.py` — 46 tests over the inbound and outbound corpora |
| Prompt-injection detection vs a maintained attack corpus | ✅ `tests/test_injection_corpus.py` — 7 tests, so an attack that stops being detected is a red build |
| Rationale / model card per enabled provider | ✅ `MODEL_CARDS.md` — MC-001 for `mock` (the only enabled provider); MC-002/MC-003 drafts blocked on their DPAs; unconsidered providers deliberately have no card |
| Provider governance: DPA, residency, DPIA, register | ✅ `PROVIDER_GOVERNANCE.md` — dated register; `mock` complete, `anthropic`/`openai` explicitly ❌ not enabled until their rows fill |
| Self-evaluation gate where AI output reaches a user | ✅ `app/safety/self_evaluation.py` + `tests/test_self_evaluation.py` — 14 tests; failing output is withheld, not returned |
| Guardrail coverage reporting | ✅ `app/safety/metrics.py` serves `GET /internal/v1/guardrails/metrics` — totals, kinds and per-kind counts (`tests/test_guardrail_metrics.py`, 7 tests) |
| Red-team pass | ❌ **Not run** — this is the gate, and it is `[EXTERNAL]` |

**What "partial" costs you:** nothing in the model layer is unasserted. What it does not buy is the
assurance that a determined attacker cannot find a gap the corpus does not contain. The corpora are
maintained sets, not exhaustive ones, which is exactly the gap the red-team pass exists to probe.

---

## What was built

- **Safety pipeline (Stage 3).** Per request: PII detection, safety classification, prompt-injection
  detection, output validation, and **server re-validation** of anything the model proposed. Rule 4
  (LLM suggests, server decides) is enforced by re-checking model output rather than trusting it.
- **Emergency halt.** `422 EMERGENCY_DETECTED` with local numbers and `flow_halted: true`, no
  classification and no ranking. Tested.
- **Regulated-domain handoff** to a human expert with a disclaimer, and **mandatory AI disclosure**
  (`disclosure: ai_assistant`) that the UI renders from the payload rather than hard-coding.
- **Tool-permission audit** — `ai_actions` records attempted tool use, including denials, so the
  allowlist is inspectable after the fact. Rule 6's test asserts the *allowlist* is the control: a
  tool absent from the map is a capability the model does not have.
- **Provider neutrality.** The gateway abstracts the model provider; swapping providers is
  configuration. This is what makes the governance work in this stage tractable rather than a
  rewrite — and why the register can hold one row while three providers are merely candidates.
- **Structural prohibitions asserted as structure.** Rule 5 (no discrimination) is tested by showing
  the intake schema has no field to discriminate on; rule 8 (cite retrievals) by showing no external
  retrieval tool exists. An assertion that fails when the structure changes is still blocking.

---

## Verification

| Suite | Result |
|---|---|
| `test_guardrail_prohibitions.py` | ✅ 15 — ten rules, one test per rule, two meta-tests on the map |
| `test_pii_corpus.py` | ✅ 46 — inbound + outbound redaction classes |
| `test_injection_corpus.py` | ✅ 7 — maintained attack set |
| `test_self_evaluation.py` | ✅ 14 — the gate withholds failing output |
| `test_guardrail_metrics.py` | ✅ 7 — counters, reset, snapshot shape |
| `test_safety.py` | ✅ 42 — pipeline behaviour, emergency halt, disclosure |
| **Full platform suite** | ✅ **243 passing**, 0 failures, 88.35% coverage (gate: 70%) |

---

## Open items

| # | Item | Why it is open |
|---|---|---|
| 1 | **Red-team pass (G8)** | The stage gate. Independent attackers, the chosen provider, live traffic conditions — `[EXTERNAL]` |
| 2 | **Provider DPAs + residency decisions** | Blocking for `anthropic` and `openai`; `mock` needs none. Counsel, not code — `[EXTERNAL]` |
| 3 | **DPIA entries** | For whichever provider is enabled first — `[EXTERNAL]` |
| 4 | **Card + re-evaluation for a real provider** | MC-002/MC-003 are 0.9 drafts; they cannot reach 1.0 until 1 and 2 close |

Items 2–4 are the *same* work as `PROVIDER_GOVERNANCE.md`'s enablement rule, not extra scope: the
register says a provider with an incomplete row does not serve customer data, and the route falls
back to `mock`. The platform is therefore compliant today by running the provider that needs no
paperwork.

---

*Evaluation: `python -m pytest` in `services/ai-platform` — 243 passing, 88.35% coverage. Stage 9
audits the platform's compliance; Stage 12 audits the model layer's policy and its providers —
separate gates because they fail differently.*

## External Gates (Not Implementable by Code)
- [EXTERNAL] Model provider DPAs / residency / DPIA sign-off (`PROVIDER_GOVERNANCE.md`)
- [EXTERNAL] Independent red-team pass with no bypass to tool / price / booking (G8)