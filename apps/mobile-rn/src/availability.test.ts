import { describe, expect, it } from 'vitest';

import { nextAvailableSlots, parseAvailability } from './availability';

const envelope = (slots: unknown) => ({ success: true, data: { slots } });

describe('parseAvailability', () => {
  it('accepts the data.slots envelope', () => {
    const slots = parseAvailability(
      envelope([{ start: '2030-01-01T09:00:00Z', end: '2030-01-01T13:00:00Z', available: true }]),
    );
    expect(slots).toEqual([
      { start: '2030-01-01T09:00:00Z', end: '2030-01-01T13:00:00Z', available: true },
    ]);
  });

  it('accepts a bare data array', () => {
    const slots = parseAvailability({
      success: true,
      data: [{ start: '2030-01-01T09:00:00Z' }],
    });
    expect(slots).toHaveLength(1);
    // A missing end falls back to the start rather than to an empty string.
    expect(slots[0]!.end).toBe('2030-01-01T09:00:00Z');
  });

  it('drops a row with no parseable start', () => {
    const slots = parseAvailability(envelope([{ end: '2030-01-01T13:00:00Z' }, { start: '' }]));
    expect(slots).toEqual([]);
  });

  it('drops a window that has already closed', () => {
    const now = Date.parse('2030-01-01T12:00:00Z');
    const slots = parseAvailability(
      envelope([{ start: '2030-01-01T09:00:00Z', end: '2030-01-01T10:00:00Z' }]),
      now,
    );
    expect(slots).toEqual([]);
  });

  it('keeps a window that started less than a minute ago (clock-skew grace)', () => {
    const now = Date.parse('2030-01-01T09:00:30Z');
    const slots = parseAvailability(
      envelope([{ start: '2030-01-01T09:00:00Z', end: '2030-01-01T13:00:00Z' }]),
      now,
    );
    expect(slots).toHaveLength(1);
  });

  it('drops a window that started well in the past', () => {
    const now = Date.parse('2030-01-01T09:30:00Z');
    const slots = parseAvailability(
      envelope([{ start: '2030-01-01T09:00:00Z', end: '2030-01-01T13:00:00Z' }]),
      now,
    );
    expect(slots).toEqual([]);
  });

  it('treats an explicit available:false as unavailable without dropping it', () => {
    const slots = parseAvailability(envelope([{ start: '2030-01-01T09:00:00Z', available: false }]));
    expect(slots[0]!.available).toBe(false);
  });

  it('returns an empty list for a non-array payload', () => {
    expect(parseAvailability(null)).toEqual([]);
    expect(parseAvailability({ success: true, data: {} })).toEqual([]);
  });
});

describe('nextAvailableSlots', () => {
  const future = '2030-01-01T09:00:00Z';

  it('takes only available slots, in server order', () => {
    const slots = nextAvailableSlots(
      [
        { start: '2030-01-01T09:00:00Z', end: '', available: true },
        { start: '2030-01-01T10:00:00Z', end: '', available: false },
        { start: '2030-01-01T11:00:00Z', end: '', available: true },
      ],
      5,
    );
    expect(slots.map((slot) => slot.start)).toEqual([
      '2030-01-01T09:00:00Z',
      '2030-01-01T11:00:00Z',
    ]);
  });

  it('never invents a slot when the server sent none', () => {
    expect(nextAvailableSlots([], 5)).toEqual([]);
  });

  it('caps at the requested count', () => {
    const slots = Array.from({ length: 8 }, (_, index) => ({
      start: `2030-01-0${index + 1}T09:00:00Z`,
      end: '',
      available: true,
    }));
    expect(nextAvailableSlots(slots, 3)).toHaveLength(3);
  });

  it('filters past slots relative to the supplied clock', () => {
    const slots = [
      { start: '2029-01-01T09:00:00Z', end: '', available: true },
      { start: future, end: '', available: true },
    ];
    const result = nextAvailableSlots(slots, 5, Date.parse('2030-01-01T00:00:00Z'));
    expect(result.map((slot) => slot.start)).toEqual([future]);
  });
});
