import { errorResponse, proxyAuth, readJsonBody, requireString } from '@/lib/auth-routes';

export const dynamic = 'force-dynamic';

/**
 * POST /api/auth/mfa — completes the second factor that `POST /api/auth/login`
 * refused with `MFA_REQUIRED`. The `mfa_token` from that refusal is what makes
 * this call work; it is single-use and short-lived (5 minutes), so it lives in
 * the client's form state and nowhere else.
 */
export async function POST(request: Request) {
  const body = await readJsonBody(request);
  if (!body) return errorResponse(400, 'VALIDATION_ERROR', 'Request body must be JSON.');

  const mfaToken = requireString(body, 'mfa_token');
  if (typeof mfaToken !== 'string') return mfaToken;
  const code = requireString(body, 'code');
  if (typeof code !== 'string') return code;

  return proxyAuth('/v1/auth/mfa/verify', { mfa_token: mfaToken, code }, 200);
}
