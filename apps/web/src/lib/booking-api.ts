/**
 * Booking and payment calls to the Java backend — server-side only.
 *
 * ## Why this is server-side, and why it mints a session
 *
 * The web app has no authentication yet (Stage 1 shipped the backend flows; the
 * browser was deliberately left without a sign-in control until there is a real
 * session to hold). Booking, however, is authenticated by definition — every
 * `/v1/bookings` and `/v1/payments` endpoint requires a verified token, because a
 * booking is a promise made by an identified customer.
 *
 * So this module mints a **local development session** by calling the backend's
 * config-gated `/internal/dev/token`, then makes the booking calls with it. Three
 * things keep that from being a back door:
 *
 * 1. It is off unless `POPELRY_DEV_AUTH=1` **and** `DEV_TOKEN_SECRET` is set.
 *    `devBookingsEnabled()` is false in every environment that has not opted in,
 *    and the routes below 404 rather than degrade.
 * 2. The token is minted on the server and never reaches the browser. The client
 *    calls our own route handlers; the bearer token stays in this process.
 * 3. It mints a token for one seeded fixture identity, so it cannot be used to act
 *    as an arbitrary user. The backend's dev endpoint is itself gated by a shared
 *    secret, exactly as `DevTokenController` documents.
 *
 * When real sign-in lands, the token comes from the session cookie and the only
 * thing that changes here is `mintDevToken`.
 */

import { parseBooking, parseBookingList, parsePayment, type Booking } from './booking';
import { parseChatMessages, type ChatMessage } from './chat';

const BACKEND_URL = process.env.BACKEND_URL ?? 'http://localhost:8080';
const BACKEND_TIMEOUT_MS = 30_000;

/**
 * The fixture customer seeded by `V8__stage4_booking_demo.sql`.
 *
 * Deliberately a fixed identity rather than a random one: the demo bookings and
 * the bookings the visitor creates have to belong to the same customer, or the
 * list they are testing renders empty and looks broken.
 */
export const DEV_CUSTOMER_ID = '11111111-1111-4111-8111-111111111111';
const DEV_CUSTOMER_COUNTRY = 'IN';

/** True only when local booking is explicitly switched on. */
export function devBookingsEnabled(): boolean {
  return process.env.POPELRY_DEV_AUTH === '1' && Boolean(process.env.DEV_TOKEN_SECRET);
}

/** Carries the backend's own error code, so the UI can say why rather than "failed". */
export class BookingApiError extends Error {
  readonly status: number;
  readonly code: string;

  constructor(status: number, code: string, message: string) {
    super(message);
    this.name = 'BookingApiError';
    this.status = status;
    this.code = code;
  }
}

const asRecord = (value: unknown): Record<string, unknown> =>
  typeof value === 'object' && value !== null ? (value as Record<string, unknown>) : {};

const asString = (value: unknown, fallback = ''): string =>
  typeof value === 'string' ? value : fallback;

/** Pulls the backend's error code/message out of its envelope, or a generic one. */
function failure(status: number, payload: unknown): BookingApiError {
  const error = asRecord(asRecord(payload)['error']);
  return new BookingApiError(
    status,
    asString(error['code'], 'UPSTREAM_ERROR'),
    asString(error['message'], 'The booking service refused the request.'),
  );
}

async function readJson(response: Response): Promise<unknown> {
  try {
    return await response.json();
  } catch {
    return null;
  }
}

/** Mints a local-only customer token. Throws when the seam is not configured. */
async function mintDevToken(): Promise<string> {
  const secret = process.env.DEV_TOKEN_SECRET;
  if (!secret) {
    throw new BookingApiError(500, 'DEV_AUTH_DISABLED', 'DEV_TOKEN_SECRET is not configured.');
  }

  let response: Response;
  try {
    response = await fetch(`${BACKEND_URL}/internal/dev/token`, {
      method: 'POST',
      headers: { 'content-type': 'application/json', 'X-Dev-Token-Secret': secret },
      body: JSON.stringify({
        subject: DEV_CUSTOMER_ID,
        roles: ['CUSTOMER'],
        country_code: DEV_CUSTOMER_COUNTRY,
      }),
      signal: AbortSignal.timeout(BACKEND_TIMEOUT_MS),
      // A token is short-lived and per-call. Caching one would be caching a credential.
      cache: 'no-store',
    });
  } catch {
    throw new BookingApiError(503, 'BACKEND_UNAVAILABLE', 'The backend is not reachable.');
  }

  const payload = await readJson(response);
  if (!response.ok) throw failure(response.status, payload);

  const token = asString(asRecord(asRecord(payload)['data'])['access_token']);
  if (token.length === 0) {
    throw new BookingApiError(502, 'NO_TOKEN', 'The backend returned no access token.');
  }
  return token;
}

/** An authenticated backend call. Returns the parsed JSON envelope. */
async function authedJson(
  path: string,
  init: { method?: string; body?: unknown; idempotencyKey?: string } = {},
): Promise<unknown> {
  const token = await mintDevToken();
  const headers: Record<string, string> = {
    accept: 'application/json',
    authorization: `Bearer ${token}`,
  };
  if (init.body !== undefined) headers['content-type'] = 'application/json';
  if (init.idempotencyKey !== undefined) headers['Idempotency-Key'] = init.idempotencyKey;

  let response: Response;
  try {
    response = await fetch(`${BACKEND_URL}${path}`, {
      method: init.method ?? 'GET',
      headers,
      body: init.body === undefined ? undefined : JSON.stringify(init.body),
      signal: AbortSignal.timeout(BACKEND_TIMEOUT_MS),
      // A booking list is per-customer and changes on every payment. Caching it
      // would show one visitor another's bookings and a stale state after a payment.
      cache: 'no-store',
    });
  } catch {
    throw new BookingApiError(503, 'BACKEND_UNAVAILABLE', 'The backend is not reachable.');
  }

  const payload = await readJson(response);
  if (!response.ok) throw failure(response.status, payload);
  return payload;
}

/**
 * An anonymous read of public configuration.
 *
 * Only the catalogue and the expert profile — both already public, and both
 * needed to work out which category a booking belongs to. This deliberately does
 * not carry the dev token: a public read must not depend on the dev seam, so that
 * turning the seam off leaves these pages working.
 */
async function publicJson(path: string): Promise<unknown> {
  try {
    const response = await fetch(`${BACKEND_URL}${path}`, {
      headers: { accept: 'application/json' },
      signal: AbortSignal.timeout(BACKEND_TIMEOUT_MS),
      cache: 'no-store',
    });
    if (!response.ok) return null;
    return await readJson(response);
  } catch {
    return null;
  }
}

/**
 * The category a booking against this expert belongs to.
 *
 * `POST /v1/bookings` requires `category_id`, and the public expert view does not
 * carry one — an expert is described by skills, and a skill is what links to a
 * category. The server has that mapping at `GET /v1/catalog/skills` (each skill
 * carries its `category_id`), so the category is resolved from the expert's own
 * skills rather than picked by the client.
 *
 * The first skill that maps wins. An expert whose skills span two categories is
 * booked under the first, which is a real limitation of booking straight from a
 * profile without a stated problem; the AI intake path has the customer's own
 * words to pick with, and it is the flow that will carry a category in practice.
 */
async function resolveCategoryId(expertId: string): Promise<string> {
  const profile = await publicJson(`/v1/experts/${encodeURIComponent(expertId)}`);
  const skills = asRecord(asRecord(profile)['data'])['skills'];
  const skillKeys = Array.isArray(skills)
    ? skills.flatMap((entry) => {
        const key = asString(asRecord(entry)['key']);
        return key.length > 0 ? [key] : [];
      })
    : [];

  const catalogue = await publicJson('/v1/catalog/skills');
  const data = asRecord(catalogue)['data'];
  const categoryBySkill = new Map<string, string>();
  if (Array.isArray(data)) {
    for (const entry of data) {
      const row = asRecord(entry);
      const key = asString(row['key']);
      const categoryId = asString(row['category_id']);
      if (key.length > 0 && categoryId.length > 0) categoryBySkill.set(key, categoryId);
    }
  }

  for (const skill of skillKeys) {
    const categoryId = categoryBySkill.get(skill);
    if (categoryId !== undefined) return categoryId;
  }

  throw new BookingApiError(
    422,
    'CATEGORY_UNRESOLVED',
    'This expert has no published skill that maps to a bookable category.',
  );
}

/** The caller's own bookings. */
export async function listMyBookings(): Promise<Booking[]> {
  return parseBookingList(await authedJson('/v1/bookings?role=customer&limit=50'));
}

/**
 * The message history for a booking — Stage 6, item B4.
 *
 * Read through the same authenticated seam as booking, and ordered by
 * `sequence_no` by the parser. This is what the socket replay must agree with: a
 * reconnect and a page load return the same rows in the same order.
 */
export async function listMessages(bookingId: string): Promise<ChatMessage[]> {
  const payload = await authedJson(
    `/v1/bookings/${encodeURIComponent(bookingId)}/messages?limit=200`,
  );
  return parseChatMessages(payload);
}

/** Sends a message over REST. The socket is live delivery; this is the durable fallback. */
export async function sendChatMessage(
  bookingId: string,
  body: string,
): Promise<{ messageId: string; warnings: string[] }> {
  const payload = await authedJson(`/v1/bookings/${encodeURIComponent(bookingId)}/messages`, {
    method: 'POST',
    body: { body },
  });
  const data = asRecord(asRecord(payload)['data']);
  const warnings = Array.isArray(data['warnings'])
    ? data['warnings'].filter((entry): entry is string => typeof entry === 'string')
    : [];
  return { messageId: asString(data['message_id']), warnings };
}

/**
 * The realtime gateway URL, or null when it is not configured.
 *
 * The browser cannot mint its own socket token — the session is server-side on
 * purpose — so `/api/chat/{id}/token` hands it a short-lived one. Null here means
 * live delivery is off and the page falls back to REST polling, which is a
 * degradation rather than a failure.
 */
export function realtimeSocketUrl(): string | null {
  const url = process.env.REALTIME_WS_URL;
  return url && url.trim().length > 0 ? url.trim() : null;
}

/** Mints the short-lived access token the browser uses for the socket handshake. */
export async function mintSocketToken(): Promise<string> {
  return mintDevToken();
}

/**
 * Creates a booking. The `Idempotency-Key` is generated here, once per request, so
 * a double-submit from the browser is two requests with two keys — an honest two
 * attempts — while a retried request that reuses a key is one booking.
 */
export async function createBooking(input: {
  expertId: string;
  consultationType: string;
  problemDescription?: string;
}): Promise<Booking> {
  const categoryId = await resolveCategoryId(input.expertId);

  const payload = await authedJson('/v1/bookings', {
    method: 'POST',
    idempotencyKey: crypto.randomUUID(),
    body: {
      expert_id: input.expertId,
      consultation_type: input.consultationType,
      category_id: categoryId,
      problem_description: input.problemDescription ?? null,
    },
  });

  const booking = parseBooking(payload);
  if (booking === null) {
    throw new BookingApiError(502, 'UNPARSEABLE_BOOKING', 'The backend returned no booking.');
  }
  return booking;
}

/**
 * Pays for a booking: create the payment, then capture it.
 *
 * The capture is the authenticated endpoint, not the provider webhook — the webhook
 * exists and is signature-verified, and a browser cannot produce a valid provider
 * signature. `STAGE_5_STATUS.md` records the authenticated capture as the
 * exercisable, auditable path while the provider SDK adapters are pending, and
 * that is exactly what this uses.
 *
 * The key is derived from the booking id so a retry replays the original payment
 * instead of creating a second one. That is the double-charge guard, and it is why
 * the key is not `crypto.randomUUID()`.
 */
export async function payBooking(bookingId: string): Promise<Booking> {
  const created = await authedJson('/v1/payments', {
    method: 'POST',
    idempotencyKey: `web-booking-payment-${bookingId}`,
    body: { booking_id: bookingId },
  });

  const payment = parsePayment(asRecord(created)['data']);
  if (payment === null) {
    throw new BookingApiError(502, 'UNPARSEABLE_PAYMENT', 'The backend returned no payment.');
  }

  await authedJson(`/v1/payments/${encodeURIComponent(payment.id)}/capture`, {
    method: 'POST',
    body: { provider_payment_id: `local-${payment.id}` },
  });

  const booking = parseBooking(await authedJson(`/v1/bookings/${encodeURIComponent(bookingId)}`));
  if (booking === null) {
    throw new BookingApiError(502, 'UNPARSEABLE_BOOKING', 'The backend returned no booking.');
  }
  return booking;
}

/** Drives one customer-reachable transition. The server decides whether it is legal. */
export async function applyBookingAction(
  bookingId: string,
  action: 'start' | 'complete' | 'cancel',
): Promise<Booking> {
  const path = `/v1/bookings/${encodeURIComponent(bookingId)}/${action}`;
  const payload = await authedJson(path, {
    method: 'POST',
    body: action === 'cancel' ? { reason: 'Cancelled from the web app' } : undefined,
  });

  const booking = parseBooking(payload);
  if (booking === null) {
    throw new BookingApiError(502, 'UNPARSEABLE_BOOKING', 'The backend returned no booking.');
  }
  return booking;
}
