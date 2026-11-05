/**
 * Auth API client for React Native — the client half of Stage 1 (items S9/S10).
 *
 * A direct call to the Java backend, exactly like `src/api.ts`: there is no
 * Next.js route handler in front of this app, so the backend's own contract is
 * the contract. The shapes are `AuthController`'s DTOs, not an interpretation:
 *
 *   POST /v1/auth/register        {country_code,email,phone,password,preferred_language,
 *                                  bio?,interests?}                                     -> 201 SessionResponse
 *   POST /v1/auth/login           {country_code,identifier,password}                    -> 200 SessionResponse | 401 MFA_REQUIRED
 *   POST /v1/auth/otp/request     {country_code,phone,purpose}                          -> 202 {expires_in,resend_after}
 *   POST /v1/auth/otp/verify      {country_code,phone,otp,purpose}                      -> 200 SessionResponse
 *   POST /v1/auth/mfa/verify      {mfa_token,code}                                      -> 200 SessionResponse
 *   POST /v1/auth/refresh         {refresh_token}                                       -> 200 SessionResponse
 *   POST /v1/auth/logout          (Bearer)                                              -> 204
 *   GET  /v1/profile              (Bearer)                                              -> 200 ProfileView
 *
 * Two rules this file exists to keep:
 *
 * 1. **The error is a code, not a sentence.** Every refusal is an `AuthError`
 *    carrying the backend's stable `code` and its `message_key` when present,
 *    so the UI can translate instead of printing English prose a service
 *    happened to emit (`F1` — `message_key` in the error envelope).
 * 2. **MFA_REQUIRED is a 401 with a challenge in `details`,** which is what
 *    API_SPEC §2 defines it as. A 200 with a partial session is what lets a
 *    half-authenticated client through a check that forgets to look, so
 *    `loginOrChallenge` turns that refusal into a step rather than an error.
 */

import { API_BASE_URL, COUNTRY_CODE } from '../config';

export class AuthError extends Error {
  /** HTTP status, or 0 when the request never reached the server. */
  readonly status: number;
  /** The backend's stable error code (`INVALID_CREDENTIALS`, `MFA_REQUIRED`, …). */
  readonly code: string;
  /** The error envelope's `details`, where `message_key` and the MFA challenge live. */
  readonly details: Record<string, unknown>;

  constructor(status: number, code: string, message: string, details: Record<string, unknown> = {}) {
    super(message);
    this.name = 'AuthError';
    this.status = status;
    this.code = code;
    this.details = details;
  }

  /** The stable translation key, when the backend sent one. */
  get messageKey(): string | null {
    const key = this.details['message_key'];
    return typeof key === 'string' && key.length > 0 ? key : null;
  }
}

/** A backend session, as issued. Tokens are kept exactly as returned. */
export interface AuthSession {
  userId: string;
  accessToken: string;
  tokenType: string;
  /** Seconds the access token is valid for from issue — not a wall-clock expiry. */
  expiresIn: number;
  refreshToken: string | null;
  sessionId: string | null;
  roles: string[];
  mfaEnrollmentRequired: boolean;
}

/** `GET /v1/profile` — the signed-in identity, for the account surface. */
export interface AuthProfile {
  userId: string;
  email: string | null;
  phone: string | null;
  displayName: string | null;
  status: string | null;
  roles: string[];
  countryCode: string | null;
  preferredLanguage: string | null;
  mfaEnabled: boolean;
}

export type LoginOutcome =
  | { kind: 'signed-in'; session: AuthSession }
  | { kind: 'mfa-required'; mfaToken: string; method: string; expiresIn: number };

const asRecord = (value: unknown): Record<string, unknown> =>
  typeof value === 'object' && value !== null ? (value as Record<string, unknown>) : {};

const asString = (value: unknown, fallback = ''): string =>
  typeof value === 'string' ? value : fallback;

const nullableString = (value: unknown): string | null =>
  typeof value === 'string' && value.length > 0 ? value : null;

const asStringArray = (value: unknown): string[] =>
  Array.isArray(value) ? value.filter((entry): entry is string => typeof entry === 'string') : [];

type RawResponse = { status: number; body: unknown };

async function call(path: string, body?: unknown, token?: string | null): Promise<RawResponse> {
  const headers: Record<string, string> = { accept: 'application/json' };
  if (body !== undefined) headers['content-type'] = 'application/json';
  if (token != null && token.length > 0) headers['authorization'] = `Bearer ${token}`;

  let response: Response;
  try {
    response = await fetch(`${API_BASE_URL}${path}`, {
      method: body === undefined ? 'GET' : 'POST',
      headers,
      body: body === undefined ? undefined : JSON.stringify(body),
    });
  } catch {
    throw new AuthError(0, 'NETWORK', 'Could not reach the server.');
  }

  let parsed: unknown = null;
  try {
    parsed = await response.json();
  } catch {
    parsed = null;
  }
  return { status: response.status, body: parsed };
}

function failureFrom(response: RawResponse, fallback: string): AuthError {
  const envelope = asRecord(response.body);
  // The backend wraps both success and failure in ApiResponse; a failure may
  // also arrive as `{error: {...}}` from a proxy, so both are read.
  const error = asRecord(envelope['error'] ?? envelope);
  const details = asRecord(error['details']);
  return new AuthError(
    response.status,
    asString(error['code'], 'UNKNOWN'),
    asString(error['message'], fallback),
    details,
  );
}

/** Parses a `SessionResponse`. Null when the payload is not a session at all. */
export function parseSession(payload: unknown): AuthSession | null {
  const data = asRecord(asRecord(payload)['data'] ?? payload);
  const accessToken = asString(data['access_token']);
  if (accessToken.length === 0) return null;
  const refreshToken = asString(data['refresh_token']);
  const sessionId = asString(data['session_id']);
  const userId = asString(data['user_id']) || asString(data['userId']);
  const expiresIn =
    typeof data['expires_in'] === 'number' ? (data['expires_in'] as number) : 900;
  return {
    userId,
    accessToken,
    tokenType: asString(data['token_type'], 'Bearer'),
    expiresIn: Number.isFinite(expiresIn) && expiresIn > 0 ? expiresIn : 900,
    refreshToken: refreshToken.length > 0 ? refreshToken : null,
    sessionId: sessionId.length > 0 ? sessionId : null,
    roles: asStringArray(data['roles']),
    mfaEnrollmentRequired: data['mfa_enrollment_required'] === true,
  };
}

/** Parses `GET /v1/profile`. `ProfileView` serializes its Java names (camelCase). */
export function parseProfile(payload: unknown): AuthProfile | null {
  const data = asRecord(asRecord(payload)['data'] ?? payload);
  const userId =
    asString(data['userId']) || asString(data['user_id']) || asString(data['id']);
  if (userId.length === 0) return null;
  return {
    userId,
    email: nullableString(data['email']),
    phone: nullableString(data['phone']),
    displayName: nullableString(data['displayName']) ?? nullableString(data['display_name']),
    status: nullableString(data['status']),
    roles: asStringArray(data['roles']),
    countryCode: nullableString(data['countryCode']) ?? nullableString(data['country_code']),
    preferredLanguage:
      nullableString(data['preferredLanguage']) ??
      nullableString(data['preferred_language']),
    mfaEnabled: data['mfaEnabled'] === true || data['mfa_enabled'] === true,
  };
}

export interface RegisterInput {
  email: string;
  phone: string;
  password: string;
  preferredLanguage?: string;
  countryCode?: string;
  /** Optional profile text, stored permanently. The backend caps its length. */
  bio?: string;
  /** Optional interest tags. Trimming, de-duplication and the cap are the backend's. */
  interests?: string[];
}

/** Creates the account and returns the session it issues — no confirm-your-email limbo. */
export async function register(input: RegisterInput): Promise<AuthSession> {
  const response = await call('/v1/auth/register', {
    country_code: input.countryCode ?? COUNTRY_CODE,
    email: input.email,
    phone: input.phone,
    password: input.password,
    preferred_language: input.preferredLanguage ?? 'en',
    ...(input.bio ? { bio: input.bio } : {}),
    ...(input.interests && input.interests.length > 0 ? { interests: input.interests } : {}),
  });
  if (response.status !== 201 && response.status !== 200) {
    throw failureFrom(response, 'Sign-up failed.');
  }
  const session = parseSession(response.body);
  if (session === null) throw new AuthError(502, 'UNPARSEABLE_SESSION', 'The sign-up response was not a session.');
  return session;
}

/** Password sign-in. Throws `MFA_REQUIRED` rather than returning a partial session. */
export async function login(
  identifier: string,
  password: string,
  countryCode: string = COUNTRY_CODE,
): Promise<LoginOutcome> {
  const response = await call('/v1/auth/login', {
    country_code: countryCode,
    identifier,
    password,
  });
  if (response.status !== 200) throw failureFrom(response, 'Sign-in failed.');
  const session = parseSession(response.body);
  if (session === null) throw new AuthError(502, 'UNPARSEABLE_SESSION', 'The sign-in response was not a session.');
  return { kind: 'signed-in', session };
}

/**
 * Sign-in that answers a `MFA_REQUIRED` refusal with a challenge instead of
 * throwing it. The refusal is the contract (API_SPEC §2), so the second step is
 * built here rather than at every call site.
 */
export async function loginOrChallenge(
  identifier: string,
  password: string,
  countryCode: string = COUNTRY_CODE,
): Promise<LoginOutcome> {
  try {
    return await login(identifier, password, countryCode);
  } catch (error) {
    if (error instanceof AuthError && error.code === 'MFA_REQUIRED') {
      return {
        kind: 'mfa-required',
        mfaToken: asString(error.details['mfa_token']),
        method: asString(error.details['mfa_method'], 'TOTP'),
        expiresIn:
          typeof error.details['expires_in'] === 'number'
            ? (error.details['expires_in'] as number)
            : 300,
      };
    }
    throw error;
  }
}

/** Completes an MFA step-up and returns the session the challenge was holding. */
export async function verifyMfa(mfaToken: string, code: string): Promise<AuthSession> {
  const response = await call('/v1/auth/mfa/verify', { mfa_token: mfaToken, code });
  if (response.status !== 200) throw failureFrom(response, 'Verification failed.');
  const session = parseSession(response.body);
  if (session === null) throw new AuthError(502, 'UNPARSEABLE_SESSION', 'The verification response was not a session.');
  return session;
}

export async function requestOtp(
  phone: string,
  countryCode: string = COUNTRY_CODE,
): Promise<{ resendAfter: number; expiresIn: number }> {
  const response = await call('/v1/auth/otp/request', {
    country_code: countryCode,
    phone,
    purpose: 'LOGIN',
  });
  if (response.status !== 202 && response.status !== 200) {
    throw failureFrom(response, 'The code could not be sent.');
  }
  const data = asRecord(asRecord(response.body)['data'] ?? response.body);
  const resendAfter = typeof data['resend_after'] === 'number' ? (data['resend_after'] as number) : 60;
  const expiresIn = typeof data['expires_in'] === 'number' ? (data['expires_in'] as number) : 300;
  return { resendAfter, expiresIn };
}

export async function verifyOtp(
  phone: string,
  otp: string,
  countryCode: string = COUNTRY_CODE,
): Promise<AuthSession> {
  const response = await call('/v1/auth/otp/verify', {
    country_code: countryCode,
    phone,
    otp,
    purpose: 'LOGIN',
  });
  if (response.status !== 200) throw failureFrom(response, 'That code is not valid.');
  const session = parseSession(response.body);
  if (session === null) throw new AuthError(502, 'UNPARSEABLE_SESSION', 'The verification response was not a session.');
  return session;
}

/** Rotates the refresh token. A rotated token replaces the old one, always. */
export async function refreshSession(refreshToken: string): Promise<AuthSession> {
  const response = await call('/v1/auth/refresh', { refresh_token: refreshToken });
  if (response.status !== 200) throw failureFrom(response, 'The session could not be renewed.');
  const session = parseSession(response.body);
  if (session === null) throw new AuthError(502, 'UNPARSEABLE_SESSION', 'The refresh response was not a session.');
  return session;
}

/** Revokes the current session family. Best effort: the local session is cleared regardless. */
export async function logout(accessToken: string): Promise<void> {
  try {
    await call('/v1/auth/logout', {}, accessToken);
  } catch {
    // A failed revoke is not a reason to keep the user signed in on this device.
  }
}

export async function fetchProfile(accessToken: string): Promise<AuthProfile | null> {
  const response = await call('/v1/profile', undefined, accessToken);
  if (response.status !== 200) throw failureFrom(response, 'The profile could not be loaded.');
  return parseProfile(response.body);
}
