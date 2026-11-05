/**
 * Admin sign-in, the pure half — item S11.
 *
 * Everything here is a function of its arguments so the rules that decide who
 * gets a session can be tested without a backend, a cookie jar or a running
 * server. The impure half (cookies, the calls to the Java backend) lives in
 * `admin-cookies.ts` and `admin-backend.ts`.
 *
 * The design note that matters: this console authenticates against the *same*
 * backend and the *same* `/v1/auth/*` endpoints as the public web app. There is
 * no second credential store for operations staff, so an operator is a normal
 * account that holds an operations role — and the only thing that makes this
 * portal internal is the role gate below. When a real OIDC provider arrives,
 * the cookie is set by its callback instead of by our route handler and none of
 * these rules change.
 */

/** Roles the operations console admits. Mirrors `V3__identity_auth.sql`. */
export const ADMIN_ROLES = ['ADMIN', 'SUPER_ADMIN', 'COMPLIANCE', 'COUNTRY_ADMIN'] as const;

/** Markets this deployment serves, for the country field on the sign-in form. */
export const COUNTRY_CODES = ['IN', 'SG'] as const;

/**
 * Cookie names, declared here rather than in `admin-cookies` so the middleware
 * can read them without importing `next/headers`, which only works inside a
 * request context and would put a module that cannot load into the edge path.
 */
export const SESSION_COOKIE = 'popelry_admin_session';
export const REFRESH_COOKIE = 'popelry_admin_refresh';
export const ROLES_COOKIE = 'popelry_admin_roles';
export const MFA_COOKIE = 'popelry_admin_mfa';

export type AdminSession = {
  userId: string;
  accessToken: string;
  refreshToken: string;
  /** Seconds the access token stays valid. */
  expiresIn: number;
  roles: string[];
  /** The backend wants an authenticator enrolled for this account. */
  mfaEnrollmentRequired: boolean;
};

export type MfaChallenge = {
  mfaToken: string;
  method: string;
  expiresInSeconds: number;
};

const asRecord = (value: unknown): Record<string, unknown> =>
  typeof value === 'object' && value !== null ? (value as Record<string, unknown>) : {};

const asString = (value: unknown, fallback = ''): string =>
  typeof value === 'string' ? value : fallback;

const asNumber = (value: unknown, fallback = 0): number =>
  typeof value === 'number' && Number.isFinite(value) ? value : fallback;

const asStringArray = (value: unknown): string[] =>
  Array.isArray(value) ? value.filter((entry): entry is string => typeof entry === 'string') : [];

/**
 * May this account enter the operations console?
 *
 * Deliberately an allow-list of role codes rather than a check for "any role":
 * a customer or an expert account has roles too, and the failure mode of a
 * "has at least one role" gate is an operations console open to every expert on
 * the platform.
 */
export function hasAdminRole(roles: readonly string[]): boolean {
  return roles.some((role) => (ADMIN_ROLES as readonly string[]).includes(role));
}

/**
 * Reads a session out of the backend's `{ success, data }` envelope.
 * `null` without an access token — a session the proxy cannot attach to a
 * request is not a partial success, it is a sign-in that did not happen.
 */
export function parseSession(payload: unknown): AdminSession | null {
  const root = asRecord(payload);
  const data = asRecord(root['data'] ?? root);
  const accessToken = asString(data['access_token']);
  if (accessToken.length === 0) return null;

  const userId = asString(data['user_id']);
  if (userId.length === 0) return null;

  return {
    userId,
    accessToken,
    refreshToken: asString(data['refresh_token']),
    expiresIn: asNumber(data['expires_in'], 900),
    roles: asStringArray(data['roles']),
    mfaEnrollmentRequired: data['mfa_enrollment_required'] === true,
  };
}

/**
 * Reads the `MFA_REQUIRED` challenge out of an error envelope.
 *
 * The backend answers a password that needs a second factor with a 401 and the
 * challenge in `error.details` — a 200 with a half-issued session would let a
 * client through a check that forgets to look, which is exactly the bug this
 * shape prevents.
 */
export function parseMfaChallenge(status: number, payload: unknown): MfaChallenge | null {
  if (status !== 401) return null;
  const error = asRecord(asRecord(payload)['error']);
  if (error['code'] !== 'MFA_REQUIRED') return null;
  const details = asRecord(error['details']);
  const mfaToken = asString(details['mfa_token']);
  if (mfaToken.length === 0) return null;
  return {
    mfaToken,
    method: asString(details['mfa_method'], 'TOTP'),
    expiresInSeconds: asNumber(details['expires_in'], 300),
  };
}

/** The backend's error message, or `null` when it sent none. */
export function errorMessage(payload: unknown): string | null {
  const message = asRecord(asRecord(payload)['error'])['message'];
  return typeof message === 'string' && message.length > 0 ? message : null;
}

/**
 * `exp` from a JWT, in seconds since the epoch, or `null` when the token is not
 * a readable JWT.
 *
 * Read for expiry only — never for identity. The backend is the authority on
 * what a token means; decoding it here exists purely so a proxy does not send a
 * token it can already see has expired, and no decision is taken from any claim
 * other than `exp`.
 */
export function tokenExpirySeconds(token: string): number | null {
  const parts = token.split('.');
  const payload = parts[1];
  if (parts.length < 2 || payload === undefined) return null;
  try {
    const padded = payload.replace(/-/g, '+').replace(/_/g, '/');
    const pad = padded.length % 4 === 0 ? '' : '='.repeat(4 - (padded.length % 4));
    const claims: unknown = JSON.parse(atob(padded + pad));
    const exp = asRecord(claims)['exp'];
    return typeof exp === 'number' && Number.isFinite(exp) ? exp : null;
  } catch {
    return null;
  }
}

/**
 * Whether an access token should be refreshed rather than sent.
 *
 * The skew matters: a token that expires in ten seconds would be accepted by
 * the upstream on the first request and refused on the second, so the proxy
 * rotates before there is a window for that split.
 */
export function isTokenExpired(token: string, nowSeconds: number, skewSeconds = 30): boolean {
  const exp = tokenExpirySeconds(token);
  if (exp === null) return true;
  return exp - skewSeconds <= nowSeconds;
}
