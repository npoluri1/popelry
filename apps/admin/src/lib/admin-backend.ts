import {
  errorMessage,
  parseMfaChallenge,
  parseSession,
  type AdminSession,
  type MfaChallenge,
} from './admin-auth';

/**
 * The console's calls to the backend auth endpoints — the impure half of S11.
 *
 * One rule inherited from `support.ts`: the fetch implementation is a parameter
 * with a `globalThis` default, so every branch here (session, MFA challenge,
 * refusal, unreachable backend) is covered by a unit test that needs no server.
 *
 * Note what is *not* here: no credential is ever returned to the browser. A
 * successful call produces a session that the route handler writes into httpOnly
 * cookies; the client sees `{ ok: true }` or a message.
 */

export type FetchLike = (input: string, init?: RequestInit) => Promise<Response>;

const defaultFetchImpl: FetchLike = (input, init) => globalThis.fetch(input, init);

export const AUTH_TIMEOUT_MS = 10_000;

export type LoginResult =
  | { kind: 'session'; session: AdminSession }
  | { kind: 'mfa'; challenge: MfaChallenge }
  | { kind: 'denied'; message: string }
  | { kind: 'unavailable'; message: string };

const attempt = async (
  url: string,
  body: unknown,
  fetchImpl: FetchLike,
): Promise<{ status: number; payload: unknown } | null> => {
  try {
    const response = await fetchImpl(url, {
      method: 'POST',
      headers: { 'content-type': 'application/json', accept: 'application/json' },
      body: JSON.stringify(body),
      signal: AbortSignal.timeout(AUTH_TIMEOUT_MS),
      cache: 'no-store',
    });
    const payload: unknown = await response.json().catch(() => null);
    return { status: response.status, payload };
  } catch {
    return null;
  }
};

const classify = (result: { status: number; payload: unknown } | null): LoginResult => {
  if (result === null) {
    return {
      kind: 'unavailable',
      message: 'The backend is not reachable. Start it, then try again.',
    };
  }
  const challenge = parseMfaChallenge(result.status, result.payload);
  if (challenge !== null) return { kind: 'mfa', challenge };

  if (result.status >= 200 && result.status < 300) {
    const session = parseSession(result.payload);
    if (session !== null) return { kind: 'session', session };
    return { kind: 'denied', message: 'The backend returned a session this console cannot use.' };
  }

  if (result.status === 401 || result.status === 403) {
    return {
      kind: 'denied',
      message: errorMessage(result.payload) ?? 'That sign-in was refused.',
    };
  }
  return {
    kind: 'unavailable',
    message: errorMessage(result.payload) ?? 'Sign-in could not be completed.',
  };
};

/** `POST /v1/auth/login` — password only. */
export async function backendLogin(
  backendUrl: string,
  credentials: { countryCode: string; identifier: string; password: string },
  fetchImpl: FetchLike = defaultFetchImpl,
): Promise<LoginResult> {
  const result = await attempt(
    `${backendUrl}/v1/auth/login`,
    {
      country_code: credentials.countryCode,
      identifier: credentials.identifier,
      password: credentials.password,
    },
    fetchImpl,
  );
  return classify(result);
}

/** `POST /v1/auth/mfa/verify` — completes the challenge login stopped at. */
export async function backendVerifyMfa(
  backendUrl: string,
  mfaToken: string,
  code: string,
  fetchImpl: FetchLike = defaultFetchImpl,
): Promise<LoginResult> {
  const result = await attempt(
    `${backendUrl}/v1/auth/mfa/verify`,
    { mfa_token: mfaToken, code },
    fetchImpl,
  );
  return classify(result);
}

/** `POST /v1/auth/refresh` — rotates a refresh token into a fresh session. */
export async function backendRefresh(
  backendUrl: string,
  refreshToken: string,
  fetchImpl: FetchLike = defaultFetchImpl,
): Promise<AdminSession | null> {
  const result = await attempt(`${backendUrl}/v1/auth/refresh`, { refresh_token: refreshToken }, fetchImpl);
  if (result === null || result.status < 200 || result.status >= 300) return null;
  return parseSession(result.payload);
}

/** `POST /v1/auth/logout` — best effort: the local cookies are cleared anyway. */
export async function backendLogout(
  backendUrl: string,
  accessToken: string,
  fetchImpl: FetchLike = defaultFetchImpl,
): Promise<void> {
  try {
    await fetchImpl(`${backendUrl}/v1/auth/logout`, {
      method: 'POST',
      headers: { authorization: `Bearer ${accessToken}` },
      signal: AbortSignal.timeout(AUTH_TIMEOUT_MS),
      cache: 'no-store',
    });
  } catch {
    // A refused or unreachable revocation still ends this browser's session.
  }
}
