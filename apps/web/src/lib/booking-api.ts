/**
 * Booking and payment calls to the Java backend — server-side only.
 *
 * ## Why this is server-side, and why it mints a session
 *
 * Booking is authenticated by definition — every `/v1/bookings` and `/v1/payments`
 * endpoint requires a verified token, because a booking is a promise made by an
 * identified customer — and the browser has no session yet.
 *
 * That reasoning, and the three safeguards that make the development session safe,
 * now live in `./dev-session`, shared with the privacy seam. This module is the
 * booking-specific half: it knows what a booking and a payment look like.
 */

import { parseBooking, parseBookingList, parsePayment, type Booking } from './booking';
import { parseChatMessages, type ChatMessage } from './chat';
import {
  authedJson,
  hasWebSession,
  mintDevToken,
  readJson,
  BackendApiError,
  BACKEND_URL,
  BACKEND_TIMEOUT_MS,
} from './dev-session';

/**
 * Re-exported rather than redeclared, so the eight existing importers of these three
 * names keep working and there is still one definition of each.
 *
 * `BookingApiError` is re-exported as a value, not a type: three route handlers use it
 * with `instanceof`, and an `export type` of a class is erased at compile time, so that
 * would have failed at runtime rather than at build time. Keeping the local name as
 * `BackendApiError` and aliasing only at the export is what makes the `instanceof`
 * narrowing work in those handlers.
 */
export { mintDevToken as mintSocketToken };
export { BackendApiError as BookingApiError };
export { hasWebSession as bookingSessionEnabled };

const asRecord = (value: unknown): Record<string, unknown> =>
  typeof value === 'object' && value !== null ? (value as Record<string, unknown>) : {};

const asString = (value: unknown, fallback = ''): string =>
  typeof value === 'string' ? value : fallback;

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

  throw new BackendApiError(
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
    throw new BackendApiError(502, 'UNPARSEABLE_BOOKING', 'The backend returned no booking.');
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
    throw new BackendApiError(502, 'UNPARSEABLE_PAYMENT', 'The backend returned no payment.');
  }

  await authedJson(`/v1/payments/${encodeURIComponent(payment.id)}/capture`, {
    method: 'POST',
    body: { provider_payment_id: `local-${payment.id}` },
  });

  const booking = parseBooking(await authedJson(`/v1/bookings/${encodeURIComponent(bookingId)}`));
  if (booking === null) {
    throw new BackendApiError(502, 'UNPARSEABLE_BOOKING', 'The backend returned no booking.');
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
    throw new BackendApiError(502, 'UNPARSEABLE_BOOKING', 'The backend returned no booking.');
  }
  return booking;
}
