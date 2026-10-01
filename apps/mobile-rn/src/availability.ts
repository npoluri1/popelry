import { API_BASE_URL } from './config';

/**
 * Expert availability — the mobile counterpart of `apps/web/src/lib/expert-profile.ts`.
 *
 * `GET /v1/experts/{id}/availability` is the endpoint Stage 5's slot enforcement
 * reads from the other side: the server refuses a `SCHEDULED` booking outside the
 * expert's windows, and this is how a customer sees those windows before they
 * choose. The parser and the ordering are pure and exported, so the contract is
 * tested with no service and no emulator — the same reason `api.ts` splits fetch
 * from parse.
 *
 * ## What this module may do
 *
 * Non-negotiable rule 1 is *server decides, client requests*. So nothing here
 * computes a price, a duration or a booking state. `nextAvailableSlots` filters
 * what the server sent and takes the first N; it never creates, merges or shifts
 * a window, and it never decides a slot is bookable — the booking endpoint still
 * does, and still refuses a taken one.
 */

export type AvailabilitySlot = {
  /** ISO 8601, exactly as the server sent it. Never reformatted into a claim. */
  start: string;
  end: string;
  available: boolean;
};

const asRecord = (value: unknown): Record<string, unknown> =>
  typeof value === 'object' && value !== null ? (value as Record<string, unknown>) : {};

const asString = (value: unknown): string => (typeof value === 'string' ? value : '');

/**
 * Parses the availability envelope.
 *
 * The exact envelope is not pinned in the contract — "recurring weekly slots plus
 * the self-expiring presence window" — so both `data.slots` and a bare `data`
 * array are accepted. A row with no parseable `start` is dropped: offering a slot
 * the customer then cannot book is worse than showing fewer.
 */
export function parseAvailability(payload: unknown, now: number = Date.now()): AvailabilitySlot[] {
  const data = asRecord(asRecord(payload)['data']);
  const rows: unknown[] = Array.isArray(data['slots'])
    ? (data['slots'] as unknown[])
    : Array.isArray(data)
      ? (data as unknown[])
      : [];

  return rows.flatMap((entry) => {
    const row = asRecord(entry);
    const start = asString(row['start']) || asString(row['starts_at']) || asString(row['slot_start']);
    if (start.length === 0) return [];

    const startMs = Date.parse(start);
    // A window that has already closed is not shown. Filtering it here is
    // presentation, and it never invents a replacement.
    if (Number.isFinite(startMs) && startMs + 60_000 < now) return [];

    return [
      {
        start,
        end: asString(row['end']) || asString(row['ends_at']) || start,
        available: row['available'] !== false,
      },
    ];
  });
}

/**
 * The next few bookable windows.
 *
 * Presentation only: it filters what the server returned and takes the first N in
 * the order the server sent. It does not create, merge or shift a slot, and it
 * does not decide that a slot is bookable.
 */
export function nextAvailableSlots(
  slots: readonly AvailabilitySlot[],
  count = 5,
  from: number = Date.now(),
): AvailabilitySlot[] {
  return slots
    .filter((slot) => slot.available)
    .filter((slot) => {
      const startMs = Date.parse(slot.start);
      return !Number.isFinite(startMs) || startMs >= from - 60_000;
    })
    .slice(0, count);
}

/**
 * Reads an expert's availability. Never throws: availability is an optional
 * section, and a profile with no slots is a real state (the expert may be fully
 * booked), not a failure.
 */
export async function fetchExpertAvailability(expertId: string): Promise<AvailabilitySlot[]> {
  try {
    const response = await fetch(
      `${API_BASE_URL}/v1/experts/${encodeURIComponent(expertId)}/availability`,
      { headers: { accept: 'application/json' } },
    );
    if (!response.ok) return [];
    return parseAvailability(await response.json());
  } catch {
    return [];
  }
}
