import { errorResponse, proxyAuth, readJsonBody, requireString } from '@/lib/auth-routes';

export const dynamic = 'force-dynamic';

/**
 * POST /api/auth/register — customer sign-up.
 *
 * Password rules are the backend's, not duplicated here: a client-side copy
 * that disagrees with the server only teaches people that one of them lies.
 * The server's validation error is shown as it comes back.
 */
export async function POST(request: Request) {
  const body = await readJsonBody(request);
  if (!body) return errorResponse(400, 'VALIDATION_ERROR', 'Request body must be JSON.');

  const email = requireString(body, 'email');
  if (typeof email !== 'string') return email;
  const phone = requireString(body, 'phone');
  if (typeof phone !== 'string') return phone;
  const password = requireString(body, 'password');
  if (typeof password !== 'string') return password;

  const countryCode =
    typeof body['country_code'] === 'string' && body['country_code'].length === 2
      ? body['country_code']
      : 'IN';
  const preferredLanguage =
    typeof body['preferred_language'] === 'string' && body['preferred_language'].length > 0
      ? body['preferred_language']
      : 'en';

  // Optional profile fields. Passed through untouched — length and content rules are the
  // backend's (it caps and sanitises), and duplicating them here only teaches people that
  // one of the two lies.
  const bio =
    typeof body['bio'] === 'string' && body['bio'].trim().length > 0 ? body['bio'].trim() : null;
  const interests = Array.isArray(body['interests'])
    ? body['interests'].filter((tag): tag is string => typeof tag === 'string')
    : undefined;

  return proxyAuth(
    '/v1/auth/register',
    {
      country_code: countryCode,
      email,
      phone,
      password,
      preferred_language: preferredLanguage,
      ...(bio ? { bio } : {}),
      ...(interests && interests.length > 0 ? { interests } : {}),
    },
    201,
  );
}
