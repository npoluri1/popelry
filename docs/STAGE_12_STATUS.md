# Stage 12 Status — AI Guardrails, Responsible AI & Model Governance

> Verification report for the model-governance stage. Read alongside
> [`AI_GUARDRAILS.md`](AI_GUARDRAILS.md), [`MODEL_PROVIDER_SECURITY.md`](MODEL_PROVIDER_SECURITY.md)
> and [`STAGE_3_STATUS.md`](STAGE_3_STATUS.md).

---

## Verdict

**Partial — much of the enforcement already exists in the AI platform; the provable-controls half is
not done.**

`DELIVERY_PLAN.md` defines the gate as: *a red-team pass finds no guardrail bypass that reaches a
tool, a price, or a booking; every enabled provider has a signed DPA and a recorded residency
decision; PII redaction is verified in both directions.*

| Deliverable | State |
|---|---|
| Every §1 prohibition has a **blocking** test | ⚠️ The safety pipeline, emergency halt and disclosure are tested; a prohibition-by-prohibition mapping with blocking tests is not complete |
| PII redaction extended (keys, tokens, passwords, addresses, in and out) | ⚠️ Detection and redaction exist; the extended corpus and the outbound direction are not verified |
| Prompt-injection detection vs a maintained attack corpus | ⚠️ Injection detection exists; there is no maintained corpus with a regression gate |
| Rationale / model card per enabled provider | ❌ Not written |
| Provider governance: DPA, residency, DPIA, register | ❌ Not recorded for any provider |
| Self-evaluation gate where AI output reaches a user | ⚠️ Output re-validation exists server-side; the §10 self-evaluation checklist is not wired |
| Guardrail coverage on the observability dashboard | ❌ No dashboard |
| Red-team pass | ❌ Not run |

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
  allowlist is inspectable after the fact.
- **Provider neutrality.** The gateway abstracts the model provider; swapping providers is
  configuration. This is what makes the governance work in this stage tractable rather than a
  rewrite.

---

## Open items

| # | Item | Why it is open |
|---|---|---|
| 1 | **Prohibition → blocking test map** | Each §1 rule needs its own test; today the coverage is by behaviour, not by rule |
| 2 | **PII redaction, outbound + extended classes** | API keys, tokens, passwords and full addresses, in and out |
| 3 | **Injection corpus** | A maintained attack set with a regression gate |
| 4 | **Model cards / rationale** | Per enabled provider, versioned |
| 5 | **Provider governance records** | DPA, residency decision, DPIA entry, sub-processor register entry — for *every* enabled provider |
| 6 | **Self-evaluation gate** | Wired where AI output reaches a user |
| 7 | **Guardrail coverage reporting** | On the AI observability dashboard |
| 8 | **Red-team pass** | The gate itself |

---

*Evaluation: `uv run pytest` in `services/ai-platform` (116 passing, 85% coverage). Stage 9 audits
the platform's compliance; Stage 12 audits the model layer's policy and its providers — separate
gates because they fail differently.*
