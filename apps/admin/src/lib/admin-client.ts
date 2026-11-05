import { type FetchLike } from './admin-backend';

/**
 * The browser half of sign-in — item S11.
 *
 * Every function here calls this app's own `/api/auth/*` routes, never the Java
 * backend: the credential and both tokens live in httpOnly cookies, so the page
 * only ever handles an outcome (`ok`, `mfaRequired`, a message). The fetch
 * implementation is injectable for the same reason it is in `support.ts` — the
 * branch a test needs is usually the one that needs a running server.
 *
 * `globalThis.fetch` rather than a bare `fetch`, which `eslint.config.mjs`
 * bans across this console: all outbound traffic goes through a named function
 * someone can read and review.
 */
const defaultFetchImpl: FetchLike = (input, init) => globalThis.fetch(input, init);

export type AuthOutcome = {
  ok: boolean;
  /** The backend wants a second factor before it issues a session. */
  mfaRequired?: boolean;
  method?: string;
  message?: string;
  roles?: string[];
};

const post = async (
  path: string,
  body: unknown,
  fetchImpl: FetchLike,
): Promise<AuthOutcome> => {
  try {
    const response = await fetchImpl(path, {
      method: 'POST',
      headers: { 'content-type': 'application/json', accept: 'application/json' },
      body: JSON.stringify(body),
      cache: 'no-store',
    });
    const payload = (await response.json().catch(() => null)) as AuthOutcome | null;
    if (payload === null) return { ok: false, message: 'The console received an unreadable reply.' };
    return payload;
  } catch {
    return { ok: false, message: 'The console could not reach sign-in. Is the app running?' };
  }
};

export function postLogin(
  input: { countryCode: string; identifier: string; password: string },
  fetchImpl: FetchLike = defaultFetchImpl,
): Promise<AuthOutcome> {
  return post(
    '/api/auth/login',
    {
      country_code: input.countryCode,
      identifier: input.identifier,
      password: input.password,
    },
    fetchImpl,
  );
}

export function postMfa(code: string, fetchImpl: FetchLike = defaultFetchImpl): Promise<AuthOutcome> {
  return post('/api/auth/mfa', { code }, fetchImpl);
}

export function postLogout(fetchImpl: FetchLike = defaultFetchImpl): Promise<AuthOutcome> {
  return post('/api/auth/logout', {}, fetchImpl);
}

export type SessionState = { authenticated: boolean; roles: string[]; operator: boolean };

/** What the sign-in page and the nav need to know about the current cookies. */
export async function fetchSession(fetchImpl: FetchLike = defaultFetchImpl): Promise<SessionState> {
  try {
    const response = await fetchImpl('/api/auth/session', { cache: 'no-store' });
    const payload = (await response.json().catch(() => null)) as Partial<SessionState> | null;
    if (payload === null || typeof payload.authenticated !== 'boolean') {
      return { authenticated: false, roles: [], operator: false };
    }
    return {
      authenticated: payload.authenticated,
      roles: Array.isArray(payload.roles)
        ? payload.roles.filter((entry): entry is string => typeof entry === 'string')
        : [],
      operator: payload.operator === true,
    };
  } catch {
    return { authenticated: false, roles: [], operator: false };
  }
}
