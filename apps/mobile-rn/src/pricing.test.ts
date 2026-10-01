import { describe, expect, it } from 'vitest';

import { formatMinor, parseEstimate } from './pricing';

const envelope = (data: unknown) => ({ success: true, data });

describe('parseEstimate', () => {
  it('parses the estimate envelope', () => {
    const estimate = parseEstimate(
      envelope({
        expert_id: 'e1',
        pricing_model: 'PER_MINUTE',
        unit_price_minor: 2500,
        quantity: 30,
        gross_minor: 75000,
        tax_minor: 0,
        total_minor: 75000,
        currency: 'INR',
        source: 'expert_pricing',
        resolved_from: 'expert_default',
      }),
    );
    expect(estimate?.totalMinor).toBe(75000);
    expect(estimate?.currency).toBe('INR');
    expect(estimate?.pricingModel).toBe('PER_MINUTE');
  });

  it('returns null when the expert id is missing', () => {
    expect(parseEstimate(envelope({ total_minor: 100 }))).toBeNull();
  });

  it('returns null when the total is not a number, rather than showing free', () => {
    expect(parseEstimate(envelope({ expert_id: 'e1' }))).toBeNull();
    expect(parseEstimate(envelope({ expert_id: 'e1', total_minor: 'lots' }))).toBeNull();
  });
});

describe('formatMinor', () => {
  it('divides minor units by 100', () => {
    // 75000 minor is ₹750, not ₹75,000 — the bug this exists to prevent.
    expect(formatMinor(75000, 'INR')).toBe('₹750');
  });

  it('groups thousands', () => {
    // Latin grouping, not the Indian lakh/crore convention — a deliberate
    // simplification for the shared formatter; Intl covers it on the web client.
    expect(formatMinor(15000000, 'INR')).toBe('₹150,000');
  });

  it('keeps two decimals when the amount is fractional', () => {
    expect(formatMinor(50, 'SGD')).toBe('S$0.50');
  });

  it('falls back to the currency code when there is no symbol', () => {
    expect(formatMinor(1000, 'XYZ')).toBe('XYZ 10');
  });
});
