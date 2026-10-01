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
    expect(estimate).toEqual({
      expertId: 'e1',
      pricingModel: 'PER_MINUTE',
      unitPriceMinor: 2500,
      quantity: 30,
      grossMinor: 75000,
      taxMinor: 0,
      totalMinor: 75000,
      currency: 'INR',
      source: 'expert_pricing',
      resolvedFrom: 'expert_default',
    });
  });

  it('returns null when the expert id is missing', () => {
    expect(parseEstimate(envelope({ total_minor: 100 }))).toBeNull();
  });

  it('returns null when the total is not a number, rather than defaulting to zero', () => {
    // A missing total rendered as 0 would look like a free consultation.
    expect(parseEstimate(envelope({ expert_id: 'e1' }))).toBeNull();
    expect(parseEstimate(envelope({ expert_id: 'e1', total_minor: 'lots' }))).toBeNull();
  });

  it('defaults the model, currency and source when the server omits them', () => {
    const estimate = parseEstimate(
      envelope({ expert_id: 'e1', unit_price_minor: 1000, total_minor: 1000 }),
    );
    expect(estimate?.pricingModel).toBe('PER_MINUTE');
    expect(estimate?.currency).toBe('INR');
    expect(estimate?.source).toBe('expert_pricing');
  });
});

describe('formatMinor', () => {
  it('treats the amount as minor units (75000 minor is 750 major)', () => {
    // The whole point of dividing by 100: a minor-unit value rendered as major would
    // show ₹75,000 for a ₹750 rate, and the assertion is loose only about spacing.
    expect(formatMinor(75000, 'INR', 'en-IN').replace(/\u00a0/g, ' ')).toContain('750');
  });

  it('falls back to a readable string for an invalid currency code', () => {
    const rendered = formatMinor(1000, 'NOTACODE', 'en');
    expect(rendered).toContain('NOTACODE');
    expect(rendered).toContain('10');
  });
});
