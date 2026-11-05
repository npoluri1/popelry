import { hasAdminRole } from '@/lib/admin-auth';
import { backendLogin } from '@/lib/admin-backend';
import { clearSessionCookies, setMfaCookie, setSessionCookies } from '@/lib/admin-cookies';
import { backendUrl, json, JSON_HEADERS } from '@/lib/admin-proxy';

/**
 * `POST /api/auth/login` — item S11, the operations console's sign-in.
 *
 * The credential goes to the Java backend and nowhere else; this route is a
 * gate, not an authenticator. Three outcomes, and the middle one is why this
 * file exists:
 *
 *  1. The backend issues a session. If it carries an operations role, the
 *     tokens are written to httpOnly cookies and the client is told `ok`. If it
 *     does not, the session is refused here — a customer or an expert account
 *     must not reach the console just because their password was right.
 *  2. The backend answers `MFA_REQUIRED`. The challenge is parked in a
 *     short-lived httpOnly cookie and the client is told to ask for the code.
 *     The challenge token itself never reaches the browser.
 *  3. Anything else: a message, no cookies.
 *
 * Cookies are cleared before every attempt so a failed sign-in can never leave
 * the previous operator's session in place behind an error message.
 */
export const runtime = 'nodejs';

type LoginBody = {
  country_code?: unknown;
  identifier?: unknown;
  password?: unknown;
};

export async function POST(request: Request) {
  const body = (await request.json().catch(() => null)) as LoginBody | null;
  const countryCode = typeof body?.country_code === 'string' ? body.country_code : '';
  const identifier = typeof body?.identifier === 'string' ? body.identifier.trim() : '';
  const password = typeof body?.password === 'string' ? body.password : '';

  if (countryCode.length === 0 || identifier.length === 0 || password.length === 0) {
    await clearSessionCookies();
    return json(
      { ok: false, message: 'Country, identifier and password are all required.' },
      400,
    );
  }

  await clearSessionCookies();

  const result = await backendLogin(backendUrl(), { countryCode, identifier, password });

  if (result.kind === 'mfa') {
    await setMfaCookie(result.challenge);
    return json({ ok: false, mfaRequired: true, method: result.challenge.method }, 401);
  }

  if (result.kind !== 'session') {
    return json({ ok: false, message: result.message }, result.kind === 'denied' ? 401 : 503);
  }

  if (!hasAdminRole(result.session.roles)) {
    return json(
      {
        ok: false,
        message: 'This account has no operations role, so the console stays closed.',
      },
      403,
    );
  }

  await setSessionCookies(result.session);
  return new Response(JSON.stringify({ ok: true, roles: result.session.roles }), {
    status: 200,
    headers: JSON_HEADERS,
  });
}
