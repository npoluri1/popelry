# Stage 1 Status — Identity & Core Actors

> Verification report. The test counts below come from running the suite, not from reading it.

---

## Verdict

**Stage 1 is complete and verified against its exit gate.**

`DELIVERY_PLAN.md` §3 defines the gate as: *register → verify → login → MFA →
role-scoped access, with cross-user access returning 403.* That path is exercised
end to end over real HTTP in `AuthFlowTest.stage1ExitGate`.

| Deliverable | State |
|---|---|
| OAuth2/OIDC-style auth, JWT + refresh rotation, reuse detection | ✅ Self-issued RS256, rotating refresh families, reuse revokes the family |
| OTP (India +91, Singapore +65) | ✅ Request/verify, hashed with a server pepper, attempt- and rate-limited |
| Google, Apple sign-in | ✅ id_token verified against provider JWKS with audience check |
| MFA (TOTP + WebAuthn) for expert/admin roles | ✅ TOTP implemented to RFC 6238; WebAuthn via Yubico's server library |
| Country, language, city selection at registration | ✅ Validated against `country_config` and `cities` |
| RBAC: 9 roles, `COUNTRY_ADMIN` scoping | ✅ Permissions seeded in V3; role from the token, country from the row |
| Customer, Expert, Admin base modules | ✅ Customer and Admin present; Expert role exists (profile module is Stage 2) |

---

## Verification

| Suite | Command | Result |
|---|---|---|
| Backend (all) | `bash scripts/test-backend.sh` | ✅ **58 passed**, 0 failed |
| Auth unit tests | `mvn -B test -Dtest='TotpGeneratorTest,TokenCodecTest,SecretCipherTest,JwtTokenServiceTest'` | ✅ 17 passed |
| Stage 1 exit gate | `mvn -B test -Dtest=AuthFlowTest` | ✅ 3 passed |

`scripts/test-backend.sh` runs the suite in Docker (Maven + a Postgres with the
`popelry_test` database created on demand), because neither a local JDK nor a
`popelry_test` database exists on a fresh machine — the previous `make test-backend`
instructions assumed both.

The exit-gate test asserts, in order: registration issues a usable session; the
token works on `/v1/profile`; an OTP verifies the phone; refresh rotates; a
replayed refresh token returns `REFRESH_TOKEN_REUSE` **and** the rotated token is
dead too (family revocation); login issues a new session; a wrong password is a
generic 401; a customer is refused 403 on the admin endpoint; an admin token is
allowed; a Singapore `COUNTRY_ADMIN` is refused `RESOURCE_NOT_IN_SCOPE` for an
Indian user; TOTP enrols and confirms; login then stops at `MFA_REQUIRED`; step-up
with the next code completes; sessions are listable.

Two further tests exist purely as guards, described under defects below.

---

## Defects found and fixed in this pass

| # | Defect | Why it mattered |
|---|---|---|
| 1 | **Authentication had never worked.** `application.yml` pointed the resource server's `jwk-set-uri` at `http://localhost:8080/.well-known/jwks.json` — the service's own address, at which no endpoint existed. | The decoder tried to fetch signing keys over HTTP from the process that was serving the request. Every authenticated call returned 401. `AuthProperties`'s own javadoc claimed this block had been removed; it had not. The block is now gone and the decoder is built in-process from `SigningKeyProvider`. |
| 2 | **Security bookkeeping was rolled back by the failure it recorded.** `recordFailedLogin`, `incrementOtpAttempts` and `revokeFamily` were called and then an exception was thrown — inside `@Transactional`. | Account lockout never engaged (a five-try limit became unlimited tries), OTP attempt limits never engaged (the six-digit space stayed searchable), and refresh-token reuse detection revoked the family and then silently rolled the revocation back. Fixed with `AuthBookkeeping` (`REQUIRES_NEW`), and guarded by `accountLockoutEngages` and `otpIsAttemptLimited`. |
| 3 | **`@PreAuthorize` denials were reported as 500s.** The catch-all `@ExceptionHandler(Exception.class)` matched Spring Security's `AccessDeniedException`. | A working authorization control looked like a server fault, and a client branching on the status would retry what it must not. Now an explicit 403 handler. |
| 4 | **A `@ClientIp` resolver did not exist.** A raw `X-Forwarded-For` value is a chain, not an address. | Passing `"1.2.3.4, 10.0.0.1"` into an `inet` column aborts the request — a valid login failing with a 500. |
| 5 | **TOTP enrolment was replayable within its window.** | A code observed over a shoulder worked a second time. `last_used_step` makes a code single-use; enrolment also cannot be confirmed with the same code twice. |

---

## Notable design decisions

- **We are the issuer and the verifier.** Tokens are RS256 and the public key is
  served at `/.well-known/jwks.json`, so an external verifier never needs a shared
  secret. Swapping in an external OIDC provider later is a bean change.
- **The MFA token has a different audience** (`popelry-mfa`) from a session token
  (`popelry-api`) and is verified by a separate decoder. A half-authenticated token
  therefore cannot be used as a session even if a filter is misconfigured.
- **WebAuthn verification is Yubico's `webauthn-server-core`, not hand-rolled.**
  The verification path parses CBOR and checks an ES256/RS256 signature over
  authenticator data — code where a subtle bug fails *open*. Yubico 2.9.0 and 2.8.1
  both pull a Jackson SNAPSHOT transitively; 2.8.1 resolves cleanly under the Spring
  Boot parent's `jackson-bom`, which is why it is pinned there.
- **Nothing stores a credential in recoverable form** except the TOTP shared secret,
  which must be readable to verify a code and is AES-GCM encrypted with a key from
  configuration. Refresh tokens and OTP codes are hashes (OTP keyed, because six
  digits are trivially enumerated).
- **`/internal/dev/token` is gated twice** — a config flag *and* a shared secret, with
  the secret empty by default. It mints a token for given roles and cannot read or
  create state.

---

## Known limitations

Stated plainly, so they are not mistaken for finished work:

- **The signing key is ephemeral by default.** With no `JWT_PRIVATE_KEY_PEM` /
  `JWT_PRIVATE_KEY_FILE`, a key is generated per process and the startup log warns.
  Deployment must supply one and set `popelry.auth.key.fail-on-ephemeral=true`.
- **OTP delivery is a log line outside `local`/`test`.** No SMS provider is wired;
  `OtpSender` is the seam.
- **Social sign-in is off until client ids are configured.** With no audience
  configured the verifier refuses rather than accepting an unverifiable token.
- **MFA is mandatory for privileged roles, but not enforced at login.** A user with
  an `ADMIN` role and no MFA receives `mfa_enrollment_required: true` and a session.
  Refusing the session would leave them no way to enrol. Privileged actions are gated
  by method security; a follow-up should require MFA for those roles before any
  privileged action rather than merely prompting.
- **`/internal/**` is network-restricted, not identity-restricted.** Service identity
  still needs mTLS or a signed service token.
- **The Expert base module is the role only.** Expert profile, documents and
  verification are Stage 2 deliverables.

---

## Migrations

`V3__identity_auth.sql` adds `refresh_tokens`, `otp_challenges`,
`user_totp_credentials`, `webauthn_credentials`, `webauthn_challenges`,
`social_identities` and `login_attempts`; adds lockout columns to `users`; and seeds
the `permissions` / `role_permissions` that the nine roles map onto. `SUPER_ADMIN` is
granted by set difference, so a permission added in a later migration is granted
without editing V3.
