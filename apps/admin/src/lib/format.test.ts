import { describe, expect, it } from 'vitest';

import {
  formatCompact,
  formatCurrencyMinor,
  formatDateShort,
  formatLatency,
  formatMinorAmount,
  formatPercentage,
} from './format';

describe('formatMinorAmount', () => {
  it('divides minor units by one hundred without currency', () => {
    expect(formatMinorAmount(180)).toBe('1.8');
    expect(formatMinorAmount(3)).toBe('0.03');
    expect(formatMinorAmount(0)).toBe('0');
  });

  it('is safe against a missing value', () => {
    expect(formatMinorAmount(Number.NaN)).toBe('0');
  });
});

describe('formatCurrencyMinor', () => {
  it('renders minor units as a currency', () => {
    expect(formatCurrencyMinor(180, 'INR')).toBe('₹1.80');
  });

  it('falls back to a bare decimal when no currency is known', () => {
    expect(formatCurrencyMinor(180, '')).toBe('1.8');
  });
});

describe('formatLatency', () => {
  it('renders milliseconds in ms up to a second', () => {
    expect(formatLatency(240)).toBe('240 ms');
  });

  it('renders seconds past a second', () => {
    expect(formatLatency(1500)).toBe('1.5 s');
  });

  it('renders a blank when there is no measurement', () => {
    expect(formatLatency(null)).toBe('—');
    expect(formatLatency(undefined)).toBe('—');
  });
});

describe('formatCompact', () => {
  it('compacts large counts', () => {
    expect(formatCompact(1200)).toBe('1.2K');
    expect(formatCompact(0)).toBe('0');
  });
});

describe('formatPercentage', () => {
  it('renders a share of a whole', () => {
    expect(formatPercentage(1, 4)).toBe('25%');
  });

  it('is safe against a zero whole', () => {
    expect(formatPercentage(1, 0)).toBe('0%');
  });
});

describe('formatDateShort', () => {
  it('renders a backend date as a chart label', () => {
    expect(formatDateShort('2026-10-01')).toBe('1 Oct');
  });

  it('passes through a malformed date rather than inventing one', () => {
    expect(formatDateShort('not-a-date')).toBe('not-a-date');
  });
});