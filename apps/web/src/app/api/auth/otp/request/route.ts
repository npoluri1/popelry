import { NextResponse } from 'next/server';

import { NO_STORE, errorResponse, readJsonBody, requireString } from '@/lib/auth-routes';
import {
  BACKEND_TIMEOUT_MS,
  BACKEND_URL,
  backendFailure,
  readJson,
} from '@/lib/dev-session';

export const dynamic = 'force-dynamic';

/**
 * POST /api/auth/otp/request — asks the backend to send an OTP.
 *
 * The response is the timing contract only (`expires_in`, `resend_after`); the
 * code itself never touches this server outside local dev, where the backend's
 * `LoggingOtpSender` prints it to the console that is running the stack.
 */
export async function POST(request: Request) {
  const body = await readJsonBody(request);
  if (!body) return errorResponse(400, 'VALIDATION_ERROR', 'Request body must be JSON.');

  const phone = requireString(body, 'phone');
  if (typeof phone !== 'string') return phone;
  const countryCode =
    typeof body['country_code'] === 'string' && body['country_code'].length === 2
      ? body['country_code']
      : 'IN';

  let upstream: Response;
  try {
    upstream = await fetch(`${BACKEND_URL}/v1/auth/otp/request`, {
      method: 'POST',
      headers: { 'content-type': 'application/json', accept: 'application/json' },
      body: JSON.stringify({ country_code: countryCode, phone, purpose: 'LOGIN' }),
      signal: AbortSignal.timeout(BACKEND_TIMEOUT_MS),
      cache: 'no-store',
    });
  } catch {
    return errorResponse(503, 'BACKEND_UNAVAILABLE', 'The sign-in service is not reachable.');
  }

  const payload = await readJson(upstream);
  if (!upstream.ok) {
    const failure = backendFailure(upstream.status, payload, 'The code could not be sent.');
    return NextResponse.json(
      { error: { code: failure.code, message: failure.message, details: failure.details } },
      { status: upstream.status, headers: NO_STORE },
    );
  }
  return NextResponse.json(payload, { status: 202, headers: NO_STORE });
}
