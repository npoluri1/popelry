# Model cards

*Stage 12, item G6. One versioned card per **enabled** provider. The register that says which
provider is actually enabled, with its DPA and residency decision: [`PROVIDER_GOVERNANCE.md`](PROVIDER_GOVERNANCE.md).
Security expectations per provider: [`MODEL_PROVIDER_SECURITY.md`](MODEL_PROVIDER_SECURITY.md).*

A model card exists so "which model answered this customer, and what is it allowed to do" is a
document, not a memory. Rules:

1. **A card is written before a provider is enabled**, and a provider with no card cannot be
   enabled — the register enforces the pairing.
2. **A card is versioned.** Bump the card version on any model, prompt, or tool-permission change;
   the version is recorded alongside `observability.model` on every intake so an incident can be
   tied to a card.
3. **Cards state limits, not aspirations.** Where something is unknown, the card says unknown.

Enablement state comes from `LLM_PROVIDER` / `LLM_FAILOVER_ORDER` in the AI platform
(`app/core/config.py`), which defaults to `mock` — the only provider enabled in every environment
today.

---

## Card MC-001 — `mock` (deterministic test provider)

| Field | Value |
|---|---|
| Card version | 1.0 (2026-10-05) |
| Provider / route | local — `app/providers/mock.py` |
| Model | n/a (rule-based responses; `llm_model` is not consulted) |
| Enabled | **Yes** — default for `local` and `test`; permitted nowhere else |
| Data egress | **None.** No network call leaves the process |

**Capabilities.** Deterministic intake classification, clarification questions and match summaries
in the shape the real providers return; clock- and seed-stable, which is what makes the safety
suite non-flaky.

**Limitations.** No reasoning, no multilingual nuance, no grounding beyond the backend catalogue
keys it echoes. Answers are structurally correct, never authoritative.

**Safety behaviour.** Same pipeline as every other route: PII detection/redaction, emergency
classification and halt, prompt-injection flagging, tool allowlist, and server-side re-validation
of the output (`app/safety/pipeline.py`). Because it cannot generate freely, its residual risk is
limited to *structure* — a wrong category key — which re-validation drops.

**Evaluation.** `tests/test_safety.py`, `tests/test_orchestrator_and_routes.py`,
`tests/test_matching.py` — the platform suite is 243 tests at 88.35 % coverage. Emergency and
injection cases asserted per prohibition (see the `G1` map in `tests/test_guardrail_prohibitions.py`).

**When to review:** on any change to the safety pipeline.

---

## Card MC-002 — `anthropic` (Claude)

| Field | Value |
|---|---|
| Card version | 0.9 — **draft, not enabled for customer traffic** |
| Provider / route | `app/providers/anthropic.py`, Messages API |
| Model | configurable; default id `claude-sonnet-4-5` (`LLM_MODEL`) |
| Enabled | **No** — blocked by [`PROVIDER_GOVERNANCE.md`](PROVIDER_GOVERNANCE.md) until DPA + residency are signed |
| Data egress | To Anthropic, Inc. — US region unless a residency routing decision says otherwise |

**Capabilities (expected).** Multilingual intake classification and summarisation, clarification
question generation, match explanation drafting — all as *proposals* re-validated server-side.

**Limitations.** No access to customer identity documents (tools do not permit it); cannot reach
payments, the ledger, or booking state (`AI_GUARDRAILS.md` §5 tool permissions). Output must never
be shown unlabelled: AI is always labelled (non-negotiable rule 6).

**Safety behaviour.** Full pipeline; injection detection at intake, PII redacted in both
directions, output re-validated against the catalogue before use. Cost ceilings per request and
per day (`llm_daily_cost_ceiling_minor`) — an unthrottled model endpoint is a billable DoS vector.

**Residency:** pending (see register). **DPA:** pending signature — [EXTERNAL].

**Evaluation:** to be recorded against the red-team corpus (`G8`) before enablement.

**When to review:** before first enablement, then every 6 months or on any model version change.

---

## Card MC-003 — `openai` (GPT)

| Field | Value |
|---|---|
| Card version | 0.9 — **draft, not enabled for customer traffic** |
| Provider / route | `app/providers/openai.py`, Chat Completions |
| Model | configurable via `LLM_MODEL` |
| Enabled | **No** — blocked by [`PROVIDER_GOVERNANCE.md`](PROVIDER_GOVERNANCE.md) |
| Data egress | To OpenAI, LLC — US region unless a residency routing decision says otherwise |

**Capabilities / Limitations / Safety:** as MC-002, with zero-data-retention requested where the
tier offers it, keys scoped per environment, and the consumer product explicitly out of bounds
(`MODEL_PROVIDER_SECURITY.md` §2).

**Residency:** pending. **DPA:** pending signature — [EXTERNAL].

**When to review:** before first enablement, then every 6 months or on any model version change.

---

## Cards deliberately not written

`deepseek`, `gemini` and any other candidate appear in `MODEL_PROVIDER_SECURITY.md` as *options*.
An option has no card because a card is written at enablement review, not at brainstorming — and
the register is what keeps "considered" from being read as "enabled".

---

## Change control

A card version bump is a change under `COMPLIANCE_MATRIX.md` §7: recorded, reviewed, and traceable
to the intake observability record (`observability.model` + `prompt_version`) that produced it.
