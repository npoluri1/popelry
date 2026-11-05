import { afterEach, describe, expect, it, vi } from 'vitest';

import {
  AuthError,
  fetchProfile,
  login,
  loginOrChallenge,
  parseProfile,
  parseSession,
  register,
  requestOtp,
  verifyOtp,
} from './api';

/**
 * The contract test for this client, written from the server's side: the shapes
 * are `AuthController`'s DTOs, so a contract change shows up here as a failing
 * assertion rather than as a null field in a sign-in screen after a release.
 *
 * `fetch` is stubbed rather than pointed at a running backend — these tests run
 * on a build machine with no emulator, no Docker and no JDK, which is the only
 * reason the auth contract is verified at all in this app.
 */

type Stub = { status: number; body: unknown } | { networkError: true };

function stubFetch(stub: Stub): void {
  vi.stubGlobal(
    'fetch',
    vi.fn(async () => {
      if ('networkError' in stub) throw new TypeError('network');
      return {
        status: stub.status,
        json: async () => stub.body,
      } as Response;
    }),
  );
}

const sessionPayload = {
  success: true,
  data: {
    user_id: '11111111-1111-4111-8111-111111111111',
    access_token: 'at-1',
    token_type: 'Bearer',
    expires_in: 900,
    refresh_token: 'rt-1',
    session_id: '22222222-2222-4222-8222-222222222222',
    roles: ['CUSTOMER'],
    mfa_enrollment_required: false,
  },
};

afterEach(() => {
  vi.unstubAllGlobals();
});

describe('parseSession', () => {
  it('reads the backend SessionResponse, envelope included', () => {
    const session = parseSession(sessionPayload);
    expect(session).not.toBeNull();
    expect(session?.userId).toBe('11111111-1111-4111-8111-111111111111');
    expect(session?.accessToken).toBe('at-1');
    expect(session?.refreshToken).toBe('rt-1');
    expect(session?.expiresIn).toBe(900);
    expect(session?.roles).toEqual(['CUSTOMER']);
    expect(session?.mfaEnrollmentRequired).toBe(false);
  });

  it('refuses a payload with no access token rather than issuing an empty one', () => {
    expect(parseSession({ success: true, data: { user_id: 'u' } })).toBeNull();
    expect(parseSession(null)).toBeNull();
  });

  it('keeps a session that has no refresh token as null, not empty string', () => {
    const session = parseSession({
      data: { access_token: 'at-2', refresh_token: '', user_id: 'u' },
    });
    expect(session?.refreshToken).toBeNull();
  });
});

describe('parseProfile', () => {
  it('reads ProfileView, which serializes its Java names', () => {
    const profile = parseProfile({
      success: true,
      data: {
        userId: 'u-1',
        email: 'a@b.c',
        phone: null,
        displayName: 'Asha',
        status: 'ACTIVE',
        roles: ['CUSTOMER'],
        countryCode: 'IN',
        preferredLanguage: 'hi',
        mfaEnabled: true,
      },
    });
    expect(profile).toMatchObject({
      userId: 'u-1',
      email: 'a@b.c',
      phone: null,
      displayName: 'Asha',
      roles: ['CUSTOMER'],
      countryCode: 'IN',
      preferredLanguage: 'hi',
      mfaEnabled: true,
    });
  });

  it('returns null for a payload with no identity', () => {
    expect(parseProfile({ data: { email: 'a@b.c' } })).toBeNull();
  });
});

describe('login', () => {
  it('returns a signed-in outcome on 200', async () => {
    stubFetch({ status: 200, body: sessionPayload });
    const outcome = await login('asha@example.com', 'correct horse');
    expect(outcome.kind).toBe('signed-in');
    if (outcome.kind === 'signed-in') expect(outcome.session.accessToken).toBe('at-1');
  });

  it('throws a coded AuthError on refusal', async () => {
    stubFetch({
      status: 401,
      body: {
        error: { code: 'INVALID_CREDENTIALS', message: 'Those details are not right.' },
      },
    });
    await expect(login('asha@example.com', 'wrong')).rejects.toMatchObject({
      code: 'INVALID_CREDENTIALS',
      status: 401,
    });
  });

  it('carries message_key so the UI can translate instead of printing prose', async () => {
    stubFetch({
      status: 400,
      body: {
        error: {
          code: 'VALIDATION',
          message: 'Email is malformed.',
          details: { message_key: 'auth.error.emailMalformed' },
        },
      },
    });
    const error = await login('nope', 'x').catch((caught: unknown) => caught);
    expect(error).toBeInstanceOf(AuthError);
    expect((error as AuthError).messageKey).toBe('auth.error.emailMalformed');
  });

  it('reports a network failure as status 0, not as a server refusal', async () => {
    stubFetch({ networkError: true });
    const error = await login('a', 'b').catch((caught: unknown) => caught);
    expect(error).toMatchObject({ status: 0, code: 'NETWORK' });
  });
});

describe('loginOrChallenge', () => {
  it('turns the MFA_REQUIRED 401 into a challenge, not an exception', async () => {
    stubFetch({
      status: 401,
      body: {
        error: {
          code: 'MFA_REQUIRED',
          message: 'A second factor is required to complete sign-in',
          details: { mfa_token: 'mfa-1', mfa_method: 'TOTP', expires_in: 300 },
        },
      },
    });
    const outcome = await loginOrChallenge('asha@example.com', 'correct horse');
    expect(outcome.kind).toBe('mfa-required');
    if (outcome.kind === 'mfa-required') {
      expect(outcome.mfaToken).toBe('mfa-1');
      expect(outcome.method).toBe('TOTP');
      expect(outcome.expiresIn).toBe(300);
    }
  });

  it('still throws every other refusal', async () => {
    stubFetch({
      status: 401,
      body: { error: { code: 'INVALID_CREDENTIALS', message: 'no' } },
    });
    await expect(loginOrChallenge('a', 'b')).rejects.toMatchObject({
      code: 'INVALID_CREDENTIALS',
    });
  });
});

describe('register', () => {
  /** Runs register with fetch stubbed and returns the JSON body it sent. */
  async function captureRegisterBody(
    input: Parameters<typeof register>[0],
  ): Promise<Record<string, unknown>> {
    let captured: string | undefined;
    vi.stubGlobal(
      'fetch',
      vi.fn(async (_url: unknown, init?: { body?: string }) => {
        captured = init?.body;
        return { status: 201, json: async () => sessionPayload } as Response;
      }),
    );
    await register(input);
    return JSON.parse(captured ?? '{}');
  }

  it('accepts the 201 the backend answers a new account with', async () => {
    stubFetch({ status: 201, body: sessionPayload });
    const session = await register({ email: 'a@b.c', phone: '9000000000', password: 'long-pass' });
    expect(session.userId).toBe('11111111-1111-4111-8111-111111111111');
  });

  it('sends the optional profile fields when provided', async () => {
    const body = await captureRegisterBody({
      email: 'a@b.c',
      phone: '9000000000',
      password: 'long-pass',
      bio: 'Weekend cyclist.',
      interests: ['Cycling', 'DIY'],
    });
    expect(body.bio).toBe('Weekend cyclist.');
    expect(body.interests).toEqual(['Cycling', 'DIY']);
  });

  it('omits the optional profile fields when they are not provided', async () => {
    const body = await captureRegisterBody({
      email: 'a@b.c',
      phone: '9000000000',
      password: 'long-pass',
    });
    expect('bio' in body).toBe(false);
    expect('interests' in body).toBe(false);
  });

  it('surfaces a duplicate-account refusal as its code', async () => {
    stubFetch({
      status: 409,
      body: { error: { code: 'ACCOUNT_EXISTS', message: 'Already registered.' } },
    });
    await expect(
      register({ email: 'a@b.c', phone: '9000000000', password: 'long-pass' }),
    ).rejects.toMatchObject({ code: 'ACCOUNT_EXISTS' });
  });
});

describe('requestOtp / verifyOtp', () => {
  it('reads the resend cooldown the 202 carries', async () => {
    stubFetch({ status: 202, body: { success: true, data: { expires_in: 300, resend_after: 45 } } });
    await expect(requestOtp('9000000000')).resolves.toEqual({ resendAfter: 45, expiresIn: 300 });
  });

  it('verifies into a session', async () => {
    stubFetch({ status: 200, body: sessionPayload });
    const session = await verifyOtp('9000000000', '123456');
    expect(session.accessToken).toBe('at-1');
  });

  it('refuses a wrong code with the backend code', async () => {
    stubFetch({
      status: 401,
      body: { error: { code: 'OTP_INVALID', message: 'That code is not valid.' } },
    });
    await expect(verifyOtp('9000000000', '000000')).rejects.toMatchObject({ code: 'OTP_INVALID' });
  });
});

describe('fetchProfile', () => {
  it('returns the profile on 200', async () => {
    stubFetch({ status: 200, body: { success: true, data: { userId: 'u-1', email: 'a@b.c' } } });
    const profile = await fetchProfile('at-1');
    expect(profile?.userId).toBe('u-1');
  });

  it('throws rather than handing back a half-parsed identity', async () => {
    stubFetch({ status: 500, body: { error: { code: 'INTERNAL', message: 'boom' } } });
    await expect(fetchProfile('at-1')).rejects.toMatchObject({ code: 'INTERNAL', status: 500 });
  });
});
