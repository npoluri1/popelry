/**
 * Privacy API client for React Native — data-subject rights (Stage 9).
 *
 * Both endpoints act on the caller's identity, read from a verified bearer token.
 * There is no user id parameter, and there must not be one: the backend ignores any
 * client-supplied identity, so an earlier draft of this file that sent an `x-user-id`
 * header authenticated nothing and only made the call *look* like it could target
 * another person. See `PrivacyController` on the backend — it reads the subject from
 * the verified JWT and there is no code path that accepts a target id.
 *
 * This app signs in through the Account tab (item S9). The caller's own access
 * token is the credential; a local development token remains as the fallback so
 * the seam still works on a build with no account. When neither exists,
 * `privacyEnabled()` is false and the screen says so rather than firing a
 * request that can only 401.
 */

import { getAccessToken, getSnapshot } from './auth/session';
import { API_BASE_URL, DEV_TOKEN } from './config';

export interface PrivacyExport {
  /** The `data_requests` row this export was served under, for the audit trail. */
  requestId: string;
  /** The subject the backend acted on, echoed back so the UI can prove it was the caller. */
  userId: string;
  /** Account, profile, bookings, messages and AI records — everything held about the subject. */
  data: Record<string, unknown>;
}

export interface PrivacyErasure {
  requestId: string;
  userId: string;
  /**
   * True when the account was already anonymised. Not an error: a subject who presses
   * the button twice has succeeded twice, and telling them otherwise would be wrong.
   */
  alreadyErasured: boolean;
}

export class PrivacyError extends Error {
  /** HTTP status, or 0 when the request never reached the server. */
  readonly status: number;

  constructor(status: number, message: string) {
    super(message);
    this.name = 'PrivacyError';
    this.status = status;
  }
}

/**
 * True when the request can be authorised: a signed-in session, or a configured
 * development token. The session wins, because it is the caller's own identity.
 */
export function privacyEnabled(): boolean {
  return getSnapshot().status === 'signed-in' || DEV_TOKEN.trim().length > 0;
}

const asRecord = (value: unknown): Record<string, unknown> =>
  typeof value === 'object' && value !== null ? (value as Record<string, unknown>) : {};

const asString = (value: unknown, fallback = ''): string =>
  typeof value === 'string' ? value : fallback;

/** POST that attaches the bearer token and unwraps the backend's `ApiResponse` envelope. */
async function post(path: string, body: unknown): Promise<Record<string, unknown>> {
  // The session's token first: it is the verified identity. The dev token is
  // the fallback for a build running without an account.
  const token = (await getAccessToken()) ?? DEV_TOKEN;
  if (token.trim().length === 0) {
    throw new PrivacyError(401, 'Sign in to use these controls.');
  }

  let response: Response;
  try {
    response = await fetch(`${API_BASE_URL}${path}`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${token}`,
      },
      body: JSON.stringify(body ?? {}),
    });
  } catch {
    throw new PrivacyError(0, 'The backend is not reachable.');
  }

  let payload: unknown = null;
  try {
    payload = await response.json();
  } catch {
    payload = null;
  }

  if (!response.ok) {
    const error = asRecord(asRecord(payload)['error']);
    throw new PrivacyError(
      response.status,
      asString(error['message'], `Request failed (${response.status}).`),
    );
  }

  return asRecord(asRecord(payload)['data']);
}

/**
 * Requests a copy of the caller's data.
 *
 * `data` comes back as a JSON **string** — the backend serialises the assembled dataset
 * once and hands it over as text — so it is parsed here. A malformed payload becomes an
 * error rather than a screen that renders `[object Object]`.
 */
export async function requestDataExport(): Promise<PrivacyExport> {
  const data = await post('/v1/privacy/export', {});

  const requestId = asString(data['request_id']);
  if (requestId.length === 0) {
    throw new PrivacyError(502, 'The backend returned no request id.');
  }

  const raw = asString(data['data']);
  if (raw.length === 0) {
    throw new PrivacyError(502, 'The backend returned an empty export.');
  }

  let parsed: unknown;
  try {
    parsed = JSON.parse(raw);
  } catch {
    throw new PrivacyError(502, 'The export was not valid JSON.');
  }

  return {
    requestId,
    userId: asString(data['user_id']),
    data: asRecord(parsed),
  };
}

/** Anonymises the caller's own account. Repeat calls are a no-op, not a failure. */
export async function requestAccountErasure(reason: string): Promise<PrivacyErasure> {
  const data = await post('/v1/privacy/erase', { reason });

  const requestId = asString(data['request_id']);
  if (requestId.length === 0) {
    throw new PrivacyError(502, 'The backend returned no request id.');
  }

  return {
    requestId,
    userId: asString(data['user_id']),
    alreadyErasured: data['already_erased'] === true,
  };
}
