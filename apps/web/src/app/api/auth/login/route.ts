import { errorResponse, proxyAuth, readJsonBody, requireString } from '@/lib/auth-routes';

export const dynamic = 'force-dynamic';

/**
 * POST /api/auth/login — email/phone + password against `POST /v1/auth/login`.
 *
 * A backend `MFA_REQUIRED` (401 with `{details: {mfa_token, …}}`) is forwarded
 * with its status and details: the client shows the second-factor step, and
 * `mfa_token` is what `/api/auth/mfa` completes it with.
 */
export async function POST(request: Request) {
  const body = await readJsonBody(request);
  if (!body) return errorResponse(400, 'VALIDATION_ERROR', 'Request body must be JSON.');

  const identifier = requireString(body, 'identifier');
  if (typeof identifier !== 'string') return identifier;
  const password = requireString(body, 'password');
  if (typeof password !== 'string') return password;

  const countryCode =
    typeof body['country_code'] === 'string' && body['country_code'].length === 2
      ? body['country_code']
      : 'IN';

  return proxyAuth(
    '/v1/auth/login',
    { country_code: countryCode, identifier, password },
    200,
  );
}
