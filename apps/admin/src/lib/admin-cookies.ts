import { cookies } from 'next/headers';

import {
  MFA_COOKIE,
  REFRESH_COOKIE,
  ROLES_COOKIE,
  SESSION_COOKIE,
  type AdminSession,
  type MfaChallenge,
} from './admin-auth';

// Declared in `admin-auth` so the middleware can share them without pulling in
// `next/headers`; re-exported here because this is where cookie code lives.
export { MFA_COOKIE, REFRESH_COOKIE, ROLES_COOKIE, SESSION_COOKIE };

/**
 * Cookie plumbing for the operations console — item S11.
 *
 * Four cookies, and the split is the point:
 *
 * - `popelry_admin_session` — the access token. httpOnly, so no script on this
 *   origin can read it; the browser's only job is to send it back.
 * - `popelry_admin_refresh` — the refresh token. httpOnly as well, and it is
 *   never handed to the page: rotation happens in the proxy, so a stolen page
 *   cannot extend a session it managed to read.
 * - `popelry_admin_roles` — readable by the page, because the nav has to say
 *   whose session this is and which roles it carries. Roles are not a secret
 *   from the person who holds them; the token they came from is.
 * - `popelry_admin_mfa` — the pending second-factor challenge, httpOnly and
 *   short-lived. Keeping it server-side is why the browser only ever posts a
 *   six-digit code: the challenge token is never something a script can hold
 *   hostage or exfiltrate.
 */

/** 30 days, matching `AuthProperties.refreshTokenTtl`. */
export const REFRESH_MAX_AGE = 60 * 60 * 24 * 30;
/** The challenge window, matching `AuthProperties.mfaTokenTtl` (5 minutes). */
export const MFA_MAX_AGE = 60 * 5;

const isSecure = process.env.NODE_ENV === 'production';

const base = { httpOnly: true, sameSite: 'lax' as const, path: '/', secure: isSecure };

/** Writes a completed session. Called only from route handlers, never a page. */
export async function setSessionCookies(session: AdminSession): Promise<void> {
  const jar = await cookies();
  const maxAge = Math.max(60, Math.floor(session.expiresIn));
  jar.set(SESSION_COOKIE, session.accessToken, { ...base, maxAge });
  if (session.refreshToken.length > 0) {
    jar.set(REFRESH_COOKIE, session.refreshToken, { ...base, maxAge: REFRESH_MAX_AGE });
  }
  // Readable on purpose — see the note above. Same lifetime as the session so
  // the nav never claims roles for a session that has already gone.
  jar.set(ROLES_COOKIE, JSON.stringify(session.roles), {
    httpOnly: false,
    sameSite: 'lax',
    path: '/',
    secure: isSecure,
    maxAge,
  });
}

/** Stores the pending second-factor challenge between the two sign-in steps. */
export async function setMfaCookie(challenge: MfaChallenge): Promise<void> {
  const jar = await cookies();
  jar.set(MFA_COOKIE, challenge.mfaToken, {
    ...base,
    maxAge: Math.max(60, Math.floor(challenge.expiresInSeconds)),
  });
}

/** Drops everything. Called on sign-out, on a refused rotation and on a 401. */
export async function clearSessionCookies(): Promise<void> {
  const jar = await cookies();
  for (const name of [SESSION_COOKIE, REFRESH_COOKIE, ROLES_COOKIE, MFA_COOKIE]) {
    jar.delete(name);
  }
}

/** The challenge is spent: it goes the moment a session exists. */
export async function clearMfaCookie(): Promise<void> {
  const jar = await cookies();
  jar.delete(MFA_COOKIE);
}

export type StoredSession = { accessToken: string; refreshToken: string | null };

export async function readSession(): Promise<StoredSession | null> {
  const jar = await cookies();
  const accessToken = jar.get(SESSION_COOKIE)?.value;
  if (accessToken === undefined || accessToken.length === 0) return null;
  const refreshToken = jar.get(REFRESH_COOKIE)?.value ?? null;
  return { accessToken, refreshToken };
}

export async function readMfaToken(): Promise<string | null> {
  const jar = await cookies();
  const token = jar.get(MFA_COOKIE)?.value;
  return token === undefined || token.length === 0 ? null : token;
}

/**
 * Whether this request may render the console at all — the gate the `(console)`
 * layout applies before it renders a page.
 *
 * Read-only on purpose: a layout may redirect but it may not write cookies, so
 * an expired session passes the gate here and is rotated by `adminToken()` in
 * the proxy route that actually needs it. `ADMIN_DEV_TOKEN` is the local
 * preview seam (see `admin-proxy.ts`) and is what keeps `node scripts/dev.mjs`
 * usable before an operations account exists.
 */
export async function hasConsoleAccess(): Promise<boolean> {
  const stored = await readSession();
  if (stored !== null) return true;
  return (process.env.ADMIN_DEV_TOKEN ?? '').trim().length > 0;
}
