# Compliance Matrix — Data Protection, Security & Change Management

> The regulatory posture for popelry's launch markets (**India**, **Singapore**) with
> the regimes that apply when the platform expands (FSD §8.4, §10.6). Where two regimes
> conflict, comply with the **most restrictive** applicable one.
>
> This is an engineering-facing summary. It is **not legal advice**; every regime below
> must be confirmed with counsel before it gates a launch (`README.md` — Legal is a
> Week 1 task, not a Week 10 task).

---

## 1. Universal rules (every jurisdiction)

- **Security classification.** `Public · Official · Restricted · Secret`. Never
  downgrade without authorization. ID documents, payment tokens and the ledger are
  `Restricted`.
- **No production credentials, secrets or API keys** in prompts, logs or responses.
- **No internal IPs, hostnames or infrastructure detail** in client-visible output.
- **No vulnerability disclosure** outside the authorized disclosure process.
- **Auditability.** Every AI interaction is tagged `user_id, session_id, timestamp,
  model_used` and reconstructable from `ai_sessions` / `ai_actions` / `audit_logs`.
- **Privacy by design and by default.** Data protection at every stage, not bolted on.
- **Right to explanation** for automated decisions that affect an individual.
- **Age.** Parental consent for children's data (threshold varies 13–18; see §5).
- **Breach notification** to the authority within the legally mandated window (§6).
- **Data portability** on request in a machine-readable format.
- **Cross-border transfer** requires an adequacy assessment, SCCs/BCRs, or consent,
  per local law.
- **DPIA** required for high-risk processing (biometrics, ID documents at scale,
  location, regulated professions).

---

## 2. Primary launch jurisdictions

### 2.1 India

| Regime | Obligation |
|---|---|
| **DPDP Act 2023 + DPDP Rules 2025** | Consent; purpose limitation; data-principal rights (know, correct, erase, grievance, nominate); notice; security safeguards; breach notification to the Data Protection Board; children's data requires verifiable parental consent and **no behavioural tracking/targeted ads** to children. Design to the *current* framework, not only the 2023 Act text. |
| **RBI Payment Aggregator** | Merchant onboarding, settlement, escrow/nodal, security. **Confirmed with counsel before any customer money flows.** |
| **IT Act / CERT-In directions** | 6-hour incident reporting for specified cyber incidents; 180-day log retention. |
| **Regulated professions** | Credential matrix per category before Health/Legal/Finance open. |

### 2.2 Singapore

| Regime | Obligation |
|---|---|
| **PDPA** | Consent, purpose limitation, notification, access/correction, accuracy, protection, retention, transfer, accountability. DPO appointed. Breach notification to PDPC where significant harm is likely. |
| **Payment Services Act / MAS** | Licensing analysis before performing regulated payment services. |
| **IM8 (if government-adjacent)** | Classification never downgraded; immutable audit store; anomaly detection on unusual query patterns; periodic review. |

### 2.3 Market configuration is data, not code

`country_config` carries `currency, timezone, languages, tax_rules, payment_provider,
enabled_categories, support_phone, support_email, legal_documents, emergency_numbers`.
Adding a jurisdiction is a row plus a compliance review — never a code change.

---

## 3. Data subject rights

| Right | GDPR/EU | UK | CCPA/CPRA | India DPDP | SG PDPA | China PIPL | Brazil LGPD | SA POPIA |
|---|---|---|---|---|---|---|---|---|
| Access | ✓ | ✓ | ✓ | ✓ | ✓ | ✓ | ✓ | ✓ |
| Rectification | ✓ | ✓ | ✓ | ✓ | ✓ | ✓ | ✓ | ✓ |
| Erasure | ✓ | ✓ | — | ✓ | ✓ | ✓ | ✓ | ✓ |
| Portability | ✓ | ✓ | ✓ | — | — | ✓ | ✓ | — |
| Objection | ✓ | ✓ | — | — | — | ✓ | ✓ | — |
| Restriction | ✓ | ✓ | — | — | — | ✓ | ✓ | — |
| Automated decision | ✓ | ✓ | — | — | — | — | — | — |
| Non-discrimination | — | — | ✓ | — | — | — | — | — |
| Opt-out of sale | — | — | ✓ | — | — | — | — | — |
| Nominate | — | — | — | ✓ | — | — | — | — |

Population: `users`, `consents`, `data_requests`. A single `consent = true` boolean is
**not** an acceptable record — store `consent_id, user_id, purpose, version, timestamp,
source, country, withdrawn_at`.

---

## 4. Data classification and retention

| Data | Class | Retention |
|---|---|---|
| Name, email, phone | Personal | Active + legal retention |
| Location | Sensitive operational | Minimise; purpose-bound |
| ID document | Highly sensitive | Restricted storage, defined retention, then delete |
| Payment token | Restricted | Legal/accounting retention; never raw card |
| Chat, AI history | Sensitive | Configurable; minimise or anonymise AI logs |
| Expert qualification | Restricted | As long as the expert is active + legal |
| Financial ledger | Restricted | Legal/accounting retention; append-only |
| Call recording | Restricted | **OFF by default** unless required and consented |

Retention jobs are enforced in code (Stage 9), not by policy alone.

---

## 5. Children and age assurance

- Vary the threshold by market (commonly 13–16, up to 18 in some regimes).
- Verifiable parental consent where required.
- **No behavioural tracking or targeted advertising to children** (India DPDP).
- Age-appropriate design (UK Children's Code) when the UK opens.

---

## 6. Breach notification timelines

| Jurisdiction | Deadline | Authority |
|---|---|---|
| EU/EEA (GDPR) | 72 hours | Lead SA |
| UK (UK GDPR) | 72 hours | ICO |
| **India (DPDP)** | Without delay / as prescribed | Data Protection Board |
| **India (CERT-In)** | **6 hours** (specified incidents) | CERT-In |
| **Singapore (PDPA)** | Without undue delay (significant harm) | PDPC |
| California (CCPA) | No fixed; AG if harm | AG |
| China (PIPL) | Immediately | CAC |
| Japan (APPI) | Promptly | PPC |
| South Korea (PIPA) | 72 hours | PIPC |
| Brazil (LGPD) | Reasonable | ANPD |
| Australia (NDB) | ASAP | OAIC |
| Canada (PIPEDA) | ASAP | OPC |
| UAE (PDPL) | 72 hours | Data Office |
| Russia (152-FZ) | 24 hours | Roskomnadzor |
| Saudi Arabia (PDPL) | 72 hours | SDAIA |
| South Africa (POPIA) | Reasonable | Information Regulator |
| Indonesia (UU PDP) | 3 days | Regulator |
| Thailand (PDPA) | 72 hours | PDPC |
| Turkey (KVKK) | 72 hours | KVKK |
| Nigeria (NDP Act) | 72 hours | NDPC |

**The binding number for popelry today is 6 hours (CERT-In) for India and "without
undue delay" for Singapore.** The runbook must assume the shortest window.

---

## 7. Incident response

1. Detect and contain (revoke keys, rotate, isolate).
2. Assess: what data, whose, which jurisdictions.
3. Notify within the **shortest** applicable window (§6).
4. Preserve evidence; `audit_logs` is append-only for exactly this reason.
5. Post-incident review within 72 hours; corrective actions tracked.
6. Document: what, when, impact, decisions, notifications.

---

## 8. Change management

- Prefix all **system-modifying suggestions** with `[SIMULATED]`.
- Production changes require formal approval; author ≠ approver ≠ implementer.
- Every change has a documented rollback plan; emergency changes get a post-incident
  review within 72 hours.
- High-risk changes roll out staged (canary/blue-green).
- A DPIA is required for changes affecting personal data.
- An immutable audit trail covers every change.
- Cross-jurisdiction changes comply with the most restrictive applicable regulation.

---

## 9. Regulatory expansion map (FSD §10.6)

| Order | Market | Primary regimes to clear first |
|---|---|---|
| 1 | UAE | UAE PDPL, DIFC/ADGM if used |
| 2 | UK | UK GDPR, DPA 2018, Children's Code |
| 3 | Australia | Privacy Act / APPs, NDB scheme |
| 4 | US | HIPAA/GLBA (sector), CCPA/CPRA, COPPA, state laws |
| 5 | EU | GDPR, ePrivacy, EU AI Act |
| 6 | Canada · Japan · Korea · Brazil · Africa · Mexico · Indonesia · Vietnam · Thailand · Turkey | Per §3–§6 |

Admission to a market is a **per-country legal + payment clearance**, not a config
toggle — even though the code change is a config row.

---

## 10. Compliance context (per session)

The deploying application sets these; the AI must honour them:

```
jurisdiction=[IN|SG|…]        secondary_jurisdictions=[…]
data_classification=[Public|Official|Restricted|Secret]
regulatory_framework=[DPDP,PDPA,…]   dpia_required=[YES|NO]
dpo_contact=[…]              breach_notification_time=[HOURS]
data_retention_years=[N]     child_protection_age=[AGE]
data_localization=[YES|NO]   cross_border_allowed=[YES|NO]
```

---

*Illustrative pending counsel. Every threshold above must be re-verified against the
current statute before it is relied on in production.*
