/**
 * The backend error envelope — client-safe.
 *
 * ## Why this is its own module
 *
 * `dev-session.ts` reads cookies and mints bearer tokens, so it imports `next/headers` and is a
 * server-only module. The error type, though, is needed on both sides: the server throws it from
 * `authedJson`, and client components inspect `details` to mark the offending form field. A
 * client component that imported it from `dev-session` would drag `next/headers` into the browser
 * bundle and the build would fail.
 *
 * Nothing here touches the network, the environment, or the request scope — it is a value type
 * and two pure readers — so it is safe to import from either side.
 */

/** Carries the backend's own error code, so the UI can say why rather than "failed". */
export class BackendApiError extends Error {
  readonly status: number;
  readonly code: string;
  /** The i18n key from the backend envelope, when it sent one. */
  readonly messageKey: string | undefined;
  /**
   * `error.details`, verbatim.
   *
   * Carried rather than flattened into the message because a validation failure puts
   * `{ step, field, reason }` here, and a form that cannot see which field failed can only
   * show one banner for the whole page. See `problemFrom` in `onboarding-api.ts`.
   */
  readonly details: Record<string, unknown>;

  constructor(
    status: number,
    code: string,
    message: string,
    messageKey?: string,
    details: Record<string, unknown> = {},
  ) {
    super(message);
    this.name = 'BackendApiError';
    this.status = status;
    this.code = code;
    this.messageKey = messageKey;
    this.details = details;
  }
}

export const asRecord = (value: unknown): Record<string, unknown> =>
  typeof value === 'object' && value !== null ? (value as Record<string, unknown>) : {};

export const asString = (value: unknown, fallback = ''): string =>
  typeof value === 'string' ? value : fallback;

/**
 * Pulls the backend's error code, message and translation key out of its envelope.
 *
 * `message_key` is read here so a caller can surface a localised string without
 * pattern-matching on English prose — the envelope carries both, and the prose is
 * for logs and for anyone reading a captured response.
 */
export function backendFailure(
  status: number,
  payload: unknown,
  fallbackMessage: string,
): BackendApiError {
  const error = asRecord(asRecord(payload)['error']);
  const key = asString(error['message_key']);
  return new BackendApiError(
    status,
    asString(error['code'], 'UPSTREAM_ERROR'),
    asString(error['message'], fallbackMessage),
    key.length > 0 ? key : undefined,
    asRecord(error['details']),
  );
}