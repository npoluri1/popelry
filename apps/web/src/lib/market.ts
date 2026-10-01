/**
 * Market selection and money formatting.
 *
 * The market is configuration, not code: in the finished platform it comes from
 * `country_config` and the visitor's selection, and adding a country is a
 * database row. It is a constant here because the country selector is part of
 * Stage 1 (registration asks for country, language and city) and there is
 * nothing yet to select with.
 *
 * India first, matching the FSD: it is the primary launch market, so a demo that
 * defaulted to Singapore would put the wrong currency in front of the audience
 * the product is aimed at.
 */

export type MarketCode = 'IN' | 'SG';

export type Market = {
  code: MarketCode;
  currency: string;
  /** Locale used for number and currency formatting, not for copy. */
  formatLocale: string;
  /** Convention for grouping money: paise for INR, cents for SGD. */
  minorUnitsPerMajor: number;
};

export const MARKETS: Record<MarketCode, Market> = {
  IN: { code: 'IN', currency: 'INR', formatLocale: 'en-IN', minorUnitsPerMajor: 100 },
  SG: { code: 'SG', currency: 'SGD', formatLocale: 'en-SG', minorUnitsPerMajor: 100 },
};

export const DEMO_MARKET: Market = MARKETS.IN;

/**
 * Formats an amount held in minor units.
 *
 * Money is stored and moved as integer minor units everywhere in this platform —
 * never a float. The division happens once, here, at the point of display, which
 * is the only place a fractional value is acceptable.
 */
export function formatMoney(minorUnits: number, market: Market): string {
  const major = minorUnits / market.minorUnitsPerMajor;
  return new Intl.NumberFormat(market.formatLocale, {
    style: 'currency',
    currency: market.currency,
    // Whole rupees and whole dollars. An expert rate shown as ₹20.00 reads as a
    // synthetic number; ₹20 reads as a price.
    minimumFractionDigits: 0,
    maximumFractionDigits: 2,
  }).format(major);
}

/** Resolves a market code, falling back to the demo market on anything unknown. */
export function marketFor(code: string): Market {
  return code === 'SG' ? MARKETS.SG : MARKETS.IN;
}
