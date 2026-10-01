# Mobile & Web Client Security Guardrails

> Security requirements for the **clients**: the Next.js web app and admin portal, the
> Flutter mobile app, and the React Native client. The server-side model is in
> `SECURITY_THREAT_MODEL.md`; the model layer's guardrails are in `AI_GUARDRAILS.md`.
>
> Frameworks: **OWASP ASVS 4.0** (web/API) and **OWASP MASVS / MASTG** (mobile).
> Every control below is a review item, and the marked ones are **blocking** CI/release
> gates.

---

## 1. Client security principles

1. **The client is hostile.** It runs on a device the attacker controls. Nothing the
   client asserts is trusted — not a price, a state, a duration, a refund amount or a
   role.
2. **No secrets in the bundle.** No API keys, provider keys, signing secrets or
   internal hostnames ship in JS or an app binary. A key in a bundle is a public key.
3. **Tokens are credentials.** Store them as securely as the platform allows; never in
   a place another app or a script can read.
4. **Minimise what leaves the device.** Send the least data needed; redact PII client-
   side where practical; never log PII.
5. **Fail closed on the client too.** A failed integrity check degrades to a safe
   screen, not to an unguarded one.

---

## 2. Web (Next.js web + admin) — ASVS mapping

### 2.1 Transport and headers (blocking)

| Control | Requirement |
|---|---|
| TLS | HTTPS only; HSTS with `includeSubDomains`, long max-age |
| CSP | Strict Content-Security-Policy; no `unsafe-inline`/`unsafe-eval` in the app; nonce/hash for scripts |
| Other headers | `X-Content-Type-Options: nosniff`, `Referrer-Policy: strict-origin-when-cross-origin`, `Permissions-Policy` minimised, `frame-ancestors` deny |
| Cookies | `Secure`, `HttpOnly`, `SameSite`; session cookies never readable by JS |

The backend already sends HSTS and a strict referrer policy (`SecurityConfig`); the web
apps set their own headers in `apps/web/next.config.mjs` and `apps/admin/next.config.mjs`.

> This section previously pointed at `apps/admin/src/lib/security-headers*`. Only
> `security-headers.test.ts` exists — there is no implementation file, because the headers are
> declared in `next.config.mjs` rather than in a helper module. The test reads that config
> directly, which is the stronger arrangement: it asserts the headers that are actually shipped
> instead of the ones a helper claims to produce.

### 2.2 Input and output (blocking)

- **XSS.** No `dangerouslySetInnerHTML` with untrusted data; sanitise any rich content;
  React escaping is the default — do not defeat it.
- **CSRF.** State-changing requests are not vulnerable to CSRF (bearer tokens in
  headers, not ambient cookies, or a CSRF token where cookies are used).
- **SSRF.** The Next.js server must never fetch a user-supplied URL. The intake proxy
  (`apps/web/src/proxy.ts`, route handlers) calls only known internal services.
- **Open redirect.** Redirect targets are an allowlist, never a raw `?next=` value.
- **Prototype pollution / unsafe deserialisation.** Validate JSON shape at the boundary.
- **Dependency risk.** `npm audit` / SCA is a blocking gate; lockfiles pinned.

### 2.3 Secrets and server/client boundary

- No server-only env var may be imported into a client component. Anything prefixed for
  the browser (`NEXT_PUBLIC_*`) must be safe to publish.
- The browser never reaches the AI platform or the database; it calls the backend only.

### 2.4 Admin portal (stricter)

- MFA mandatory for all admin roles; staff SSO preferred; no shared accounts.
- Session timeout shorter than customer sessions; re-auth for sensitive actions (refund,
  role change, ledger read).
- Every admin action is audited server-side; the UI must not imply an unaudited path.

---

## 3. Mobile (Flutter + React Native) — MASVS mapping

### 3.1 Storage (MASVS-STORAGE) (blocking)

| Control | Requirement |
|---|---|
| Tokens | iOS Keychain / Android Keystore (secure storage), **not** `AsyncStorage`/`SharedPreferences` in plaintext |
| Biometrics | Available for unlocking the app / step-up; never the sole factor for money |
| Sensitive files | No PII in world-readable files, logs, caches, screenshots or backups |
| Clipboard | Sensitive values (full card, ID numbers) never copied implicitly |
| Screenshots | ID-document and payment screens block screen capture where the OS supports it |

### 3.2 Crypto (MASVS-CRYPTO)

- Use platform crypto; never hand-roll. No MD5/SHA-1 for security purposes. No hard-coded
  keys or IVs.

### 3.3 Authentication (MASVS-AUTH)

- OAuth2/OIDC + PKCE; no implicit flow. Refresh rotation handled by the server; the app
  must not reuse a rotated refresh token.
- Logout clears tokens from secure storage and invalidates the session server-side.

### 3.4 Network (MASVS-NETWORK) (blocking)

- **No cleartext.** ATS on iOS; `network_security_config` blocking cleartext on Android.
- **Certificate pinning** for the API domain, with a documented rotation plan (pinning
  without rotation is an outage waiting to happen).
- No user-installed CA trust in release builds.

### 3.5 Platform interaction (MASVS-PLATFORM)

- **Deep links / intents** validated: host + path matched against a known set; no
  arbitrary URL loading; no implicit exported components.
- **WebView**: disabled by default; if used, no JS bridge to native, no file access, no
  arbitrary navigation, only allowlisted origins.
- **Permissions** minimised: request only when needed, with a purpose string that
  explains why. No contacts/SMS/background-location unless a feature requires it.

### 3.6 Resilience (MASVS-RESILIENCE) — risk-based

- Obfuscation/minification (R8/ProGuard; Hermes bytecode) for release builds.
- Root/jailbreak detection is advisory: it may **warn** or **gate high-risk actions**,
  but the server must not rely on a client integrity signal for authorization.
- Anti-tampering signals (signature check) feed risk scoring, never sole trust.

### 3.7 Logging and telemetry

- No PII, tokens, or full request/response bodies in client logs, crash reports or
  analytics events. Crash logs scrub breadcrumbs.

### 3.8 Release hygiene (blocking)

- Release builds must not contain debug flags, test endpoints, or verbose logging.
- CI fails if a secret-pattern scan hits the bundle or the repo.
- App signing keys are stored outside the repo with restricted access.

---

## 4. Client ↔ AI guardrails

- **The client cannot re-rank experts.** It renders the order the server returned. A
  client that can re-rank can decide who gets a paid session.
- **The client cannot compute money.** Price, duration, refund are server values; the
  client may only display them.
- **The client timer is display-only.** Billing is server-observed (`ConsultationMeter`).
- **The AI label comes from the server** (`disclosure`); it is never a hard-coded string.
- **Emergency numbers come from `country_config`**, never from a client constant.
- **Never render raw model output.** Render validated fields; unknown categories are
  dropped server-side and must not reappear client-side.

---

## 5. Privacy in the client

- Consent toggles are purpose-bound and written through `POST /v1/consents`, not stored
  only locally.
- Data-subject requests (access/erasure) are surfaced in-app where the market requires.
- Analytics events carry no PII; event names are stable and reviewed.
- Screenshots of the app must not expose PII on the app switcher (blur/cover on
  background).

---

## 6. Testing and CI gates

| Gate | Applies to | Blocking |
|---|---|---|
| Dependency/SCA scan | web, admin, mobile | ✅ |
| Secret-pattern scan (bundle + repo) | all | ✅ |
| CSP/header assertion tests | web, admin | ✅ |
| Insecure-storage check (no tokens in plaintext) | mobile | ✅ |
| Cleartext-blocked assertion | mobile | ✅ |
| axe/Lighthouse accessibility | web, admin | ✅ (see `UI_UX_SPEC.md`) |
| Static analysis (TypeScript strict, detekt/ktlint, Dart analyze) | all | ✅ |
| Manual keyboard + screen-reader pass | critical flows | per release |
| Mobile pentest (MASVS) | before significant launch | per release train |

---

## 7. Threat quick-reference

| Threat | Control |
|---|---|
| Token theft from device | Secure storage, biometric lock, short-lived access tokens |
| MITM | TLS + certificate pinning |
| XSS in web | CSP, escaping, sanitisation, no untrusted `innerHTML` |
| CSRF | Header-based auth / CSRF tokens |
| SSRF via proxy | Server fetches only known internal services |
| Deep-link hijack | Allowlisted host/path, no arbitrary navigation |
| Contract/price tampering | Server-authoritative money and state |
| PII leakage in logs/analytics | Scrubbing + no-PII policy |
| Repackaged app | Signature check → risk signal, server-side authorization |

---

*The client is a renderer of server truth, and it is treated as hostile. Any control
whose correctness depends on the client behaving is not a control.*
