/**
 * Display formatting for the ops console.
 *
 * Pure functions on purpose: the dashboard renders nothing but what these
 * produce, and the security-headers/analytics tests already prove the plumbing.
 * Money is handled as minor units end-to-end (the backend never sends a float),
 * so the only two real arguments here are "what integer" and "what currency".
 */

const number = new Intl.NumberFormat('en', { maximumFractionDigits: 2 });
const compact = new Intl.NumberFormat('en', { notation: 'compact', maximumFractionDigits: 1 });

/** Minor units (paise / cents) to a decimal string. */
export function formatMinorAmount(minor: number): string {
  return number.format((Number.isFinite(minor) ? minor : 0) / 100);
}

/** Minor units correctly pluralised; `INR` -> "₹1.80", `null`/"" -> "1.80". */
export function formatCurrencyMinor(minor: number, currency: string): string {
  if (!currency) {
    return formatMinorAmount(minor);
  }
  return new Intl.NumberFormat('en', {
    style: 'currency',
    currency,
    maximumFractionDigits: 2,
  }).format((Number.isFinite(minor) ? minor : 0) / 100);
}

/** A latency in milliseconds rendered at a human scale, with a blank for never. */
export function formatLatency(ms: number | null | undefined): string {
  if (ms === null || ms === undefined || !Number.isFinite(ms)) {
    return '—';
  }
  if (ms >= 1000) {
    return `${number.format(ms / 1000)} s`;
  }
  return `${number.format(ms)} ms`;
}

/** Large counts without the trailing zero noise. 1_200 -> "1.2K". */
export function formatCompact(count: number): string {
  return compact.format(Number.isFinite(count) ? count : 0);
}

/** A share of a whole as a percentage; safe against a zero whole. */
export function formatPercentage(part: number, whole: number): string {
  if (!Number.isFinite(part) || !Number.isFinite(whole) || whole <= 0) {
    return '0%';
  }
  return `${compact.format((part / whole) * 100)}%`;
}

const MONTHS = [
  'Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun',
  'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec',
];

/** A backend `YYYY-MM-DD` date to a chart axis label like "1 Oct". */
export function formatDateShort(isoDate: string): string {
  const parsed = new Date(`${isoDate}T00:00:00Z`);
  if (Number.isNaN(parsed.getTime())) {
    return isoDate;
  }
  return `${parsed.getUTCDate()} ${MONTHS[parsed.getUTCMonth()] ?? isoDate}`;
}