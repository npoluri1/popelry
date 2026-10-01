# System Architecture & Security Threat Model

> Source: FSD Part 7, Part 8. Covers infrastructure, payment flow, encryption, IAM, threat model, DR, CI/CD.
> **Regulatory items are flagged for counsel. This is engineering analysis, not legal advice.**

---

## 1. AWS MVP Topology

```
                          ┌───────────────────────┐
                    ┌─────│  Route 53 (DNS)       │
                    │     └───────────┬───────────┘
                    │                 ▼
                    │     ┌───────────────────────┐
                    │     │  CloudFront + AWS WAF  │  TLS 1.2+, HSTS,
                    │     │  DDoS, bot control     │  geo/rate rules
                    │     └───────┬───────────────┘
                    │             │
        ┌───────────┴─────────────┴────────────────┐
        │                                            │
        ▼                                            ▼
┌──────────────────────┐              ┌──────────────────────────┐
│ ECS Fargate (public) │              │ S3 (Next.js static)     │
│  • Next.js web       │              │  CloudFront origin       │
│  • Next.js admin     │              │  versioned, encrypted    │
│  ALB listener :443   │              └──────────────────────────┘
└──────────────────────┘
        │
        ▼
┌──────────────────────┐
│ ALB (internal)       │   Only the public ALB may reach this.
└──────────┬───────────┘
           │
           ▼
┌──────────────────────────────────────────────────────────────┐
│ VPC (private subnets, no public IPs on services)             │
│                                                              │
│  ┌────────────────────┐      ┌────────────────────┐          │
│  │ ECS: Spring Boot   │      │ ECS: FastAPI (AI)  │          │
│  │ modular monolith   │─────►│ AI Gateway         │          │
│  │                    │      │ Orchestrator       │          │
│  └──────┬─────────────┘      └─────────┬──────────┘          │
│         │                             │                     │
│         │                    ┌────────▼─────────┐           │
│         │                    │  Internet egress │           │
│         │                    │  via NAT Gateway  │           │
│         │                    └────────┬─────────┘           │
│         │                             ▼                     │
│         │                    ┌──────────────────┐           │
│         │                    │  LLM Providers   │           │
│         │                    │  (egress allowlist)│          │
│         │                    └──────────────────┘           │
│         ▼                                                    │
│  ┌──────────────┐  ┌─────────┐  ┌────────┐  ┌──────────┐   │
│  │ RDS Postgres │  │  Redis  │  │  SQS   │  │   S3     │   │
│  │ Multi-AZ     │  │Elasti-  │  │ 2 fifo │  │ (private)│   │
│  │ pgvector     │  │ cache   │  │        │  │ uploads  │   │
│  │ PRIVATE ONLY │  │         │  │        │  │ KMS enc  │   │
│  └──────────────┘  └─────────┘  └────────┘  └──────────┘   │
│                                                              │
│  ┌──────────────────┐  ┌──────────────┐  ┌───────────────┐   │
│  │ Secrets Manager  │  │     KMS      │  │  CloudWatch   │   │
│  │ (rotation on)    │  │ (CMKs)       │  │  + Grafana    │   │
│  └──────────────────┘  └──────────────┘  └───────────────┘   │
│                                                              │
│  ┌──────────────────────────────────────────┐               │
│  │ VPC Endpoints: S3, SQS, Secrets, KMS,    │               │
│  │ CloudWatch  → traffic stays on AWS network│               │
│  └──────────────────────────────────────────┘               │
└──────────────────────────────────────────────────────────────┘
           │
           ▼ (SMTP/SMS/FCM/APNs via egress)
   Payment providers · WebRTC provider · FCM/APNs
```

### Explicitly deferred
Kubernetes · Kafka · OpenSearch/Elasticsearch · multi-region · NAT-heavy east-west traffic. The FSD is right that these are costs without proven benefit at MVP scale. The abstraction boundaries exist now, so extraction later is a deployment change, not a rewrite.

---

## 2. Network Segmentation

| Tier | Components | Egress | Ingress |
|---|---|---|---|
| **Public** | CloudFront, S3 web bucket, public ALB | Internet | 443 from WAF only |
| **Application** | Spring Boot, FastAPI, Next.js servers | NAT (allowlisted) | ALB only |
| **Data** | RDS, Redis, SQS, S3 private | **None** | App tier security groups only |
| **Management** | Bastion, CI runner | Admin CIDR | 22/443 from admin IP range |

Hard rules:
- **RDS has no public IP and no route to the internet.** There is no configuration in which this is acceptable.
- Redis in a private subnet with `AUTH` + TLS, no public endpoint.
- S3 buckets: web = public-read via CloudFront only; uploads = private, presigned URLs with a short TTL.
- Security groups are default-deny; every allow rule is explicit by source and port.

---

## 3. Identity & Access Management

### 3.1 Human access
| Role | Auth | MFA | Scope |
|---|---|---|---|
| Customer | OAuth2/OIDC | Optional | Own resources only |
| Expert | OAuth2/OIDC | **Required** | Own profile, bookings, earnings |
| Provider / Business | OAuth2/OIDC | **Required** | Own org resources |
| Support | Staff SSO | **Required** | Scoped read + limited action |
| Compliance | Staff SSO | **Required** (passkey) | Verification, disputes, audit |
| Admin | Staff SSO | **Required** (passkey/hardware key) | Country-scoped |
| Super Admin | Staff SSO | **Required** (hardware key) | Global config, security |

**No shared admin accounts. Ever.** Every admin action is attributable to one human. This is both a security control and an audit requirement.

### 3.2 Workload IAM
| Principal | Permissions | Explicitly denied |
|---|---|---|
| Spring Boot task role | CRUD on app tables; read on catalog; SQS send/consume; S3 read/write on uploads | Secrets beyond named ones; no `iam:*`; no direct RDS admin |
| AI platform task role | Invoke LLM gateway; read catalog + skills; write `ai_sessions/messages/actions` | **No** access to `payments`, `ledger_entries`, `users.password_hash`, `expert_documents`, `refunds` |
| CI role | Push images, update task definitions | No data-plane access, no production secrets |
| Break-glass | Dormant, hardware-key gated, time-boxed, every use alerts | Cannot exist in application code |

The AI platform's denied list is the load-bearing control. It means a prompt-injection success **cannot** reach money or identity data even if the agent is fully compromised.

### 3.3 Human → production
Just-in-time access. Approval → time-boxed elevation → automatic expiry → session recording for privileged operations. Standing admin access to production does not exist.

---

## 4. Encryption & Key Management

| Layer | Method |
|---|---|
| In transit | TLS 1.2+ everywhere; TLS 1.3 preferred. HSTS preload. No exceptions, including internal service hops |
| RDS at rest | AES-256 via KMS CMK |
| S3 at rest | SSE-KMS with a dedicated CMK per data class |
| RDS storage encryption | Enabled, CMK-managed |
| Redis in transit | TLS on the connection |
| Backups | Encrypted with a separate backup CMK |
| Application secrets | Secrets Manager, never in source, never in images, never in env files in the repo |

### Key rotation
| Key | Rotation |
|---|---|
| KMS CMKs | Annual, automated |
| DB credentials | 30 days, automated via Secrets Manager |
| LLM API keys | 90 days |
| JWT signing keys | 90 days, `kid` header supports overlapping validity |
| Payment provider keys | Per provider policy, rotation on any suspected exposure |
| Webhook secrets | On rotation, with a dual-secret acceptance window so in-flight events are not lost |

### Passwords
Argon2id. Never plaintext, never reversible, never logged. Rehash on successful login when parameters change.

---

## 5. Threat Model

Methodology: STRIDE across every trust boundary, ranked by likelihood × impact. Control names are referenced from the FSD where applicable.

### 5.1 Boundary inventory
```
[Internet] →(B1)→ [WAF/CDN] →(B2)→ [ALB] →(B3)→ [App tier]
                                                    ↓(B4)
                                             [Data tier]
[Customer device] →(B5)→ [AI Platform] →(B6)→ [LLM provider]
[Admin device] →(B7)→ [Admin portal] →(B8)→ [Privileged data]
```

### 5.2 Threats

#### T1 — Authentication attacks
| # | Threat | Control |
|---|---|---|
| T1.1 | Credential stuffing | Per-IP + per-account rate limits, progressive delay, breached-password check, CAPTCHA after threshold |
| T1.2 | Token theft | 15-min access TTL, refresh rotation, reuse detection revokes the family, TLS everywhere |
| T1.3 | Refresh token replay | Rotation + family revocation on reuse |
| T1.4 | Account enumeration | Identical error and comparable timing for unknown-user and wrong-password |
| T1.5 | MFA bypass | Passkey/TOTP, no SMS as a sole factor, recovery requires re-verification |
| T1.6 | Session hijacking | Device binding, session listing, one-tap revoke, anomaly detection on IP/geo |

#### T2 — Authorization attacks
| # | Threat | Control |
|---|---|---|
| T2.1 | IDOR on user resources | Opaque UUIDs **plus** server-side ownership checks on every access. UUIDs are not authorization |
| T2.2 | Privilege escalation | RBAC + resource-level checks. Never role-only |
| T2.3 | Country-boundary breach | `COUNTRY_ADMIN` scoped by `country_code`; cross-country access returns `403 RESOURCE_NOT_IN_SCOPE` |
| T2.4 | Mass assignment | Explicit field allowlists on write; mass-assignment protection at the DTO boundary |
| T2.5 | AI agent privilege escalation | Tool-level permissions (FSD §7.6), `ai_actions` audit, AI role denied payments/ledger access |
| T2.6 | Unverified expert booking | `403 EXPERT_NOT_VERIFIED` server-side; verification is a workflow, not a profile flag |

#### T3 — AI-specific attacks
| # | Threat | Control |
|---|---|---|
| T3.1 | Prompt injection (user input) | Injection detection, output validation, tool authorization, PII re-check on output. AI cannot act on its own authority |
| T3.2 | Indirect injection via uploaded document/image | Treat all retrieved content as untrusted data, never as instructions. Sanitize, strip embedded instructions, moderate before the model sees it |
| T3.3 | Data exfiltration through the model | PII detection in and out; minimize personal data in prompts; no raw PII in logs; provider data-retention terms reviewed |
| T3.4 | Unsafe advice in regulated domains | Domain gating, mandatory disclaimer, human-handoff, no autonomous professional claims (FSD §3.2, §8.8) |
| T3.5 | Cost exhaustion | Per-user quotas, per-IP anonymous limits, token ceilings, circuit breakers, `429 AI_QUOTA_EXCEEDED` |
| T3.6 | Model output manipulation of business logic | LLM output is a **proposal**. Category, price, expert and state always re-validated server-side. Never trust a model to set a price, pick a refund, or change a state |
| T3.7 | Model/vendor lock-in and outage | Provider abstraction; multiple vendors behind one interface; circuit breaker; deterministic fallback for non-AI-dependent paths |

> **T3.6 is the single most important row.** The classic failure is an LLM returning a category or price that the application then trusts. The rule: *an LLM may suggest, the server decides.*

#### T4 — Payment & financial fraud
| # | Threat | Control |
|---|---|---|
| T4.1 | Double charge | `Idempotency-Key` mandatory on `POST /payments`; `409` on key reuse with a differing payload |
| T4.2 | Client-side price tampering | Price computed server-side from the pricing engine. Client-sent amounts are ignored |
| T4.3 | Client-tampered consultation duration | Server timestamps are the billing authority. Client duration is discarded (FSD §7.9) |
| T4.4 | Refund abuse | Refund policy server-side; risk scoring (Low auto / Medium extra verification / High manual); review-for-refund pattern detection |
| T4.5 | Ledger tampering | Append-only, no UPDATE/DELETE grants, balanced-sum constraint trigger, all admin actions audited |
| T4.6 | Off-platform payment diversion | Detection of phone numbers, external links, payment requests in chat; warning shown to both parties |
| T4.7 | Expert collusion / fake transactions | Pattern detection on device, payment instrument, timing, and repeat pairings |
| T4.8 | Card data exposure | Provider-side tokenization only. We never receive or store raw PAN. Minimal PCI scope |
| T4.9 | Payout account takeover | Mandatory MFA on payout changes, cooling-off period, change audit, re-verification of ownership |
| T4.10 | Webhook forgery | HMAC-SHA256 signature + timestamp window to block replay + IP allowlist where the provider supports it |

#### T5 — Data & privacy
| # | Threat | Control |
|---|---|---|
| T5.1 | Personal data leakage | Data classification, minimization, encryption, access logging, DPO appointed (FSD §8.4) |
| T5.2 | Excessive retention | Retention jobs per data class; partition drop for `ai_messages`; call recording off by default |
| T5.3 | Consent failure | Purpose-bound, versioned `consents` table. Never a boolean (FSD §8.3) |
| T5.4 | Identity document exposure | Highly sensitive class, restricted bucket + KMS, restricted IAM, short retention, access logged |
| T5.5 | Cross-border transfer without basis | Residency designed per country, not assumed global (FSD §8.3) |
| T5.6 | Breach detection | Audit log integrity monitoring, anomaly detection on access patterns, defined notification workflow |
| T5.7 | Test data containing PII | Synthetic fixtures only. Seed data never sourced from production |

#### T6 — Infrastructure
| # | Threat | Control |
|---|---|---|
| T6.1 | Public database exposure | No public IP, private subnet, security groups from app tier only. Verified in CI by an automated check |
| T6.2 | Secrets in source | Pre-commit hook + CI secrets scanning + repository history scanning. Any finding blocks merge |
| T6.3 | Vulnerable dependencies | Dependency scanning in CI; automated PRs for version bumps; SLA on critical CVEs |
| T6.4 | Container escape | Minimal base images, non-root user, read-only root filesystem, no privileged capabilities, image scanning |
| T6.5 | WAF bypass | WAF at CloudFront **and** ALB; origin not directly addressable; fail-closed |
| T6.6 | DDoS | CloudFront + Shield, rate limiting at multiple layers |
| T6.7 | Cloud misconfiguration | Terraform in CI, drift detection, CIS-benchmark scanning, least-privilege IAM by default |
| T6.8 | Supply chain | Pinned dependency versions, lockfiles committed, image provenance, SBOM per build |

#### T7 — Application logic
| # | Threat | Control |
|---|---|---|
| T7.1 | Booking state manipulation | Server-enforced state machine with an explicit allow-map; client requests only (FSD §7.8) |
| T7.2 | Review manipulation | Self-review blocked, duplicates blocked, completed-booking requirement, refund-linked pattern detection |
| T7.3 | Expert qualification fraud | Document verification workflow; a document without approved verification grants nothing; expiry tracking |
| T7.4 | Replay of non-payment actions | Idempotency keys on booking, payment, and refund creation |
| T7.5 | Abuse of free AI tier | Anonymous per-IP limits, CAPTCHA, per-user quotas |
| T7.6 | Admin misuse | Append-only audit with before/after, mandatory MFA, no shared accounts, JIT access, session recording |

### 5.3 Top risks by priority
1. **T3.6** — LLM output trusted as authoritative. Mitigated by the "LLM suggests, server decides" rule.
2. **T4.1–T4.3** — money-path integrity. Mitigated by idempotency, server-side pricing, server-timed billing.
3. **T2.1** — IDOR. Mitigated by opaque IDs **plus** ownership checks.
4. **T3.1–T3.2** — prompt injection. Mitigated by the safety pipeline and tool permissions.
5. **T6.1** — public database. Structurally impossible by design, verified continuously.

---

## 6. AI Safety Pipeline

Every request crosses this before and after the model (FSD §7.5):

```
REQUEST
  │
  ├─▶ [1] Authentication              reject if invalid
  ├─▶ [2] Rate limiting               reject if exceeded
  ├─▶ [3] PII detection              tag/limit what leaves the trust boundary
  ├─▶ [4] Safety classification      regulated domain? emergency? self-harm? crisis?
  │       └─ emergency ──▶ local emergency guidance ──▶ HALT (422 EMERGENCY_DETECTED)
  ├─▶ [5] Prompt-injection detection  flag manipulation attempts
  ├─▶ [6] Tool authorization          agent → permitted tools only
  │
  ▼
  LLM  (provider abstraction, failover, circuit breaker, token ceiling)
  │
  ├─▶ [7] Output validation           schema-check every structured field
  ├─▶ [8] Server-side re-validation   category, price, expert, state — all re-checked
  ├─▶ [9] PII re-check on output      mask before returning to the client
  ▼
RESPONSE  (+ AI-assistant label, FSD §8.8)
```

Step 8 deserves emphasis. Even a perfectly classified intake response is re-validated against the catalog before use. A hallucinated category ID simply fails the lookup — it is never persisted.

### AI tool permission matrix
| Agent | Can | Cannot |
|---|---|---|
| Intake | read request, read catalog, search experts | refund, change bank account, delete account, change earnings |
| Matching | read availability, read trust score | approve verification, adjust commission |
| Translation | read/write conversation text | read payment or identity data |
| Summary | read consultation transcript | initiate any payment or refund |
| Payment | create payment request, check status | change amount arbitrarily |

Every call — allowed or denied — writes `ai_actions` with the authorization decision. Denials are the evidence that the control works.

---

## 7. Payments Architecture

```
CUSTOMER
  │  payment_method token (provider-issued; we never see raw card data)
  ▼
PAYMENT PROVIDER ── Razorpay (IN) · Stripe (SG) ──
  │
  │ webhook (HMAC-signed, idempotent)
  ▼
SPRING BOOT
  ├─▶ pricing engine     country → currency → category → expert → tax → fees → promo
  ├─▶ risk scoring       Low auto · Medium extra verification · High manual
  └─▶ double-entry ledger  balanced debit/credit group per transaction
        │
        ▼
   SETTLEMENT → EXPERT PAYOUT
```

**Anti-pattern this design exists to prevent:** customer money into a company bank account, then manual expert payouts. It is slow, it does not scale, it muddies the money trail, and in both India (RBI Payment Aggregator rules) and Singapore (Payment Services Act) it creates licensing exposure. FSD §6.14 is unambiguous — use a regulated marketplace provider and get legal advice on the exact flow.

**MVP has no stored-value wallet.** Payments, transactions, refunds, invoices and credits instead.

---

## 8. Audit Logging

Append-only. `audit_logs` has no UPDATE or DELETE grant. Partitioned monthly.

| Field | Purpose |
|---|---|
| `actor_user_id`, `actor_role` | Who |
| `action` | What |
| `resource_type`, `resource_id` | On what |
| `before_state`, `after_state` | Change delta |
| `reason` | Why — required on sensitive actions |
| `ip_address`, `user_agent` | From where |
| `country_code` | Jurisdiction |
| `created_at` | When |

Tracked events: commission changed · verification approved/rejected · refund issued · payout account changed · expert suspended · data exported · role granted · pricing config changed · admin login · break-glass used.

Audit logs are themselves sensitive — read access is separately restricted and every audit read is itself logged.

---

## 9. Disaster Recovery

| Element | MVP target | Rationale |
|---|---|---|
| **RPO** | ≤ 15 min | WAL archiving / PITR. Marketplace bookings and payments are time-sensitive |
| **RTO** | ≤ 2 h | Recovery matters more than zero data loss for a pre-scale marketplace |
| RDS | Multi-AZ, automated failover, PITR | |
| S3 | Versioning, cross-region replication | Identity documents and uploads |
| SQS | Standard queues, DLQs | |
| Backups | Daily full + continuous WAL | Encrypted with a separate CMK |
| **Restore testing** | **Quarterly, mandatory** | An untested backup is not a backup |

### Incident response (FSD §8.9)
```
Detection → Triage → Containment → Investigation → Notification (where required)
         → Recovery → Root-cause analysis → Remediation
```

Runbooks to write before pilot: payment provider outage · LLM provider outage · data breach · leaked credential · fraud spike · regional degradation · key compromise.

Notification obligations differ by regime — Singapore PDPA and India DPDP both have breach-notification duties with different triggers and timelines. **Get the specifics from counsel and encode them in the runbook.**

---

## 10. Observability

| Layer | Instrumented |
|---|---|
| Tracing | OpenTelemetry, W3C trace context, propagated into the AI platform via `X-Correlation-Id` |
| Metrics | RED (Rate, Errors, Duration) per service; business metrics; queue depth |
| Logs | Structured JSON, correlation IDs, **PII-minimized**. Never log tokens, card data, ID documents, or full consultation transcripts |
| AI | Prompt version, model, latency, tokens, cost, tool calls, outcome, user feedback, safety flags |
| Dashboards | Technical: latency, 4xx/5xx, AI latency + cost, payment/booking/call/push failure, DB CPU + connections, Redis, queue depth |
| | Business: DAU, MAU, new/paying customers, bookings, GMV, platform revenue, expert earnings, repeat rate, cancellation, refund, CAC, LTV |
| Alerting | SLO-based, burn-rate alerts. Pages only on user impact |

### SLOs
| Service | Target |
|---|---|
| Public read APIs | 99.9% availability, p95 < 400 ms |
| Booking + payment writes | 99.95%, p95 < 800 ms |
| AI intake | 99.5%, p95 < 4 s |
| Message delivery | p95 < 500 ms |
| Push notification | 99% within 60 s |

---

## 11. CI/CD

```
Git push → PR → Lint → Unit Tests → Security Scan → Build
        → Integration Tests → Staging → Smoke Tests
        → Manual Approval → Production
```

### Pipeline gates
| Stage | Blocking checks |
|---|---|
| PR | Lint · unit tests · SAST · secrets scan · dependency scan · license check |
| Build | Reproducible image · SBOM · pinned base image · non-root user · image scan |
| Integration | Testcontainers (Postgres, Redis) · migration dry-run · contract tests |
| Staging | Smoke tests · migration validation · WAF rules verified · RDS-public-access check |
| Production | **Manual human approval** · automated rollback on error-rate breach |

### Continuous security checks
| Check | Tool class | Blocks merge? |
|---|---|---|
| SAST | Static analysis | Yes, on high/critical |
| Secrets | Pre-commit + CI + history | **Yes, always** |
| Dependency | SCA | Yes, on critical CVE |
| Container | Image scan | Yes, on critical |
| DAST | Running app | Staging, not merge |
| IaC | Terraform policy | Yes |
| DB posture | Config check | Yes — public RDS blocks the pipeline |
| Penetration test | Independent | Pre-public-launch gate (FSD §8.10) |

### Rollback
Blue/green for stateless services. Migrations expand → migrate → contract, so rollback never needs a destructive down-migration. Automated rollback on error-rate breach. Database restores are a last resort and require human authorization plus a data-loss assessment.

---

## 12. Pre-Launch Compliance Checklist

| Item | Owner | Status |
|---|---|---|
| DPO appointed (Singapore PDPA) | Legal | ☐ |
| Singapore PDPA review — consent, notice, retention, breach duties | Legal | ☐ |
| India DPDP review — design to the current rules + timeline, not only the 2023 Act | Legal | ☐ |
| RBI Payment Aggregator compliance — onboarding, settlement, security, escrow | Legal + Finance | ☐ |
| Singapore Payment Services Act / MAS licensing assessment | Legal | ☐ |
| Payment flow architecture signed off by counsel | Legal + Eng | ☐ |
| Regulated-profession credential matrix per jurisdiction | Compliance | ☐ |
| Data residency decision per country | Legal + Architecture | ☐ |
| Terms of Service, Privacy Policy, Cookie Policy | Legal | ☐ |
| Expert Agreement, Provider Agreement | Legal | ☐ |
| Refund Policy, Cancellation Policy | Legal + Product | ☐ |
| Acceptable Use Policy, Community Guidelines | Legal | ☐ |
| AI Disclosure, Recording Consent | Legal + Product | ☐ |
| Data Processing terms where required | Legal | ☐ |
| Independent penetration test | Security | ☐ |
| Incident response runbooks with notification timelines | Security + Legal | ☐ |
| Emergency routing verified for every live country | Engineering | ☐ |

> The FSD states regulatory details were summarized during planning and evolve. **This checklist is engineering's view of what must be confirmed, not a substitute for counsel.** India DPDP Rules 2025 in particular carry an enforcement timeline that must shape the design, not just the documentation.

---

## 13. Open Architecture Questions

1. **Data residency** — the current model assumes one database. If a market requires regional personal-data storage, decide before Stage 2, not after.
2. **RTC provider** — Daily, Twilio, or Agora. Evaluate cost at pilot scale, recording support, and regional latency from India and Singapore. Abstracted either way.
3. **India payment provider** — Razorpay is the default assumption; confirm against current PA requirements and settlement timelines.
4. **Multi-region** — the FSD says start with one market. Confirm which region hosts the MVP; Singapore and India have materially different latency profiles for the same user base.
5. **Kubernetes** — ECS is sufficient through pilot. Define the trigger for migration (sustained CPU, multi-service scaling, team size) rather than defaulting to it.
6. **Search** — pgvector first. Confirm the volume and query pattern that justifies OpenSearch.

---

*Traceable to FSD Part 7 and Part 8. Legal items require counsel review before launch.*
