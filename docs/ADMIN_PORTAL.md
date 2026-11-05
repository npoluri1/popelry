# Operations console sign-in (S11)

*How `apps/admin` authenticates, and what you have to do once to give someone a door to open.*

## The shape of it

The console does not have its own credential store. An operator is a **normal backend account that
holds an operations role**, and sign-in goes through the same `/v1/auth/*` endpoints the public web
app uses:

```
browser                     apps/admin (Next.js)                Spring Boot
  |                                |                                 |
  |  POST /api/auth/login         |                                 |
  |------------------------------>|  POST /v1/auth/login            |
  |                               |-------------------------------->|
  |                               |<-- session | MFA_REQUIRED | 401 |
  |<-- { ok } + Set-Cookie        |                                 |
  |                                |                                 |
  |  GET /api/support/complaints  |                                 |
  |------------------------------>|  Authorization: Bearer <cookie>  |
  |                               |-------------------------------->|
```

Route handlers own the credential; the browser only ever holds cookies. Four cookies:

| Cookie | httpOnly | Why |
|---|---|---|
| `popelry_admin_session` | yes | the access token. No script on this origin can read it. |
| `popelry_admin_refresh` | yes | rotated by `adminToken()` inside the proxy, never handed to a page. |
| `popelry_admin_roles` | no | the nav has to say whose session this is. Roles are not a secret from the person who holds them; the token is. |
| `popelry_admin_mfa` | yes | the pending second-factor challenge, so the browser only ever posts six digits. |

Access is gated in `src/app/(console)/layout.tsx`, which redirects to `/login` before any console
page renders. The gate is server-side and read-only: an expired session passes the gate and is
rotated by `adminToken()` in the proxy route that needs it, where writing a cookie is allowed.

## The role gate

`hasAdminRole()` is an allow-list: `ADMIN`, `SUPER_ADMIN`, `COMPLIANCE`, `COUNTRY_ADMIN`. A correct
password with none of those returns **403** and no cookies — deliberately, because "has at least one
role" would open the console to every expert and customer on the platform.

## Provisioning the first admin

An administrator cannot promote themselves; that is the point. Grant the role once, directly:

```bash
# 1. Register (or use an existing) account through the normal flow.
curl -X POST http://localhost:8080/v1/auth/register -H 'content-type: application/json' \
  -d '{"country_code":"IN","email":"ops@example.com","password":"<12+ chars>","preferred_language":"en"}'

# 2. Grant the role. ADMIN is country-scoped, so country_code must match the account's.
docker exec -i popelry-postgres psql -U popelry -d popelry <<'SQL'
INSERT INTO user_roles (user_id, role_id, country_code)
SELECT u.id, r.id, u.country_code
FROM users u, roles r
WHERE u.email = 'ops@example.com' AND r.code = 'ADMIN'
ON CONFLICT DO NOTHING;
SQL
```

Then sign in at `http://localhost:3001/login` with that email, the `IN`/`SG` country the account was
registered under, and the password. Accounts with MFA enabled are prompted for the six-digit code as
a second step on the same form.

> The country select is not decoration. The backend keys an account by `(identifier, country_code)`,
> so the same email under the other market is a different account — leaving it out makes sign-in
> fail in a way that reads as "wrong password".

## Local preview without an account

Set `ADMIN_DEV_TOKEN` (a token minted by `/internal/dev/token` with the roles you want) and the gate
accepts requests with no session cookie at all. That is the seam the console had before sign-in
existed; it is an environment variable and never set in production. Signing in normally still works
alongside it.

## When OIDC arrives

Nothing here changes except who writes the cookie: the OIDC callback sets `popelry_admin_session`
instead of `/api/auth/login` doing it. The role gate, the proxy's rotation and the four-cookie split
all stay, which is why the role check lives in one function rather than in the login route.
