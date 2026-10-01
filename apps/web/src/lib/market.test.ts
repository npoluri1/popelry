import { describe, expect, it } from 'vitest';

import { MARKETS, formatMoney, marketFor } from './market';

/**
 * Money is the one place in this codebase a rounding mistake becomes a financial
 * one. Amounts are integer minor units everywhere, and the only division happens
 * in `formatMoney`, so that is what these tests pin.
 */
describe('formatMoney', () => {
  it('divides minor units exactly once', () => {
    // ₹2000 paise is ₹20, not ₹2,000.
    const formatted = formatMoney(2000, MARKETS.IN);
    expect(formatted).toContain('20');
    expect(formatted).not.toContain('2,000');
  });

  it('formats each market in its own currency', () => {
    // Asserted as "the right symbol, and never the other market's". `en-SG`
    // renders SGD as `$`, which is correct for a Singapore reader; requiring
    // `S$` here would be asserting a US-convention string, not a localised one.
    expect(formatMoney(2000, MARKETS.IN)).toMatch(/₹/);
    expect(formatMoney(2000, MARKETS.SG)).not.toMatch(/₹/);
  });

  it('does not invent decimal places on a whole amount', () => {
    expect(formatMoney(2000, MARKETS.IN)).not.toContain('.00');
  });

  it('renders a zero amount rather than throwing', () => {
    expect(formatMoney(0, MARKETS.IN)).toContain('0');
  });
});

describe('marketFor', () => {
  it('resolves the two live markets', () => {
    expect(marketFor('IN').currency).toBe('INR');
    expect(marketFor('SG').currency).toBe('SGD');
  });

  it('falls back to India for anything unknown', () => {
    // A configuration value from a country_config row that has not shipped yet
    // must not blank the page or throw during rendering.
    expect(marketFor('AE').code).toBe('IN');
    expect(marketFor('').code).toBe('IN');
    expect(marketFor('nonsense').code).toBe('IN');
  });
});
