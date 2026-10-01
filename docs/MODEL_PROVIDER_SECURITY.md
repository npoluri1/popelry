# Model Provider Security & Routing

> How popelry uses Anthropic (Claude), OpenAI, Google Gemini, DeepSeek, Mistral, Groq
> and Ollama — and what each requires of us on security, data handling and compliance.
>
> The abstraction that makes this a configuration change rather than a refactor lives
> in `services/ai-platform/app/providers/` (`base.py`, `registry.py`) with routing and
> ceilings in `app/core/config.py`. This document states the **rules** for using each.
>
> Companion documents: `AI_GUARDRAILS.md` (policy), `COMPLIANCE_MATRIX.md` (regulatory),
> `SECURITY_THREAT_MODEL.md` (infrastructure).

---

## 1. Non-negotiables across every provider

1. **Keys never touch source or the client.** `LLM_API_KEY` resolves from environment /
   AWS Secrets Manager. Rotate on a schedule and immediately on suspicion. No key in a
   mobile bundle, a web bundle, a repo, a log, or a prompt.
2. **Only the AI platform talks to a model provider.** The browser and the mobile apps
   call the backend; the backend calls the AI platform; the AI platform calls the
   provider. The provider is never reachable from a client (see `SecurityConfig`
   `INTERNAL_PATHS` and `popelry.internal-only`).
3. **Structured output only, re-validated.** Providers return JSON; only keys that
   exist in the live catalogue survive (`revalidation.py`).
4. **Per-call accounting.** Tokens, cost, latency and model are recorded for every
   call (`Usage`, `ai_sessions`). Cost ceilings are hard limits, not hopes.
5. **Fail closed, fail visible.** A provider outage degrades to a stated fallback
   (`degraded: true`, circuit breaker in `registry.py`), never to silent wrongness.
6. **No training on our data.** Prefer providers/endpoints that contractually exclude
   our data from training; configure retention controls where offered. Record the
   sub-processor in the compliance register.
7. **Data minimisation to the model.** Send the minimum needed to classify. PII is
   redacted before it reaches a provider (`PiiDetector.redact`). Never send ID
   documents, payment tokens, ledger data or full transcripts to a provider that does
   not need them.
8. **Residency.** Route per market where required (see §5). Cross-border transfer of
   personal data requires a lawful basis (`COMPLIANCE_MATRIX.md`).

---

## 2. Provider-by-provider

### 2.1 Anthropic — Claude

| Aspect | Rule |
|---|---|
| API style | Messages API; system prompt in a dedicated system block (not `messages[role=system]`). |
| Models | `claude-sonnet-4-5` is the default classification model (see `Settings.llm_model`). |
| Temperature | 0.0–0.3 for classification/code; 0.5–0.7 for creative copy only. |
| Data handling | Use the commercial API with training opt-out / zero-retention controls enabled. Keys scoped per environment. |
| Secrets | `LLM_API_KEY` (Anthropic key) from Secrets Manager only. |
| Failure mode | On error/overload, the circuit breaker opens after 3 consecutive failures and failover applies. |
| Config | `LLM_PROVIDER=anthropic`, `LLM_MODEL=claude-sonnet-4-5`. |

### 2.2 OpenAI — GPT / o-series

| Aspect | Rule |
|---|---|
| API style | Chat Completions; system via `messages[role="system"]`; use `response_format` JSON schema for structured output. |
| o-series (o1/o3) | **No system prompt, no streaming, no temperature.** Route reasoning tasks here; do not reuse the classification prompt shape blindly. |
| Temperature | 0.0–0.2 classification/code; 0.7–1.0 creative only. |
| Data handling | Use the API platform with zero-data-retention enabled where available; do not use the consumer product. |
| Secrets | `LLM_API_KEY` (OpenAI key) from Secrets Manager. Org and project scoping per environment. |
| Config | `LLM_PROVIDER=openai`. |

### 2.3 Google — Gemini

| Aspect | Rule |
|---|---|
| API style | `system_instruction` parameter (not a messages array); set explicit `safety_settings`. |
| Strength | Long context and multimodal — the natural home for the eventual photo/video intake (V3). |
| Data handling | Use the paid API tier (no training on paid data); confirm regional endpoint per §5. |
| Config | `LLM_PROVIDER=gemini` (add as a provider class in `providers/` — a new subclass plus a registry entry). |

### 2.4 DeepSeek (R1 / V3)

| Aspect | Rule |
|---|---|
| API style | OpenAI-compatible. R1 exposes reasoning; low temperature for classification. |
| Data handling | Hosted in the PRC. **Do not send personal data** for EU/SG/IN data subjects without a lawful transfer basis and a DPIA. Prefer for non-personal reasoning tasks, or self-host. |
| Config | `LLM_PROVIDER=deepseek` when added. |

### 2.5 Mistral

| Aspect | Rule |
|---|---|
| API style | OpenAI-compatible; strong multilingual/RAG. |
| Data handling | Confirm data-training opt-out for the paid tier before sending customer text. |

### 2.6 Groq

| Aspect | Rule |
|---|---|
| Use | Development and testing; fast, rate-limited. Not the production default absent a deliberate decision. |
| Limitation | Free tier is rate-limited; do not build a dependency on it. |

### 2.7 Ollama (local)

| Aspect | Rule |
|---|---|
| Use | Privacy-sensitive and offline paths; no API key; `http://localhost:11434/v1`. |
| **Critical** | **No automatic content filtering.** Every guardrail in `AI_GUARDRAILS.md` must be applied by us; nothing is applied for us. |
| Sizing | 7B–8B for speed, 70B+ for quality. |

### 2.8 mock (default)

Deterministic keyword router used for tests and Docker-free local runs. It must never
be the production provider; `STAGE_3_STATUS.md` states the gap plainly.

---

## 3. Routing, failover and cost

- **Routing** is configuration: `llm_provider`, `llm_model`, `llm_failover_order`.
  Adding a provider is a new `LLMProvider` subclass plus a `_build` entry — see
  `registry.py`. Do not add a vendor SDK call anywhere else.
- **Failover order** (`mock` in local by default) is exercised by the circuit breaker.
  `FAILURE_THRESHOLD = 3`, `RESET_TIMEOUT_SECONDS = 30`, keyed per provider so a
  failover does not inherit the wrong breaker.
- **Cost ceilings.** `llm_daily_cost_ceiling_minor` bounds spend; an unthrottled
  intake endpoint is a billable denial-of-service vector.
- **Timeouts and retries** are bounded (`llm_timeout_seconds`, `llm_max_retries`).
  Retries never double-apply a side effect — the provider call is read-only.
- **Model choice per task** is a decision matrix, not a default. See §3.1 below; keep it in sync
  with `Settings` in `app/core/config.py`.

### 3.1 Model decision matrix

`AI_GUARDRAILS.md` §3 covers *behaviour* differences that the gateway must absorb. This table
covers *which* model to route a task to, which is a cost/privacy/capability trade-off and a
different question.

Current configuration defaults (`app/core/config.py`):

| Setting | Default | Note |
|---|---|---|
| `llm_provider` | `mock` | Deterministic keyword router. Never production. |
| `llm_model` | `claude-sonnet-4-5` | Ignored when the provider is `mock` |
| `llm_failover_order` | `mock` | Comma-separated; each entry gets its own circuit breaker |
| `llm_daily_cost_ceiling_minor` | `50000` | Bounds daily spend |

| Task | Recommended model class | Free alternative | Why |
|---|---|---|---|
| Intake classification, safety triage, injection detection | Small, fast, low temperature | `mock` (tests), `ollama` (offline) | These are schema-bound classifications. They must be fast and cheap; a frontier model adds cost and latency without adding accuracy. |
| Clarifying-question generation | Mid-tier general | `ollama` | Creative but bounded; must respect the ≤3-question limit |
| Expert-match reasoning and "why this expert" explanation | Frontier-capable | `ollama` (degraded explanation quality) | This is the output the customer acts on. Weakness here directly costs conversion. |
| Translation (customer ↔ expert) | Strong multilingual | `ollama` for low-resource pairs | Multilingual quality varies sharply by provider |
| Consultation summarisation | Mid-tier, long context | `ollama` if context fits | Summaries are read after the fact; a latency spike is tolerable |
| Anything touching PII | Provider with a signed DPA **only** | `ollama` (local, no egress) | Residency decision, not a preference — see `COMPLIANCE_MATRIX.md` |

> **No provider may be enabled without a signed DPA, a recorded residency decision and a
> sub-processor register entry.** The "free alternative" column is an availability option, not a
> compliance exemption — `ollama` avoids egress but does not remove the need for a residency
> decision.

---

## 4. Secrets and key lifecycle

| Control | Implementation |
|---|---|
| No secrets in source | Env / AWS Secrets Manager; `extra="ignore"` settings, no committed `.env`. |
| Rotation | Scheduled rotation plus immediate rotation on incident. |
| Scoping | One key per environment and per provider project; never shared with a client. |
| Detection | Secrets scanning is a blocking CI gate (Stage 9). |
| Least privilege | AI platform holds only model keys; the backend holds none. |

Leaked-key runbook: revoke at the provider → rotate in Secrets Manager → redeploy →
search logs/`audit_logs` for the key's use → record the incident per
`COMPLIANCE_MATRIX.md` §7.

---

## 5. Compliance obligations per provider

Each provider is a **sub-processor**. Before enabling one in production:

1. A signed DPA / data-processing terms with training opt-out where offered.
2. A residency decision: which region serves IN and SG traffic, and whether customer
   text leaves the market. Cross-border transfer needs a lawful basis.
3. A DPIA entry if the provider processes personal data at scale or in a high-risk way.
4. Registration in the sub-processor register and in the privacy notice.
5. Retention: prefer zero/short retention endpoints; never use a provider whose logs
   we cannot reason about for personal data.

Provider/data-residency conflicts: comply with the **most restrictive** applicable
regime (see `COMPLIANCE_MATRIX.md` §2).

---

## 6. Testing and CI gates

- All provider tests run against `mock`. No CI job holds a real provider key.
- A real-provider smoke test may run in a controlled staging environment only, with a
  scoped key, and must never persist response bodies containing PII.
- Provider failure paths are tested: timeout, 5xx, circuit-open, failover.
- Any new provider must ship with: structured-output conformance, PII-redaction
  before send, cost accounting, and a failover test.

---

## 7. Provider onboarding checklist

- [ ] `LLMProvider` subclass implemented (`complete`, `health`, optional `embed`).
- [ ] Registry entry added; unknown names still fail loudly.
- [ ] Structured output validated against our schema, not trusted.
- [ ] PII redaction applied before send; output re-checked after.
- [ ] Token/cost/latency accounting wired to `ai_sessions`.
- [ ] Circuit breaker + failover tested.
- [ ] Secret in Secrets Manager, never in source; rotation documented.
- [ ] DPA, residency decision, DPIA entry, sub-processor register updated.
- [ ] Data-training opt-out / zero-retention confirmed where offered.
- [ ] Guardrail tests pass against `mock`; a staging smoke test is documented.

---

*Provider choices change. The rules above do not. When a vendor changes its terms, the
obligation is on us to re-check §5 before the next deploy — not on the vendor to warn us.*
