/**
 * Consultation client for React Native — `GET /v1/bookings` and the booking
 * messages behind the live conversation (items S10 / M6 parity).
 *
 * Read-only parsing is kept separate from fetching for the same reason as
 * `src/api.ts`: the contract is unit-tested on a machine with no backend, no
 * emulator and no Docker, which is the only way it stays verified.
 *
 * Every call is authenticated with the caller's own session token via
 * `authHeaders()` in `auth/session` — there is no user id parameter anywhere
 * here. The backend reads the subject from the verified JWT, so a client that
 * sent an identity would only be fooling itself.
 */

import type { ChatMessage } from './chat';
import { API_BASE_URL } from './config';

export type BookingSummary = {
  id: string;
  expertId: string;
  /** Verbatim from the server. Never a state the client inferred. */
  state: string;
  consultationType: string;
  createdAt: string | null;
  scheduledStart: string | null;
};

/** States a conversation is worth opening for. Everything else is history. */
const LIVE_STATES = new Set(['PAID', 'CONFIRMED', 'IN_PROGRESS']);

export class BookingError extends Error {
  readonly status: number;
  readonly code: string;

  constructor(status: number, code: string, message: string) {
    super(message);
    this.name = 'BookingError';
    this.status = status;
    this.code = code;
  }
}

const asRecord = (value: unknown): Record<string, unknown> =>
  typeof value === 'object' && value !== null ? (value as Record<string, unknown>) : {};

const asString = (value: unknown, fallback = ''): string =>
  typeof value === 'string' ? value : fallback;

const nullableString = (value: unknown): string | null =>
  typeof value === 'string' && value.length > 0 ? value : null;

function rowsOf(payload: unknown): unknown[] {
  const envelope = asRecord(payload);
  const data = envelope['data'];
  if (Array.isArray(data)) return data;
  if (Array.isArray(envelope['items'])) return envelope['items'];
  if (Array.isArray(envelope)) return envelope as unknown[];
  const inner = asRecord(data);
  if (Array.isArray(inner['items'])) return inner['items'];
  return [];
}

/** One booking, or null when there is no id to act on. */
export function parseBooking(payload: unknown): BookingSummary | null {
  const row = asRecord(payload);
  const id = asString(row['id']);
  if (id.length === 0) return null;
  return {
    id,
    expertId: asString(row['expert_id']),
    state: asString(row['state'], 'CREATED'),
    consultationType: asString(row['consultation_type']),
    createdAt: nullableString(row['created_at']),
    scheduledStart: nullableString(row['scheduled_start']),
  };
}

/** `GET /v1/bookings`, most recent first when the server ordered it that way. */
export function parseBookingList(payload: unknown): BookingSummary[] {
  return rowsOf(payload).flatMap((entry) => {
    const booking = parseBooking(entry);
    return booking === null ? [] : [booking];
  });
}

/**
 * Reads `GET /v1/bookings/{id}/messages` into the transport's `ChatMessage`.
 *
 * The mapping is deliberate: `sequence_no` is the server's ordering key and
 * `seq` is what `chat.ts` orders and de-duplicates by, and `sender_id` arrives
 * snake_case because `ChatMessageRow` annotates it that way.
 */
export function parseMessages(payload: unknown): ChatMessage[] {
  return rowsOf(payload).flatMap((entry) => {
    const row = asRecord(entry);
    const id = asString(row['id']);
    if (id.length === 0) return [];
    const seq = typeof row['sequence_no'] === 'number' ? (row['sequence_no'] as number) : 0;
    return [
      {
        id,
        clientId: id,
        senderId: asString(row['sender_id']),
        body: asString(row['body']),
        seq,
        createdAt: asString(row['created_at']),
      } satisfies ChatMessage,
    ];
  });
}

/** Picks the booking a conversation should open on: live first, then newest. */
export function pickLiveBooking(bookings: readonly BookingSummary[]): BookingSummary | null {
  const live = bookings.filter((booking) => LIVE_STATES.has(booking.state));
  const pool = live.length > 0 ? live : bookings;
  return pool.length === 0 ? null : pool[0];
}

async function request(
  path: string,
  headers: Record<string, string>,
  init: { method?: string; body?: unknown } = {},
): Promise<unknown> {
  const requestHeaders: Record<string, string> = { accept: 'application/json', ...headers };
  if (init.body !== undefined) requestHeaders['content-type'] = 'application/json';

  let response: Response;
  try {
    response = await fetch(`${API_BASE_URL}${path}`, {
      method: init.method ?? 'GET',
      headers: requestHeaders,
      body: init.body === undefined ? undefined : JSON.stringify(init.body),
    });
  } catch {
    throw new BookingError(0, 'NETWORK', 'Could not reach the server.');
  }

  let payload: unknown = null;
  try {
    payload = await response.json();
  } catch {
    payload = null;
  }

  if (!response.ok) {
    const error = asRecord(asRecord(payload)['error']);
    throw new BookingError(
      response.status,
      asString(error['code'], 'UNKNOWN'),
      asString(error['message'], `Request failed (${response.status}).`),
    );
  }
  return payload;
}

export async function fetchBookings(headers: Record<string, string>): Promise<BookingSummary[]> {
  return parseBookingList(await request('/v1/bookings', headers));
}

export async function fetchMessages(
  bookingId: string,
  headers: Record<string, string>,
): Promise<ChatMessage[]> {
  return parseMessages(
    await request(`/v1/bookings/${encodeURIComponent(bookingId)}/messages?limit=200`, headers),
  );
}

/**
 * Sends over REST. The socket is live delivery; this is the durable write, and
 * the panel calls it for every send so a message survives a dropped socket.
 */
export async function sendMessage(
  bookingId: string,
  body: string,
  headers: Record<string, string>,
): Promise<void> {
  await request(`/v1/bookings/${encodeURIComponent(bookingId)}/messages`, headers, {
    method: 'POST',
    body: { body },
  });
}
