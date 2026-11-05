/**
 * The server half of `/api/auth/*` — shared by the route handlers so each
 * handler is a thin verb rather than a copy of the same proxy dance.
 *
 * Rules encoded here:
 *
 * 1. **The browser never sees a token.** Every backend call is made from a route
 *    handler; the session travels only in httpOnly cookies.
 * 2. **Errors keep the backend's envelope.** `{error: {code, message, details}}`
 *    is forwarded as-is (status included) so the client has one error path and
 *    `MFA_REQUIRED` keeps the `mfa_token` its second step needs.
 * 3. **Rotation persists or does not happen.** A rotated refresh token is written
 *    to the cookie in the same response, never returned to the client, because a
 *    rotation the browser does not store is reuse detection's trigger.
 */

import { NextResponse } from 'next/server';

import {
  BACKEND_TIMEOUT_MS,
  BACKEND_URL,
  applySession,
  backendFailure,
  clearSession,
  parseSession,
  readAccessCookie,
  readJson,
  rotateSession,
} from './dev-session';

export const NO_STORE = { 'cache-control': 'no-store, private' } as const;

export function errorResponse(
  status: number,
  code: string,
  message: string,
  details?: Record<string, unknown>,
): NextResponse {
  return NextResponse.json(
    { error: details === undefined ? { code, message } : { code, message, details } },
    { status, headers: NO_STORE },
  );
}

/** Parses a JSON body. Null means "not valid JSON" — the caller answers 400. */
export async function readJsonBody(request: Request): Promise<Record<string, unknown> | null> {
  try {
    const body: unknown = await request.json();
    if (typeof body !== 'object' || body === null) return null;
    return body as Record<string, unknown>;
  } catch {
    return null;
  }
}

const asString = (value: unknown, fallback = ''): string =>
  typeof value === 'string' ? value : fallback;

/**
 * Calls an auth endpoint on the backend and either establishes the session
 * cookies or forwards the failure envelope verbatim.
 *
 * `successStatus` is what the client sees on success (200 for login, 201 for
 * register) — the session itself is the body, minus the tokens.
 */
export async function proxyAuth(
  path: string,
  body: unknown,
  successStatus: number,
): Promise<NextResponse> {
  let upstream: Response;
  try {
    upstream = await fetch(`${BACKEND_URL}${path}`, {
      method: 'POST',
      headers: { 'content-type': 'application/json', accept: 'application/json' },
      body: JSON.stringify(body),
      signal: AbortSignal.timeout(BACKEND_TIMEOUT_MS),
      cache: 'no-store',
    });
  } catch {
    return errorResponse(503, 'BACKEND_UNAVAILABLE', 'The sign-in service is not reachable.');
  }

  const payload = await readJson(upstream);

  if (!upstream.ok) {
    const failure = backendFailure(upstream.status, payload, 'The request was refused.');
    return NextResponse.json(
      {
        error: {
          code: failure.code,
          message: failure.message,
          // MFA_REQUIRED carries {mfa_token, mfa_method, expires_in}: the second
          // factor cannot complete without it, so it must reach the client.
          details: failure.details,
        },
      },
      { status: upstream.status, headers: NO_STORE },
    );
  }

  const session = parseSession(payload);
  if (!session) {
    return errorResponse(502, 'SESSION_MALFORMED', 'No session was returned.');
  }

  const response = NextResponse.json(
    {
      user_id: session.userId,
      roles: session.roles,
      mfa_enrollment_required: session.mfaEnrollmentRequired,
    },
    { status: successStatus, headers: NO_STORE },
  );
  applySession(response, session);
  return response;
}

/** GET `/api/auth/me` — profile, with one rotation attempt when the access token aged out. */
export async function meResponse(): Promise<NextResponse> {
  const access = await readAccessCookie();
  let profile = await fetchProfile(access);

  if (profile === null) {
    // The access cookie is absent or expired. One rotation, persisted here.
    const rotated = await rotateSession();
    if (rotated) {
      profile = await fetchProfile(rotated.accessToken);
      if (profile !== null) {
        const response = NextResponse.json({ user: profile }, { headers: NO_STORE });
        applySession(response, rotated);
        return response;
      }
    }
    return errorResponse(401, 'UNAUTHENTICATED', 'Sign in to continue.');
  }

  return NextResponse.json({ user: profile }, { headers: NO_STORE });
}

/** POST `/api/auth/refresh` — rotate and persist, or 401. */
export async function refreshResponse(): Promise<NextResponse> {
  const rotated = await rotateSession();
  if (!rotated) return errorResponse(401, 'UNAUTHENTICATED', 'Your session has ended.');
  const response = NextResponse.json({ ok: true }, { headers: NO_STORE });
  applySession(response, rotated);
  return response;
}

/** POST `/api/auth/logout` — revoke at the backend, then clear the cookies. */
export async function logoutResponse(): Promise<NextResponse> {
  const access = await readAccessCookie();
  if (access) {
    try {
      await fetch(`${BACKEND_URL}/v1/auth/logout`, {
        method: 'POST',
        headers: { authorization: `Bearer ${access}` },
        signal: AbortSignal.timeout(BACKEND_TIMEOUT_MS),
        cache: 'no-store',
      });
    } catch {
      // The local session must die even when the backend is unreachable —
      // otherwise "log out" on a flaky network leaves a live cookie behind.
    }
  }
  const response = NextResponse.json({ ok: true }, { headers: NO_STORE });
  clearSession(response);
  return response;
}

/** The caller's profile from the backend, or null for "not signed in". */
async function fetchProfile(token: string | null): Promise<Record<string, unknown> | null> {
  if (!token) return null;
  let upstream: Response;
  try {
    upstream = await fetch(`${BACKEND_URL}/v1/profile`, {
      headers: { authorization: `Bearer ${token}`, accept: 'application/json' },
      signal: AbortSignal.timeout(BACKEND_TIMEOUT_MS),
      cache: 'no-store',
    });
  } catch {
    return null;
  }
  if (upstream.status === 401 || upstream.status === 403) return null;
  if (!upstream.ok) return null;
  const payload = await readJson(upstream);
  const data = (payload as Record<string, unknown> | null)?.['data'];
  if (typeof data !== 'object' || data === null) return null;
  return data as Record<string, unknown>;
}

/** Validation helper shared by the form routes. */
export function requireString(
  body: Record<string, unknown>,
  field: string,
): NextResponse | string {
  const value = asString(body[field]);
  if (value.length === 0) {
    return errorResponse(
      400,
      'VALIDATION_ERROR',
      `${field} is required.`,
      { field, reason: 'required' },
    );
  }
  return value;
}
