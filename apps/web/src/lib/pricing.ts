/**
 * Consultation cost estimator (E1).
 *
 * `GET /v1/pricing/estimate` resolves the same rate a booking will charge, before
 * any booking exists. This module reads it and orders it for display; it never
 * computes a price. That is non-negotiable rule 1 — server decides, client
 * requests — and it is not a formality here: an estimate computed from the rate
 * the server sent could drift from the charge the moment tax or a rule applies,
 * and a quote that does not equal the charge is worse than no quote.
 *
 * The parser is pure and unit-tested, so a drift between this client and the
 * backend contract is caught in CI rather than by a customer.
 */

const BACKEND_URL = process.env.BACKEND_URL ?? 'http://localhost:8080';
const ESTIMATE_REVALIDATE_SECONDS = 60;

export type PriceEstimate = {
  expertId: string;
  /** `PER_MINUTE` or `FIXED`. */
  pricingModel: string;
  unitPriceMinor: number;
  /** Minutes; `1` for a fixed price. */
  quantity: number;
  grossMinor: number;
  taxMinor: number;
  totalMinor: number;
  currency: string;
  /** Where the rate came from, e.g. `expert_pricing`. */
  source: string;
  /** The scope that matched, e.g. `expert_default`. */
  resolvedFrom: string;
};

const asRecord = (value: unknown): Record<string, unknown> =>
  typeof value === 'object' && value !== null ? (value as Record<string, unknown>) : {};

const asString = (value: unknown, fallback = ''): string =>
  typeof value === 'string' ? value : fallback;

const asNumber = (value: unknown, fallback = 0): number =>
  typeof value === 'number' && Number.isFinite(value) ? value : fallback;

/**
 * Parses the estimate envelope. `null` when the expert id is missing or the total
 * is not a number, because an estimate with no amount is not a degraded estimate —
 * it is one the UI cannot render honestly.
 */
export function parseEstimate(payload: unknown): PriceEstimate | null {
  const data = asRecord(asRecord(payload)['data']);
  const expertId = asString(data['expert_id']);
  if (expertId.length === 0) return null;

  const total = data['total_minor'];
  if (typeof total !== 'number' || !Number.isFinite(total)) return null;

  return {
    expertId,
    pricingModel: asString(data['pricing_model'], 'PER_MINUTE'),
    unitPriceMinor: asNumber(data['unit_price_minor']),
    quantity: asNumber(data['quantity']),
    grossMinor: asNumber(data['gross_minor']),
    taxMinor: asNumber(data['tax_minor']),
    totalMinor: total,
    currency: asString(data['currency'], 'INR'),
    source: asString(data['source'], 'expert_pricing'),
    resolvedFrom: asString(data['resolved_from'], 'expert_default'),
  };
}

/**
 * Reads an estimate. Never throws: the estimator is an enhancement to the profile,
 * and a profile without a price is a real state (the expert may not have published
 * a rate). The caller renders nothing rather than a placeholder number.
 */
export async function fetchEstimate(
  expertId: string,
  minutes: number,
  locale = 'en',
): Promise<PriceEstimate | null> {
  const params = new URLSearchParams({ expert_id: expertId, minutes: String(minutes) });
  try {
    const response = await fetch(`${BACKEND_URL}/v1/pricing/estimate?${params.toString()}`, {
      headers: { accept: 'application/json', 'accept-language': locale },
      next: { revalidate: ESTIMATE_REVALIDATE_SECONDS },
    });
    if (!response.ok) return null;
    return parseEstimate(await response.json());
  } catch {
    return null;
  }
}

/**
 * Formats a minor-unit amount for display.
 *
 * Presentation only, and deliberately here rather than in a component so the
 * profile, the booking sheet and any future surface cannot format the same amount
 * two ways.
 */
export function formatMinor(minor: number, currency: string, locale = 'en'): string {
  const major = minor / 100;
  try {
    return new Intl.NumberFormat(locale, {
      style: 'currency',
      currency,
      maximumFractionDigits: major % 1 === 0 ? 0 : 2,
    }).format(major);
  } catch {
    // An unknown currency code must not blank the number.
    return `${currency} ${major.toFixed(2)}`;
  }
}
