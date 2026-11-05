/**
 * Data-subject requests to the Java backend — server-side only.
 *
 * Export and erasure are the two most dangerous requests in the product. An export
 * hands over everything the platform holds about one person; an erasure destroys it.
 * Both take their subject from a verified token and nothing else, and the token is
 * attached server-side in `authedJson`.
 *
 * ## What this module deliberately cannot do
 *
 * There is no `exportFor(userId)` or `eraseFor(userId)`. Earlier versions of the
 * privacy routes took an `x-user-id` header from the browser and forwarded it, which
 * read as a supported capability and would have been a full data breach had the
 * backend honoured it. The backend ignores that header and reads the JWT subject, so
 * nothing was exploitable end to end — but the capability was one annotation away
 * from being real. Making it unrepresentable is the fix; a parameter would just be a
 * future mistake waiting to happen.
 *
 * ## The shape this mirrors
 *
 * `PrivacyController.ExportView` returns `{ request_id, user_id, data }`, where `data`
 * is the export as a **JSON string**, not a nested object — the backend serialises
 * the assembled dataset once and hands it over as text. That is parsed here so callers
 * get an object, and a malformed payload becomes an error rather than a page that
 * renders `[object Object]`.
 */

import { authedJson, BackendApiError } from './dev-session';

export { BackendApiError as PrivacyApiError };

const asRecord = (value: unknown): Record<string, unknown> =>
  typeof value === 'object' && value !== null ? (value as Record<string, unknown>) : {};

const asString = (value: unknown, fallback = ''): string =>
  typeof value === 'string' ? value : fallback;

/** The backend's `ApiResponse` envelope, narrowed. */
function envelopeData(payload: unknown): Record<string, unknown> {
  return asRecord(asRecord(payload)['data']);
}

export interface PrivacyExport {
  /** The `data_requests` row this export was served under, for the audit trail. */
  requestId: string;
  /** The subject the backend acted on. Echoed back so the UI can prove it was the caller. */
  userId: string;
  /** Account, profile, bookings, messages, AI records — everything held about the subject. */
  data: Record<string, unknown>;
}

/**
 * Requests a copy of the caller's data.
 *
 * The backend records the request in `data_requests` before assembling it and closes
 * it when the response is ready, so an access request shows up in a queue with a due
 * date rather than existing only as a log line.
 *
 * The body comes back inline. That is a deliberate limit of the MVP and the right one
 * here: the subject is the only party who reads it, so a copy in object storage behind
 * a presigned URL would be a second place the data lives and a second thing to leak.
 * A deployment that needs an artefact store writes the same JSON to a bucket and
 * returns a time-limited link; nothing above this line changes.
 */
export async function requestExport(): Promise<PrivacyExport> {
  const payload = await authedJson('/v1/privacy/export', { method: 'POST' });
  const data = envelopeData(payload);

  const requestId = asString(data['request_id']);
  if (requestId.length === 0) {
    throw new BackendApiError(502, 'UNPARSEABLE_EXPORT', 'The backend returned no request id.');
  }

  const raw = asString(data['data']);
  if (raw.length === 0) {
    throw new BackendApiError(502, 'EMPTY_EXPORT', 'The backend returned an empty export.');
  }

  let parsed: unknown;
  try {
    parsed = JSON.parse(raw);
  } catch {
    throw new BackendApiError(502, 'UNPARSEABLE_EXPORT', 'The export was not valid JSON.');
  }

  return {
    requestId,
    userId: asString(data['user_id']),
    data: asRecord(parsed),
  };
}

export interface PrivacyErasure {
  requestId: string;
  userId: string;
  /**
   * True when the account was already anonymised.
   *
   * Not an error. A user who presses the button twice must be told it worked, not that
   * it failed — so this is reported to the UI as a successful, already-done erasure.
   */
  alreadyErasured: boolean;
}

/** Anonymises the caller's own account. Repeat calls are a no-op, not a failure. */
export async function requestErasure(reason?: string): Promise<PrivacyErasure> {
  const payload = await authedJson('/v1/privacy/erase', {
    method: 'POST',
    body: { reason: reason ?? null },
  });
  const data = envelopeData(payload);

  const requestId = asString(data['request_id']);
  if (requestId.length === 0) {
    throw new BackendApiError(502, 'UNPARSEABLE_ERASURE', 'The backend returned no request id.');
  }

  return {
    requestId,
    userId: asString(data['user_id']),
    alreadyErasured: data['already_erased'] === true,
  };
}
