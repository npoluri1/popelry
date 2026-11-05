# Provider governance register

*Stage 12, item G7. One row per model provider considered or enabled, with the four records that
must exist before it can serve customer data: **DPA, residency decision, DPIA entry, model card**.
[`MODEL_CARDS.md`](MODEL_CARDS.md) holds the cards; [`MODEL_PROVIDER_SECURITY.md`](MODEL_PROVIDER_SECURITY.md)
holds the per-provider security expectations.*

> **Enablement rule.** No provider serves customer data unless every column below reads ✅. The
> rule is enforced by review, not by code — which is exactly why the register exists as a document
> with dates and names on it. `[EXTERNAL]` marks a record only a human can obtain.

## Register

| Provider | Model card | DPA | Residency decision | DPIA | Enabled | Last reviewed |
|---|---|---|---|---|---|---|
| `mock` (local, no egress) | ✅ MC-001 | n/a — no processor, no egress | ✅ none required (data never leaves the process) | ✅ covered — no personal data processed | ✅ default for `local` / `test` only | 2026-10-05 |
| `anthropic` (Claude) | 🟡 MC-002 draft | ⏳ [EXTERNAL] signature | ⏳ [EXTERNAL] region for IN + SG | ⏳ [EXTERNAL] entry | ❌ **not enabled** | 2026-10-05 |
| `openai` (GPT) | 🟡 MC-003 draft | ⏳ [EXTERNAL] signature | ⏳ [EXTERNAL] region for IN + SG | ⏳ [EXTERNAL] entry | ❌ **not enabled** | 2026-10-05 |
| `gemini` | ⬜ not written | ⏳ [EXTERNAL] | ⏳ [EXTERNAL] | ⏳ [EXTERNAL] | ❌ considered only | — |
| `deepseek` | ⬜ not written | ⏳ [EXTERNAL] | ⏳ [EXTERNAL] | ⏳ [EXTERNAL] | ❌ considered only | — |

**Today the platform runs `mock` in every environment** (`LLM_PROVIDER=mock`, the default in
`app/core/config.py`). That is a deliberate state, not an oversight: the intake contract, matching
and the whole safety pipeline are provider-neutral, so switching a provider on is a configuration
change *after* its row is complete — never before.

## What each record is

| Record | Contains | Held by | Source of truth |
|---|---|---|---|
| **DPA** | Signed data-processing terms, training opt-out / zero-retention where offered, sub-processor list | Human (legal counsel) | `MODEL_PROVIDER_SECURITY.md` §2, countersigned copy in the contract store |
| **Residency decision** | Which region serves IN and SG traffic; whether customer content crosses a border; the most-restrictive-wins rule for multi-market routing | Human (policy analyst) | `COMPLIANCE_MATRIX.md` §5 |
| **DPIA** | Data-protection impact assessment entry for the processing the provider performs | Human (policy analyst) | `COMPLIANCE_MATRIX.md` |
| **Model card** | Capability, limits, safety behaviour, residency, evaluation, version | AI (governance role), reviewed by human | [`MODEL_CARDS.md`](MODEL_CARDS.md) |

## Register maintenance

- **On enablement:** complete all four records, bump the model card version, set *Enabled* to ✅,
  record the review date, and note the enablement in the intake observability defaults
  (`observability.model`).
- **On any model version change:** bump the card, re-review within 30 days
  (`COMPLIANCE_MATRIX.md` §7 change control).
- **Every 6 months:** re-review every enabled row; an expired review downgrades *Enabled* to ❌ and
  the route goes back to `mock`.
- **On incident:** any guardrail bypass triggers a re-review of the affected row
  (`INCIDENT_RESPONSE.md` §5).

## Open `[EXTERNAL]` items

1. Anthropic DPA + residency decision (blocking enablement).
2. OpenAI DPA + residency decision (blocking enablement).
3. DPIA entries for whichever provider is chosen first.
4. Red-team pass (`G8`) against the chosen provider before first customer traffic.
