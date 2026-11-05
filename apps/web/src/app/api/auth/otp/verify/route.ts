import { errorResponse, proxyAuth, readJsonBody, requireString } from '@/lib/auth-routes';

export const dynamic = 'force-dynamic';

/** POST /api/auth/otp/verify — a correct code issues the session (backend `/v1/auth/otp/verify`). */
export async function POST(request: Request) {
  const body = await readJsonBody(request);
  if (!body) return errorResponse(400, 'VALIDATION_ERROR', 'Request body must be JSON.');

  const phone = requireString(body, 'phone');
  if (typeof phone !== 'string') return phone;
  const otp = requireString(body, 'otp');
  if (typeof otp !== 'string') return otp;

  const countryCode =
    typeof body['country_code'] === 'string' && body['country_code'].length === 2
      ? body['country_code']
      : 'IN';

  return proxyAuth(
    '/v1/auth/otp/verify',
    { country_code: countryCode, phone, otp, purpose: 'LOGIN' },
    200,
  );
}
