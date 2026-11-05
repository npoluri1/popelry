/**
 * The browser's view of `/api/auth/*` — one module, one error type.
 *
 * The client only ever talks to this app's own route handlers: no token, no
 * backend URL, no cookie name appears here. Every call resolves to either a
 * parsed value or an `AuthError` carrying the backend's stable `code`, so the
 * UI can translate a failure (`message_key` first, prose as fallback) instead
 * of printing whatever English sentence a service happened to emit.
 *
 * Profile fields are read camelCase *or* snake_case: the backend's annotated
 * DTOs (session, wallet, business) emit snake_case, while legacy records such
 * as `ProfileView` serialize with their Java names. Accepting both here is
 * cheaper than a cross-cutting rename that would touch every client at once.
 */

export class AuthError extends Error {
  readonly status: number;
  readonly code: string;
  readonly details: Record<string, unknown>;

  constructor(status: number, code: string, message: string, details: Record<string, unknown> = {}) {
    super(message);
    this.name = 'AuthError';
    this.status = status;
    this.code = code;
    this.details = details;
  }
}

export interface AuthUser {
  id: string;
  email: string | null;
  phone: string | null;
  displayName: string | null;
  roles: string[];
  countryCode: string | null;
  preferredLanguage: string | null;
  mfaEnabled: boolean;
}

export type LoginOutcome =
  | { kind: 'signed-in'; user: AuthUser | null }
  | { kind: 'mfa-required'; mfaToken: string; method: string; expiresIn: number };

interface RawResponse {
  status: number;
  body: unknown;
}

const record = (value: unknown): Record<string, unknown> =>
  typeof value === 'object' && value !== null ? (value as Record<string, unknown>) : {};

const text = (value: unknown, fallback = ''): string => (typeof value === 'string' ? value : fallback);

const nullableText = (value: unknown): string | null => (typeof value === 'string' && value.length > 0 ? value : null);

async function call(path: string, body?: unknown): Promise<RawResponse> {
  let response: Response;
  try {
    response = await fetch(path, {
      method: body === undefined ? 'GET' : 'POST',
      headers:
        body === undefined ? { accept: 'application/json' } : { 'content-type': 'application/json' },
      body: body === undefined ? undefined : JSON.stringify(body),
      cache: 'no-store',
    });
  } catch {
    throw new AuthError(503, 'NETWORK', 'Could not reach the server.');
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
  const error = record(record(response.body)['error']);
  const details = record(error['details']);
  return new AuthError(
    response.status,
    text(error['code'], 'UNKNOWN'),
    text(error['message'], fallback),
    details,
  );
}

/** Parses a backend profile payload (either naming convention). */
export function parseUser(payload: unknown): AuthUser | null {
  const row = record(payload);
  const id = text(row['user_id']) || text(row['userId']) || text(row['id']);
  if (id.length === 0) return null;
  const roles = Array.isArray(row['roles'])
    ? (row['roles'] as unknown[]).filter((role): role is string => typeof role === 'string')
    : [];
  return {
    id,
    email: nullableText(row['email']),
    phone: nullableText(row['phone']),
    displayName: nullableText(row['display_name']) || nullableText(row['displayName']),
    roles,
    countryCode: nullableText(row['country_code']) || nullableText(row['countryCode']),
    preferredLanguage:
      nullableText(row['preferred_language']) || nullableText(row['preferredLanguage']),
    mfaEnabled: row['mfa_enabled'] === true || row['mfaEnabled'] === true,
  };
}

/** GET /api/auth/me — null when signed out (and after a failed rotation). */
export async function fetchMe(): Promise<AuthUser | null> {
  const response = await call('/api/auth/me');
  if (response.status !== 200) return null;
  return parseUser(record(response.body)['user']);
}

export async function login(
  identifier: string,
  password: string,
  countryCode: string,
): Promise<LoginOutcome> {
  const response = await call('/api/auth/login', {
    country_code: countryCode,
    identifier,
    password,
  });
  if (response.status !== 200) throw failureFrom(response, 'Sign-in failed.');
  const body = record(response.body);
  if (body['mfa_enrollment_required'] === true) {
    // Unreachable through this path (MFA refusal is a 401) but kept so a
    // future 200-with-challenge contract cannot silently sign nobody in.
    const details = record({});
    return {
      kind: 'mfa-required',
      mfaToken: text(details['mfa_token']),
      method: text(details['mfa_method'], 'TOTP'),
      expiresIn: 300,
    };
  }
  return { kind: 'signed-in', user: parseUser(body) };
}

/** Handles the MFA_REQUIRED refusal the backend answers a step-up login with. */
export async function loginOrChallenge(
  identifier: string,
  password: string,
  countryCode: string,
): Promise<LoginOutcome> {
  try {
    return await login(identifier, password, countryCode);
  } catch (error) {
    if (error instanceof AuthError && error.code === 'MFA_REQUIRED') {
      return {
        kind: 'mfa-required',
        mfaToken: text(error.details['mfa_token']),
        method: text(error.details['mfa_method'], 'TOTP'),
        expiresIn: typeof error.details['expires_in'] === 'number' ? (error.details['expires_in'] as number) : 300,
      };
    }
    throw error;
  }
}

export async function verifyMfa(mfaToken: string, code: string): Promise<AuthUser | null> {
  const response = await call('/api/auth/mfa', { mfa_token: mfaToken, code });
  if (response.status !== 200) throw failureFrom(response, 'Verification failed.');
  return parseUser(record(response.body));
}

export async function register(input: {
  countryCode: string;
  email: string;
  phone: string;
  password: string;
  preferredLanguage: string;
  bio?: string;
  interests?: string[];
}): Promise<AuthUser | null> {
  const response = await call('/api/auth/register', {
    country_code: input.countryCode,
    email: input.email,
    phone: input.phone,
    password: input.password,
    preferred_language: input.preferredLanguage,
    ...(input.bio ? { bio: input.bio } : {}),
    ...(input.interests && input.interests.length > 0 ? { interests: input.interests } : {}),
  });
  if (response.status !== 201 && response.status !== 200) {
    throw failureFrom(response, 'Sign-up failed.');
  }
  return parseUser(record(response.body));
}

export async function requestOtp(phone: string, countryCode: string): Promise<{ resendAfter: number }> {
  const response = await call('/api/auth/otp/request', {
    country_code: countryCode,
    phone,
  });
  if (response.status !== 202 && response.status !== 200) {
    throw failureFrom(response, 'The code could not be sent.');
  }
  const data = record(record(response.body)['data'] ?? response.body);
  return { resendAfter: typeof data['resend_after'] === 'number' ? (data['resend_after'] as number) : 60 };
}

export async function verifyOtp(phone: string, otp: string, countryCode: string): Promise<AuthUser | null> {
  const response = await call('/api/auth/otp/verify', {
    country_code: countryCode,
    phone,
    otp,
  });
  if (response.status !== 200) throw failureFrom(response, 'That code is not valid.');
  return parseUser(record(response.body));
}

export async function logout(): Promise<void> {
  await call('/api/auth/logout', {});
}

/** Maps any thrown auth failure to a translatable message key when the backend sent one. */
export function messageKeyOf(error: unknown): string | undefined {
  if (!(error instanceof AuthError)) return undefined;
  const key = error.details['message_key'];
  return typeof key === 'string' && key.length > 0 ? key : undefined;
}
