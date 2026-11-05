/**
 * The server-side development session — shared by every authenticated seam.
 *
 * ## Why this exists
 *
 * The web app has no sign-in yet (Stage 1 shipped the backend flows; the browser
 * was deliberately left without a sign-in control until there is a real session to
 * hold). Anything that is authenticated *by definition* — a booking is a promise
 * made by an identified customer, and a data-export request is a request for one
 * person's data — therefore cannot work until a session exists.
 *
 * So this module mints a **local development session** by calling the backend's
 * config-gated `/internal/dev/token`, and hands it to server-side callers only.
 * Three things keep that from being a back door:
 *
 * 1. It is off unless `POPELRY_DEV_AUTH=1` **and** `DEV_TOKEN_SECRET` is set.
 *    `devAuthEnabled()` is false in every environment that has not opted in, and
 *    callers 404 rather than degrade.
 * 2. The token is minted on the server and never reaches the browser. The client
 *    calls our own route handlers; the bearer token stays in this process.
 * 3. It mints a token for one seeded fixture identity, so it cannot be used to act
 *    as an arbitrary user. The backend's dev endpoint is itself gated by a shared
 *    secret, exactly as `DevTokenController` documents.
 *
 * When real sign-in lands, the token comes from the session cookie and the only
 * thing that changes here is `mintDevToken`.
 *
 * ## Real sign-in has landed
 *
 * The browser session is two httpOnly cookies written by the `/api/auth/*` route
 * handlers: `popelry_at` (the access token) and `popelry_rt` (the refresh token).
 * `authedJson` now prefers the access cookie and only falls back to `mintDevToken`
 * when there is no session — so every authenticated seam works both ways with one
 * code path, and turning the dev seam off leaves real sign-in intact.
 *
 * Rotation stays in route handlers on purpose: only they may call `cookies().set`,
 * and a refresh that is not persisted is reuse detection's exact trigger — the
 * backend revokes the whole family when a consumed refresh token reappears. So no
 * server component ever refreshes; `/api/auth/me` does it and re-issues the cookie.
 *
 * ## Why the identity is never a parameter
 *
 * Nothing in this file, or in the modules that use it, accepts a user id from the
 * caller. The earlier privacy routes read an `x-user-id` request header and passed
 * it to the backend — which meant any unauthenticated caller could name any user id
 * and receive their entire data export, or anonymise their account. The backend
 * ignores that header entirely and reads the subject from the verified JWT, so the
 * exposure was entirely client-side; but the header was forwarded, so it read as a
 * supported capability to anyone reading the code. There is now no code path that
 * takes a target identity.
 */

import { cookies } from 'next/headers';
import type { NextResponse } from 'next/server';

import { BackendApiError, asRecord, asString, backendFailure } from './backend-error';

// Re-exported so the server-side callers of this module keep a single import site. The
// definition lives in `backend-error.ts` because client components need the type and this
// module is server-only — see that file's header.
export { BackendApiError, backendFailure };

export const BACKEND_URL = process.env.BACKEND_URL ?? 'http://localhost:8080';

/** A token is short-lived and per-call; a long one would outlive the request that made it. */
export const BACKEND_TIMEOUT_MS = 30_000;

// ---------------------------------------------------------------- real session

export const ACCESS_COOKIE = 'popelry_at';
export const REFRESH_COOKIE = 'popelry_rt';
/** Matches the backend's `refresh-token-ttl: 30d` so the cookie never outlives the token. */
export const REFRESH_MAX_AGE_SECONDS = 30 * 24 * 60 * 60;

/** The shape of the backend's session response, parsed defensively. */
export interface SessionPayload {
  userId: string;
  accessToken: string;
  expiresIn: number;
  refreshToken: string | null;
  sessionId: string | null;
  roles: string[];
  mfaEnrollmentRequired: boolean;
}

/**
 * Reads a session out of a backend response envelope (`{success, data}`).
 * Returns null rather than throwing so a caller can treat "not a session" and
 * "no body" the same way.
 */
export function parseSession(payload: unknown): SessionPayload | null {
  const data = asRecord(asRecord(payload)['data']);
  const accessToken = asString(data['access_token']);
  if (accessToken.length === 0) return null;
  const refreshToken = asString(data['refresh_token']);
  const userId = asString(data['user_id']);
  const sessionId = asString(data['session_id']);
  const roles = Array.isArray(data['roles'])
    ? (data['roles'] as unknown[]).filter((role): role is string => typeof role === 'string')
    : [];
  return {
    userId,
    accessToken,
    expiresIn: typeof data['expires_in'] === 'number' ? (data['expires_in'] as number) : 900,
    refreshToken: refreshToken.length > 0 ? refreshToken : null,
    sessionId: sessionId.length > 0 ? sessionId : null,
    roles,
    mfaEnrollmentRequired: data['mfa_enrollment_required'] === true,
  };
}

/** Reads the access cookie. Null outside a request scope (tests) or when signed out. */
export async function readAccessCookie(): Promise<string | null> {
  try {
    const store = await cookies();
    return store.get(ACCESS_COOKIE)?.value ?? null;
  } catch {
    return null;
  }
}

/** Reads the refresh cookie, same failure semantics as the access cookie. */
export async function readRefreshCookie(): Promise<string | null> {
  try {
    const store = await cookies();
    return store.get(REFRESH_COOKIE)?.value ?? null;
  } catch {
    return null;
  }
}

const cookieOptions = (maxAge: number) => ({
  httpOnly: true,
  sameSite: 'lax' as const,
  secure: process.env.NODE_ENV === 'production',
  path: '/',
  maxAge,
});

/**
 * Writes the session cookies onto a route-handler response. Route handlers only:
 * `cookies().set` throws anywhere else, which is exactly what keeps rotation out of
 * server components.
 */
export function applySession(response: NextResponse, session: SessionPayload): void {
  response.cookies.set(ACCESS_COOKIE, session.accessToken, cookieOptions(session.expiresIn));
  if (session.refreshToken) {
    response.cookies.set(REFRESH_COOKIE, session.refreshToken, cookieOptions(REFRESH_MAX_AGE_SECONDS));
  }
}

/** Removes both cookies — used on logout and on a failed rotation. */
export function clearSession(response: NextResponse): void {
  response.cookies.set(ACCESS_COOKIE, '', { ...cookieOptions(0), maxAge: 0 });
  response.cookies.set(REFRESH_COOKIE, '', { ...cookieOptions(0), maxAge: 0 });
}

/**
 * Rotates the refresh token and returns the new session, or null.
 *
 * Call from a route handler only: the new refresh token must be persisted with
 * `applySession` in the same response, or the next rotation reads a consumed token
 * and the backend's reuse detection revokes the family (which is correct behaviour
 * for an attacker and a catastrophic logout for a user).
 */
export async function rotateSession(): Promise<SessionPayload | null> {
  const refreshToken = await readRefreshCookie();
  if (!refreshToken) return null;
  let response: Response;
  try {
    response = await fetch(`${BACKEND_URL}/v1/auth/refresh`, {
      method: 'POST',
      headers: { accept: 'application/json', 'content-type': 'application/json' },
      body: JSON.stringify({ refresh_token: refreshToken }),
      signal: AbortSignal.timeout(BACKEND_TIMEOUT_MS),
      cache: 'no-store',
    });
  } catch {
    return null;
  }
  if (!response.ok) return null;
  return parseSession(await readJson(response));
}

/**
 * The fixture customer seeded by `V8__stage4_booking_demo.sql`.
 *
 * Deliberately a fixed identity rather than a random one: the demo data and the
 * data the visitor creates have to belong to the same customer, or the pages they
 * are testing render empty and look broken.
 */
export const DEV_CUSTOMER_ID = '11111111-1111-4111-8111-111111111111';
const DEV_CUSTOMER_COUNTRY = 'IN';

/** True only when local authenticated flows are explicitly switched on. */
export function devAuthEnabled(): boolean {
  return process.env.POPELRY_DEV_AUTH === '1' && Boolean(process.env.DEV_TOKEN_SECRET);
}

/**
 * True when an authenticated backend call can succeed right now: a real browser
 * session exists, or the local dev seam is on.
 *
 * The booking pages and routes used to gate on the dev seam alone, which told a
 * signed-in customer that booking was "switched off in this environment" — the
 * exact lie the real session was built to remove. `authedJson` already prefers the
 * access cookie and falls back to the mint only when there is none, so this gate
 * matches what the call it guards will actually do.
 */
export async function hasWebSession(): Promise<boolean> {
  return (await readAccessCookie()) !== null || devAuthEnabled();
}

export async function readJson(response: Response): Promise<unknown> {
  try {
    return await response.json();
  } catch {
    return null;
  }
}

/** Mints a local-only customer token. Throws when the seam is not configured. */
export async function mintDevToken(): Promise<string> {
  const secret = process.env.DEV_TOKEN_SECRET;
  if (!secret) {
    throw new BackendApiError(500, 'DEV_AUTH_DISABLED', 'DEV_TOKEN_SECRET is not configured.');
  }

  let response: Response;
  try {
    response = await fetch(`${BACKEND_URL}/internal/dev/token`, {
      method: 'POST',
      headers: { 'content-type': 'application/json', 'X-Dev-Token-Secret': secret },
      body: JSON.stringify({
        subject: DEV_CUSTOMER_ID,
        roles: ['CUSTOMER'],
        country_code: DEV_CUSTOMER_COUNTRY,
      }),
      signal: AbortSignal.timeout(BACKEND_TIMEOUT_MS),
      // A token is short-lived and per-call. Caching one would be caching a credential.
      cache: 'no-store',
    });
  } catch {
    throw new BackendApiError(503, 'BACKEND_UNAVAILABLE', 'The backend is not reachable.');
  }

  const payload = await readJson(response);
  if (!response.ok) throw backendFailure(response.status, payload, 'The backend refused the request.');

  const token = asString(asRecord(asRecord(payload)['data'])['access_token']);
  if (token.length === 0) {
    throw new BackendApiError(502, 'NO_TOKEN', 'The backend returned no access token.');
  }
  return token;
}

/**
 * An authenticated backend call. Returns the parsed JSON envelope.
 *
 * The bearer token is attached here and nowhere else, which is what keeps it server-side:
 * there is no code path from a browser request to a backend call that does not go
 * through this function, so there is no header a client can influence.
 */
export async function authedJson(
  path: string,
  init: { method?: string; body?: unknown; idempotencyKey?: string } = {},
): Promise<unknown> {
  // The signed-in browser session first; the local dev seam only when there is none.
  const token = (await readAccessCookie()) ?? (await mintDevToken());
  const headers: Record<string, string> = {
    accept: 'application/json',
    authorization: `Bearer ${token}`,
  };
  if (init.body !== undefined) headers['content-type'] = 'application/json';
  if (init.idempotencyKey !== undefined) headers['Idempotency-Key'] = init.idempotencyKey;

  let response: Response;
  try {
    response = await fetch(`${BACKEND_URL}${path}`, {
      method: init.method ?? 'GET',
      headers,
      body: init.body === undefined ? undefined : JSON.stringify(init.body),
      signal: AbortSignal.timeout(BACKEND_TIMEOUT_MS),
      // Per-customer and changes on every write. Caching would show one visitor
      // another's data.
      cache: 'no-store',
    });
  } catch {
    throw new BackendApiError(503, 'BACKEND_UNAVAILABLE', 'The backend is not reachable.');
  }

  const payload = await readJson(response);
  if (!response.ok) throw backendFailure(response.status, payload, 'The backend refused the request.');
  return payload;
}
