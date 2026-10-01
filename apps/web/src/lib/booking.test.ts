import { describe, expect, it } from 'vitest';

import {
  formatInstant,
  isActive,
  nextActions,
  parseBooking,
  parseBookingList,
  parsePayment,
} from './booking';

const envelope = (data: unknown) => ({ success: true, data });

const bookingRow = (overrides: Record<string, unknown> = {}) => ({
  id: 'b1',
  customer_id: 'c1',
  expert_id: 'e1',
  state: 'CREATED',
  consultation_type: 'CHAT',
  pricing_model_applied: 'PER_MINUTE',
  currency: 'INR',
  price_snapshot: { unit_price_minor: 2000, currency: 'INR' },
  allowed_next_states: ['PENDING_PAYMENT', 'CANCELLED'],
  created_at: '2026-09-30T10:00:00Z',
  ...overrides,
});

describe('parseBooking', () => {
  it('parses a booking out of the response envelope', () => {
    const booking = parseBooking(envelope(bookingRow()));
    expect(booking).toMatchObject({
      id: 'b1',
      customerId: 'c1',
      expertId: 'e1',
      state: 'CREATED',
      consultationType: 'CHAT',
      pricingModel: 'PER_MINUTE',
      currency: 'INR',
      unitPriceMinor: 2000,
      allowedNextStates: ['PENDING_PAYMENT', 'CANCELLED'],
      payment: null,
    });
  });

  it('reads the snapshot rate from whichever key the snapshot uses', () => {
    for (const snapshot of [
      { unit_price_minor: 2000 },
      { price_per_minute_minor: 2000 },
      { fixed_price_minor: 2000 },
    ]) {
      expect(parseBooking(envelope(bookingRow({ price_snapshot: snapshot })))?.unitPriceMinor).toBe(
        2000,
      );
    }
  });

  it('returns null when the booking has no id', () => {
    expect(parseBooking(envelope({ state: 'CREATED' }))).toBeNull();
  });

  it('defaults the state and currency rather than the rate', () => {
    const booking = parseBooking(envelope({ id: 'b1' }));
    expect(booking?.state).toBe('CREATED');
    expect(booking?.currency).toBe('INR');
    // No snapshot means no rate. Zero is shown as "no amount", never as free.
    expect(booking?.unitPriceMinor).toBe(0);
  });

  it('accepts a bare booking object as well as the envelope', () => {
    expect(parseBooking(bookingRow())?.id).toBe('b1');
  });
});

describe('parseBookingList', () => {
  it('parses the array and drops rows with no id', () => {
    const list = parseBookingList(envelope([bookingRow(), { state: 'CREATED' }]));
    expect(list).toHaveLength(1);
    expect(list[0]?.id).toBe('b1');
  });

  it('returns an empty list for a non-array payload', () => {
    expect(parseBookingList(envelope({ bookings: [] }))).toEqual([]);
    expect(parseBookingList(null)).toEqual([]);
  });
});

describe('nextActions', () => {
  const withState = (state: string, allowed: string[]) =>
    parseBooking(envelope(bookingRow({ state, allowed_next_states: allowed })))!;

  it('offers pay from CREATED when the server allows it', () => {
    expect(nextActions(withState('CREATED', ['PENDING_PAYMENT', 'CANCELLED']))).toEqual([
      'pay',
      'cancel',
    ]);
  });

  it('offers start from CONFIRMED', () => {
    expect(nextActions(withState('CONFIRMED', ['IN_PROGRESS', 'CANCELLED']))).toEqual([
      'start',
      'cancel',
    ]);
  });

  it('offers complete from IN_PROGRESS', () => {
    expect(nextActions(withState('IN_PROGRESS', ['COMPLETED']))).toEqual(['complete']);
  });

  it('offers nothing for a terminal booking', () => {
    expect(nextActions(withState('COMPLETED', []))).toEqual([]);
  });

  it('does not offer an action the server did not list, even in a state that allows it', () => {
    // The server is the authority. A missing target means no button.
    expect(nextActions(withState('CONFIRMED', []))).toEqual([]);
  });
});

describe('isActive', () => {
  it('treats terminal states as inactive and everything else as active', () => {
    expect(isActive(parseBooking(envelope(bookingRow({ state: 'PAID' })))!)).toBe(true);
    expect(isActive(parseBooking(envelope(bookingRow({ state: 'COMPLETED' })))!)).toBe(false);
    expect(isActive(parseBooking(envelope(bookingRow({ state: 'CANCELLED' })))!)).toBe(false);
    expect(isActive(parseBooking(envelope(bookingRow({ state: 'EXPIRED' })))!)).toBe(false);
  });
});

describe('parsePayment', () => {
  it('reads the captured amount and split', () => {
    expect(
      parsePayment({
        id: 'p1',
        amount_minor: 2000,
        currency: 'INR',
        status: 'CAPTURED',
        provider: 'razorpay',
        platform_fee_minor: 400,
        expert_earning_minor: 1600,
        captured_at: '2026-09-30T10:01:00Z',
      }),
    ).toEqual({
      id: 'p1',
      amountMinor: 2000,
      currency: 'INR',
      status: 'CAPTURED',
      provider: 'razorpay',
      platformFeeMinor: 400,
      expertEarningMinor: 1600,
      capturedAt: '2026-09-30T10:01:00Z',
    });
  });

  it('returns null when there is no payment id', () => {
    expect(parsePayment({ amount_minor: 100 })).toBeNull();
  });
});

describe('formatInstant', () => {
  it('returns an empty string for a missing or unparseable timestamp', () => {
    expect(formatInstant(null)).toBe('');
    expect(formatInstant('not-a-date')).toBe('');
  });

  it('formats a real instant without throwing', () => {
    expect(formatInstant('2026-09-30T10:00:00Z', 'en').length).toBeGreaterThan(0);
  });
});
