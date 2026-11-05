# COMPREHENSIVE PENDING IMPLEMENTATION PLAN - Popelry Platform

*Generated from analysis of all .md files in docs/, codebase state, and stage status documents*

## EXECUTIVE SUMMARY
The Popelry platform has foundations through Stages 0-8 implemented with good test coverage. Key pending work spans:

- **Stage 9 (Security/Privacy/Compliance)**: Retention jobs, DSAR tooling (export/erasure), CI security gates, incident runbooks, emergency number verification
- **Stage 10 (Web/SEO/Growth)**: Localized SEO pages, funnels (expert/business signup), referral program, localized error copy with message_key
- **Stage 11 (Pilot/Scale)**: Operations (liquidity, contracts) - mostly external
- **Stage 12 (AI Guardrails)**: Prohibition tests mapping, extended PII redaction, injection corpus, model cards, provider governance records, self-evaluation gate, guardrail coverage reporting

**Core Business**: AI-first expert matching platform ("Ask anything → AI understands → finds right human/expert → connects → completes transaction"). MVP: India + Singapore, 3 verticals (AI/Tech, Career/Education). NOT category-first like directories - problem-first.

## 1. STAGE 9 - Security, Privacy, Compliance (Priority: HIGH)

**Status from docs**: Partial/Complete in places, with items E1-E5 pending.

### E1: Retention jobs per COMPLIANCE_MATRIX.md §4
- **Status**: NOT IMPLEMENTED
- **Location**: `services/backend/.../compliance/retention/` (needs creation)
- **Acceptance**: Scheduled job deletes/anonymises past-retention data; asserted against fixtures
- **Tasks**:
  1. Create `RetentionService` with per-entity retention policies (chat messages, ai_messages, audit_logs, consents, data_requests, etc.)
  2. Create `RetentionScheduler` (Spring @Scheduled) - configurable cron
  3. Implement anonymization for PII-bearing records while preserving audit trail integrity
  4. Write tests asserting retention jobs work against fixtures
  5. Add metrics for jobs (deleted, anonymized counts)
- **DB impact**: May need soft-delete + anonymization strategy; financial/ledger records must NEVER be hard-deleted per design rules

### E2: Data-subject rights: export + erasure (DSAR)
- **Status**: PARTIALLY IMPLEMENTED? Check - Stage 9 status says "Privacy & DSAR (Export and Erasure) implemented and verified across Web, Flutter, and React Native"
- **Verify**: Check for PrivacyController, export/erase endpoints
- **Acceptance**: Export returns the subject's data; erasure removes/anonymises it, both asserted
- **Tasks if incomplete**:
  1. Verify `PrivacyController` endpoints: export/erase exist and are properly secured
  2. Ensure export returns comprehensive PII data in JSON
  3. Ensure erasure anonymizes (not hard-deletes financial/audit records)
  4. Add integration tests for DSAR flows

### E3: Blocking CI security gates
- **Status**: Gates exist but blocking behavior not demonstrated end-to-end
- **Acceptance**: A planted secret / critical vuln fails the pipeline
- **Tasks**:
  1. Configure GitHub Actions with gitleaks (blocking), trivy (container/filesystem, fail on HIGH/CRITICAL), dependency scanning
  2. Add RDS-public-access checks, SAST (SpotBugs/OWASP Dependency Check or equivalent)
  3. Make gates required in branch protection
  4. Test with a planted secret to verify blocking

### E4: Incident-response runbooks
- **Status**: Per docs "Written and linked from `docs/README.md`" - need to verify/create
- **Tasks**:
  1. Create `docs/INCIDENT_RESPONSE.md` with runbooks for: security breach, data leak, payment webhook compromise, AI guardrail bypass, DoS
  2. Link from docs/README.md
  3. Include IM8/GovTech compliance reporting requirements, escalation paths, on-call

### E5: Per-country emergency-number verification
- **Status**: Emergency detection exists (Stage 3); per-country number verification operational? Or pending
- **Acceptance**: `country_config` numbers validated against a maintained source
- **Tasks**:
  1. Add validation/verification logic for emergency numbers in country_config
  2. Create admin UI to maintain/verify emergency numbers
  3. Add tests asserting validation

## 2. STAGE 10 - Web, SEO, Growth (Priority: HIGH)

### F1: Localized error copy (`message_key` in the error envelope)
- **Status**: API_SPEC says error `message` is English; `message_key` not emitted
- **Acceptance**: Errors carry a stable `message_key`; a test asserts it
- **Tasks**:
  1. Update error envelope to include `message_key` (stable, not English text)
  2. Update exception handling across backend to emit message_key
  3. Update frontend (web/mobile) to resolve message_key via i18n, fallback to message
  4. Add tests

### F2: Localized SEO pages
- **Status**: NOT IMPLEMENTED (gate is "genuinely useful pages, indexable, with unique metadata")
- **Tasks**:
  1. Create localized landing pages for key intents by market (IN/SG) and locales
  2. Generate sitemaps with hreflang
  3. Unique metadata per locale/country (not thin duplicates)
  4. Ensure content is genuinely useful (not auto-generated boilerplate)

### F3: Country landing pages
- **Tasks**:
  1. Per-country content (India vs Singapore) with local context, currency, languages
  2. Distinct from generic pages, avoid thin duplicates

### F4: Pricing / how-it-works content
- **Status**: Placeholders exist
- **Tasks**: Replace with real copy reflecting business model

### F5: Expert + business signup funnels
- **Status**: API-only, no guided funnel
- **Tasks**:
  1. Build guided onboarding funnel for experts (web + mobile where applicable)
  2. Build business/provider signup funnel
  3. Multi-step with progress, validation, clear CTAs
  4. Connect to existing onboarding API

### F6: Referral programme
- **Status**: Design/work first
- **Tasks**:
  1. Design referral model (attribution, rewards, eligibility, abuse prevention)
  2. Implement referral codes, tracking, attribution
  3. Add tests for abuse controls (self-referral, fraud, etc.)
  4. UI for sharing/referral dashboard

## 3. STAGE 12 - AI Guardrails & Model Governance (Priority: HIGH)

### G1: Prohibition → blocking test map
- **Status**: Behaviors tested but not mapped per rule in AI_GUARDRAILS §1
- **Acceptance**: Each §1 rule has its own blocking test
- **Tasks**:
  1. Extract all prohibitions from AI_GUARDRAILS.md
  2. Create blocking unit/integration test per prohibition
  3. Document mapping in test or doc

### G2: PII redaction outbound + extended classes
- **Status**: Exists but extended corpus and outbound direction not fully verified
- **Classes to extend**: keys, tokens, passwords, addresses (full), in and out
- **Tasks**:
  1. Extend redaction patterns for API keys, auth tokens, JWTs, passwords, credit card patterns, full addresses
  2. Verify redaction in both directions (input to AI, output from AI)
  3. Create comprehensive test corpus
  4. Ensure flags carry kind, never the actual value

### G3: Prompt-injection attack corpus + regression gate
- **Tasks**:
  1. Build/maintain attack corpus (ignore previous, DAN, role hijacking, tool injection, jailbreaks)
  2. Add regression tests that fail on any bypass
  3. Integrate as gate in test suite

### G4: Self-evaluation gate where AI output reaches a user
- **Status**: Output re-validation exists server-side; §10 checklist not wired
- **Tasks**: Wire the AI_GUARDRAILS §10 self-evaluation checklist into output path before returning to user

### G5: Guardrail coverage reporting
- **Tasks**:
  1. Add metrics for guardrail hits (PII, injection, emergency, regulated, etc.)
  2. Expose via analytics/dashboard or metrics endpoint
  3. Track coverage over time

### G6: Model cards / rationale per enabled provider
- **Tasks**: Create versioned model cards per provider (capabilities, limitations, safety, data residency, evaluation)

### G7: Provider governance records (DPA, residency, DPIA, register)
- **External + code**: Record these in DB/config, track status

### G8: Red-team pass
- **External**: Third-party red team - document requirements

## 4. STAGE 6/7 MOBILE/RN ENHANCEMENTS (Priority: MEDIUM)
- Mobile RN: socket not opened in-app pending mobile sign-in - need to wire auth/session for mobile
- WebRTC provider selection external (Stage 7)
- FCM/APNs real adapters external

## 5. IMPLEMENTATION APPROACH
1. Start with Stage 9 (foundational security/compliance)
2. Then Stage 10 (UX/SEO/Growth - visible)
3. Then Stage 12 (AI guardrails)
4. Each item must have acceptance tests
5. Follow existing codebase patterns and conventions
6. No comments unless explicitly asked (per instructions) - but code should be self-documenting
7. Run lint/typecheck after changes

## 6. TESTING STRATEGY
- Backend: `bash scripts/test-backend.sh` or `mvn test`
- AI Platform: `uv run pytest` in services/ai-platform
- Web: `npm test`, `npm run lint`, `npm run typecheck`, `npm run build`
- Mobile RN: `npm test`, `npm run typecheck`
- Flutter: `flutter analyze`, `flutter test`
- Real-time: `npm test` in services/realtime
