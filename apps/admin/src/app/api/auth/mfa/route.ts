import { hasAdminRole } from '@/lib/admin-auth';
import { backendVerifyMfa } from '@/lib/admin-backend';
import {
  clearMfaCookie,
  clearSessionCookies,
  readMfaToken,
  setSessionCookies,
} from '@/lib/admin-cookies';
import { backendUrl, json, JSON_HEADERS } from '@/lib/admin-proxy';

/**
 * `POST /api/auth/mfa` — the second half of sign-in (item S11).
 *
 * The browser posts six digits and nothing else. The challenge that proves
 * those digits belong to *this* sign-in attempt was parked in an httpOnly cookie
 * by `/api/auth/login`, so there is no way to replay a challenge the client
 * fetched earlier or borrowed from another tab.
 *
 * The same role gate as the password step applies: a second factor proves the
 * account, it does not make the account an operator.
 */
export const runtime = 'nodejs';

export async function POST(request: Request) {
  const body = (await request.json().catch(() => null)) as { code?: unknown } | null;
  const code = typeof body?.code === 'string' ? body.code.trim() : '';
  if (code.length === 0) {
    return json({ ok: false, message: 'Enter the 6-digit code from your authenticator app.' }, 400);
  }

  const mfaToken = await readMfaToken();
  if (mfaToken === null) {
    return json({ ok: false, message: 'Start signing in again — that code has expired.' }, 401);
  }

  const result = await backendVerifyMfa(backendUrl(), mfaToken, code);

  if (result.kind === 'mfa') {
    // The challenge was refused as a challenge: keep the cookie so the operator
    // can retry without retyping a password, and say what happened.
    return json({ ok: false, message: 'That code was not accepted. Try the next one.' }, 401);
  }

  if (result.kind !== 'session') {
    await clearSessionCookies();
    return json({ ok: false, message: result.message }, result.kind === 'denied' ? 401 : 503);
  }

  if (!hasAdminRole(result.session.roles)) {
    await clearSessionCookies();
    await clearMfaCookie();
    return json(
      { ok: false, message: 'This account has no operations role, so the console stays closed.' },
      403,
    );
  }

  await setSessionCookies(result.session);
  await clearMfaCookie();
  return new Response(JSON.stringify({ ok: true, roles: result.session.roles }), {
    status: 200,
    headers: JSON_HEADERS,
  });
}
