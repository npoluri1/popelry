import { describe, expect, it } from 'vitest';

import { parseBookingList, parseMessages, pickLiveBooking, type BookingSummary } from './bookings';

/**
 * Contract tests for the consultation client, written from the server's side —
 * `BookingView` and `ChatMessageRow` are the shapes, and they run with no
 * backend, no emulator and no Docker.
 */

describe('parseBookingList', () => {
  it('reads the ApiResponse envelope', () => {
    const bookings = parseBookingList({
      success: true,
      data: [
        {
          id: 'b-1',
          expert_id: 'e-1',
          state: 'CONFIRMED',
          consultation_type: 'CHAT',
          created_at: '2026-10-01T10:00:00Z',
          scheduled_start: null,
        },
      ],
    });

    expect(bookings).toEqual([
      {
        id: 'b-1',
        expertId: 'e-1',
        state: 'CONFIRMED',
        consultationType: 'CHAT',
        createdAt: '2026-10-01T10:00:00Z',
        scheduledStart: null,
      },
    ]);
  });

  it('drops rows with no id rather than rendering a card nothing can open', () => {
    expect(parseBookingList({ data: [{ state: 'PAID' }, { id: 'b-2' }] })).toHaveLength(1);
  });

  it('reads a bare array too, for endpoints that skip the envelope', () => {
    expect(parseBookingList([{ id: 'b-3' }])).toHaveLength(1);
  });

  it('is empty rather than null for an error payload', () => {
    expect(parseBookingList({ error: { code: 'FORBIDDEN' } })).toEqual([]);
  });
});

describe('parseMessages', () => {
  it('maps sequence_no to the transport ordering key', () => {
    const messages = parseMessages({
      success: true,
      data: [
        {
          id: 'm-1',
          sender_id: 'u-1',
          body: 'Hello',
          sequence_no: 7,
          created_at: '2026-10-01T10:00:00Z',
        },
      ],
    });

    expect(messages).toEqual([
      {
        id: 'm-1',
        clientId: 'm-1',
        senderId: 'u-1',
        body: 'Hello',
        seq: 7,
        createdAt: '2026-10-01T10:00:00Z',
      },
    ]);
  });
});

describe('pickLiveBooking', () => {
  // Built as the real type rather than a two-field stub: a helper that shape
  // mismatches the contract is a helper that stops catching contract changes.
  const booking = (id: string, state: string): BookingSummary => ({
    id,
    expertId: 'e-1',
    state,
    consultationType: 'CHAT',
    createdAt: '2026-10-01T10:00:00Z',
    scheduledStart: null,
  });

  it('prefers a booking whose conversation is worth opening', () => {
    const chosen = pickLiveBooking([
      booking('b-old', 'COMPLETED'),
      booking('b-live', 'IN_PROGRESS'),
      booking('b-cancelled', 'CANCELLED'),
    ]);
    expect(chosen?.id).toBe('b-live');
  });

  it('falls back to the newest booking when nothing is live', () => {
    const chosen = pickLiveBooking([booking('b-1', 'COMPLETED'), booking('b-2', 'REVIEWED')]);
    expect(chosen?.id).toBe('b-1');
  });

  it('is null when there is nothing at all', () => {
    expect(pickLiveBooking([])).toBeNull();
  });
});
