import { describe, expect, it, vi } from 'vitest';

import {
  errorMessage,
  hasAdminRole,
  isTokenExpired,
  parseMfaChallenge,
  parseSession,
  tokenExpirySeconds,
} from './admin-auth';
import { backendLogin, backendRefresh, backendVerifyMfa } from './admin-backend';
import { fetchSession, postLogin, postMfa } from './admin-client';

/** A JWT whose payload is `claims`, base64url-encoded, with a throwaway header. */
const jwt = (claims: Record<string, unknown>): string => {
  const encode = (value: unknown) =>
    Buffer.from(JSON.stringify(value), 'utf8').toString('base64url');
  return `${encode({ alg: 'RS256', typ: 'JWT' })}.${encode(claims)}.signature`;
};

const sessionPayload = (overrides: Record<string, unknown> = {}) => ({
  success: true,
  data: {
    user_id: 'u-1',
    access_token: jwt({ exp: 2_000_000_000, sub: 'u-1' }),
    token_type: 'Bearer',
    expires_in: 900,
    refresh_token: 'rt-1',
    session_id: 's-1',
    roles: ['ADMIN'],
    mfa_enrollment_required: false,
    ...overrides,
  },
  meta: { request_id: 'r-1', timestamp: '2026-10-05T00:00:00Z' },
});

const errorPayload = (code: string, message: string, details?: Record<string, unknown>) => ({
  success: false,
  error: { code, message, ...(details === undefined ? {} : { details }) },
  meta: { request_id: 'r-1', timestamp: '2026-10-05T00:00:00Z' },
});

describe('hasAdminRole', () => {
  it('admits every operations role', () => {
    for (const role of ['ADMIN', 'SUPER_ADMIN', 'COMPLIANCE', 'COUNTRY_ADMIN']) {
      expect(hasAdminRole([role])).toBe(true);
    }
  });

  it('refuses customer and expert accounts — a right password is not a role', () => {
    expect(hasAdminRole(['CUSTOMER'])).toBe(false);
    expect(hasAdminRole(['EXPERT'])).toBe(false);
    expect(hasAdminRole(['CUSTOMER', 'EXPERT'])).toBe(false);
  });

  it('refuses an empty role list', () => {
    expect(hasAdminRole([])).toBe(false);
  });
});

describe('parseSession', () => {
  it('reads the ApiResponse envelope', () => {
    const session = parseSession(sessionPayload());
    expect(session?.userId).toBe('u-1');
    expect(session?.refreshToken).toBe('rt-1');
    expect(session?.roles).toEqual(['ADMIN']);
    expect(session?.expiresIn).toBe(900);
  });

  it('returns null without an access token rather than a half-session', () => {
    expect(parseSession(sessionPayload({ access_token: '' }))).toBeNull();
    expect(parseSession({ success: false })).toBeNull();
    expect(parseSession(null)).toBeNull();
  });

  it('returns null without a subject — a token that belongs to nobody', () => {
    expect(parseSession(sessionPayload({ user_id: '' }))).toBeNull();
  });
});

describe('parseMfaChallenge', () => {
  it('reads the MFA_REQUIRED challenge out of a 401', () => {
    const challenge = parseMfaChallenge(
      401,
      errorPayload('MFA_REQUIRED', 'A second factor is required to complete sign-in', {
        mfa_token: 'mfa-1',
        mfa_method: 'TOTP',
        expires_in: 300,
      }),
    );
    expect(challenge).toEqual({ mfaToken: 'mfa-1', method: 'TOTP', expiresInSeconds: 300 });
  });

  it('is not a challenge when the status or the code differs', () => {
    expect(parseMfaChallenge(200, errorPayload('MFA_REQUIRED', 'x', { mfa_token: 'm' }))).toBeNull();
    expect(parseMfaChallenge(401, errorPayload('UNAUTHENTICATED', 'nope'))).toBeNull();
  });

  it('is null when the challenge token is missing — nothing to verify against', () => {
    expect(parseMfaChallenge(401, errorPayload('MFA_REQUIRED', 'x'))).toBeNull();
  });
});

describe('errorMessage', () => {
  it('reads the platform error envelope', () => {
    expect(errorMessage(errorPayload('UNAUTHENTICATED', 'That sign-in was refused.'))).toBe(
      'That sign-in was refused.',
    );
  });

  it('returns null when there is no message', () => {
    expect(errorMessage(null)).toBeNull();
    expect(errorMessage({ success: true })).toBeNull();
  });
});

describe('token expiry', () => {
  it('reads exp from a JWT payload', () => {
    expect(tokenExpirySeconds(jwt({ exp: 1_700_000_000 }))).toBe(1_700_000_000);
  });

  it('treats an unreadable token as expired rather than as valid', () => {
    expect(tokenExpirySeconds('not-a-jwt')).toBeNull();
    expect(isTokenExpired('not-a-jwt', 1_700_000_000)).toBe(true);
  });

  it('rotates before the token dies, inside the skew window', () => {
    const token = jwt({ exp: 1_000 });
    expect(isTokenExpired(token, 900)).toBe(false);
    // 20 seconds left, 30-second skew: sending it would produce a 401 partway
    // through the caller's work.
    expect(isTokenExpired(token, 980)).toBe(true);
  });
});

describe('backendLogin', () => {
  it('returns a session on 200', async () => {
    const fetchImpl = vi.fn(async () => new Response(JSON.stringify(sessionPayload()), { status: 200 }));
    const result = await backendLogin(
      'http://localhost:8080',
      { countryCode: 'IN', identifier: 'ops@example.com', password: 'pw' },
      fetchImpl,
    );
    expect(result.kind).toBe('session');
    expect(fetchImpl).toHaveBeenCalledWith(
      'http://localhost:8080/v1/auth/login',
      expect.objectContaining({
        method: 'POST',
        body: JSON.stringify({
          country_code: 'IN',
          identifier: 'ops@example.com',
          password: 'pw',
        }),
      }),
    );
  });

  it('returns the challenge on MFA_REQUIRED', async () => {
    const fetchImpl = vi.fn(
      async () =>
        new Response(
          JSON.stringify(
            errorPayload('MFA_REQUIRED', 'A second factor is required', { mfa_token: 'mfa-9' }),
          ),
          { status: 401 },
        ),
    );
    const result = await backendLogin(
      'http://localhost:8080',
      { countryCode: 'IN', identifier: 'ops@example.com', password: 'pw' },
      fetchImpl,
    );
    expect(result.kind).toBe('mfa');
    if (result.kind === 'mfa') expect(result.challenge.mfaToken).toBe('mfa-9');
    expect(fetchImpl).toHaveBeenCalled();
  });

  it('returns the backend refusal on a bad password', async () => {
    const fetchImpl = vi.fn(
      async () => new Response(JSON.stringify(errorPayload('UNAUTHENTICATED', 'Refused.')), { status: 401 }),
    );
    const result = await backendLogin(
      'http://localhost:8080',
      { countryCode: 'IN', identifier: 'ops@example.com', password: 'pw' },
      fetchImpl,
    );
    expect(result.kind).toBe('denied');
    if (result.kind === 'denied') expect(result.message).toBe('Refused.');
  });

  it('reports an unreachable backend as unavailable, not as a wrong password', async () => {
    const fetchImpl = vi.fn(async () => {
      throw new Error('ECONNREFUSED');
    });
    const result = await backendLogin(
      'http://localhost:8080',
      { countryCode: 'IN', identifier: 'ops@example.com', password: 'pw' },
      fetchImpl,
    );
    expect(result.kind).toBe('unavailable');
    if (result.kind === 'unavailable') expect(result.message).toContain('not reachable');
  });
});

describe('backendVerifyMfa', () => {
  it('posts the challenge cookie and the six digits', async () => {
    const fetchImpl = vi.fn(async () => new Response(JSON.stringify(sessionPayload()), { status: 200 }));
    const result = await backendVerifyMfa('http://localhost:8080', 'mfa-9', '123456', fetchImpl);
    expect(result.kind).toBe('session');
    expect(fetchImpl).toHaveBeenCalledWith(
      'http://localhost:8080/v1/auth/mfa/verify',
      expect.objectContaining({ body: JSON.stringify({ mfa_token: 'mfa-9', code: '123456' }) }),
    );
  });

  it('surfaces a bad code as a refusal the form can show', async () => {
    const fetchImpl = vi.fn(
      async () =>
        new Response(JSON.stringify(errorPayload('UNAUTHENTICATED', 'That code is invalid or has expired')), {
          status: 401,
        }),
    );
    const result = await backendVerifyMfa('http://localhost:8080', 'mfa-9', '000000', fetchImpl);
    expect(result.kind).toBe('denied');
  });
});

describe('backendRefresh', () => {
  it('rotates a refresh token into a new session', async () => {
    const fetchImpl = vi.fn(async () => new Response(JSON.stringify(sessionPayload()), { status: 200 }));
    const session = await backendRefresh('http://localhost:8080', 'rt-1', fetchImpl);
    expect(session?.accessToken.length).toBeGreaterThan(0);
    expect(fetchImpl).toHaveBeenCalledWith(
      'http://localhost:8080/v1/auth/refresh',
      expect.objectContaining({ body: JSON.stringify({ refresh_token: 'rt-1' }) }),
    );
  });

  it('returns null when the family was revoked — the console signs out', async () => {
    const fetchImpl = vi.fn(
      async () => new Response(JSON.stringify(errorPayload('UNAUTHENTICATED', 'revoked')), { status: 401 }),
    );
    expect(await backendRefresh('http://localhost:8080', 'rt-1', fetchImpl)).toBeNull();
  });
});

describe('browser client', () => {
  it('posts the login form fields under their API names', async () => {
    const fetchImpl = vi.fn(async () => new Response(JSON.stringify({ ok: true }), { status: 200 }));
    const outcome = await postLogin(
      { countryCode: 'SG', identifier: 'ops@example.com', password: 'pw' },
      fetchImpl,
    );
    expect(outcome.ok).toBe(true);
    expect(fetchImpl).toHaveBeenCalledWith(
      '/api/auth/login',
      expect.objectContaining({
        body: JSON.stringify({
          country_code: 'SG',
          identifier: 'ops@example.com',
          password: 'pw',
        }),
      }),
    );
  });

  it('carries mfaRequired through so the form can swap to the code step', async () => {
    const fetchImpl = vi.fn(
      async () => new Response(JSON.stringify({ ok: false, mfaRequired: true, method: 'TOTP' }), { status: 401 }),
    );
    const outcome = await postLogin({ countryCode: 'IN', identifier: 'a', password: 'b' }, fetchImpl);
    expect(outcome.mfaRequired).toBe(true);
  });

  it('posts the six-digit code on its own', async () => {
    const fetchImpl = vi.fn(async () => new Response(JSON.stringify({ ok: true }), { status: 200 }));
    await postMfa('123456', fetchImpl);
    expect(fetchImpl).toHaveBeenCalledWith(
      '/api/auth/mfa',
      expect.objectContaining({ body: JSON.stringify({ code: '123456' }) }),
    );
  });

  it('reports unreachable sign-in as a message rather than throwing into the form', async () => {
    const fetchImpl = vi.fn(async () => {
      throw new Error('offline');
    });
    const outcome = await postMfa('123456', fetchImpl);
    expect(outcome.ok).toBe(false);
    expect(outcome.message).toContain('could not reach');
  });

  it('reads the session status the nav renders from', async () => {
    const fetchImpl = vi.fn(
      async () =>
        new Response(JSON.stringify({ authenticated: true, roles: ['ADMIN'], operator: true }), {
          status: 200,
        }),
    );
    const session = await fetchSession(fetchImpl);
    expect(session).toEqual({ authenticated: true, roles: ['ADMIN'], operator: true });
  });

  it('treats an unreadable session reply as signed out rather than guessing', async () => {
    const fetchImpl = vi.fn(async () => new Response('not json', { status: 200 }));
    expect(await fetchSession(fetchImpl).then((s) => s.authenticated)).toBe(false);
  });
});
