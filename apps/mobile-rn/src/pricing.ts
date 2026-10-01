import { API_BASE_URL } from './config';

/**
 * Consultation cost estimator (E1) — the RN counterpart of
 * `apps/web/src/lib/pricing.ts`.
 *
 * `GET /v1/pricing/estimate` resolves the rate a booking will charge, before any
 * booking exists. This module reads it and renders it; it never computes a price.
 * That is non-negotiable rule 1 — a client-computed quote can drift from the
 * charge the moment tax or a rule applies, and a quote that does not equal the
 * charge is worse than no quote.
 *
 * The parser is pure and exported so the contract is tested with no emulator.
 */

export type PriceEstimate = {
  expertId: string;
  pricingModel: string;
  unitPriceMinor: number;
  quantity: number;
  grossMinor: number;
  taxMinor: number;
  totalMinor: number;
  currency: string;
  source: string;
  resolvedFrom: string;
};

const asRecord = (value: unknown): Record<string, unknown> =>
  typeof value === 'object' && value !== null ? (value as Record<string, unknown>) : {};

const asString = (value: unknown, fallback: string): string =>
  typeof value === 'string' ? value : fallback;

const asNumber = (value: unknown, fallback = 0): number =>
  typeof value === 'number' && Number.isFinite(value) ? value : fallback;

/**
 * Parses the estimate envelope. `null` when the expert id is missing or the total
 * is not a number — an estimate with no amount is not a degraded estimate, it is
 * one the UI cannot render honestly.
 */
export function parseEstimate(payload: unknown): PriceEstimate | null {
  const data = asRecord(asRecord(payload)['data']);
  const expertId = asString(data['expert_id'], '');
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
 * Reads an estimate. Never throws: the estimator is an enhancement, and a profile
 * with no published rate is a real state. The caller renders nothing rather than a
 * placeholder number.
 */
export async function fetchEstimate(
  expertId: string,
  minutes = 30,
): Promise<PriceEstimate | null> {
  try {
    const response = await fetch(
      `${API_BASE_URL}/v1/pricing/estimate?expert_id=${encodeURIComponent(expertId)}&minutes=${minutes}`,
      { headers: { accept: 'application/json' } },
    );
    if (!response.ok) return null;
    return parseEstimate(await response.json());
  } catch {
    return null;
  }
}

const SYMBOLS: Record<string, string> = { INR: '₹', SGD: 'S$', USD: '$', EUR: '€' };

/**
 * Formats a minor-unit amount.
 *
 * `Intl` is present on modern Hermes but not guaranteed on every device build, so
 * this uses a fixed symbol map and groups thousands itself. Minor units are
 * divided by 100 — rendering 75000 as "₹75000" instead of "₹750" is the exact bug
 * this guards against.
 */
export function formatMinor(minor: number, currency: string): string {
  const major = minor / 100;
  const symbol = SYMBOLS[currency] ?? '';
  const rounded = major % 1 === 0 ? major.toFixed(0) : major.toFixed(2);
  const [whole, fraction] = rounded.split('.');
  const grouped = whole.replace(/\B(?=(\d{3})+(?!\d))/g, ',');
  const amount = fraction === undefined ? grouped : `${grouped}.${fraction}`;
  return symbol.length > 0 ? `${symbol}${amount}` : `${currency} ${amount}`;
}
