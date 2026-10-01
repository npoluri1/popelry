/**
 * Demand capture and the Demand Radar — the RN counterpart of
 * `apps/web/src/lib/demand.ts`.
 *
 * Ported byte-for-byte, not rewritten, for exactly the reason the web module's
 * header gives: on an empty match the customer's words are recruitment signal the
 * platform must not throw away, and two clients can only agree on what a "signal"
 * is if both run the same aggregation. The one difference is the `channel` label,
 * set to `'mobile'` when this client captures.
 */

/** Where a capture came from. Kept so the radar can weight its own channels later. */
export type DemandChannel = 'web' | 'mobile';

export type DemandRequest = {
  /** The customer's own words, verbatim. Never rewritten, never summarised. */
  text: string;
  categoryKey: string | null;
  /** Skill keys from the classifier, not from the expert's profile. */
  skills: readonly string[];
  city: string | null;
  countryCode: string;
  locale: string;
  channel: DemandChannel;
  urgency: string | null;
  /** ISO 8601, from the client. Display and ordering only; never trusted as a fact. */
  createdAt: string;
};

export type DemandRecord = DemandRequest & {
  /** Stable id derived from the content — see `demandFingerprint`. */
  id: string;
};

/** One bar on the radar. */
export type DemandSignal = {
  /** `skill` or `category`. A category bar is a weaker signal than a skill bar. */
  dimension: 'skill' | 'category';
  key: string;
  /** Distinct customers, not raw captures — see `aggregateDemand`. */
  count: number;
  /** Highest urgency seen, so a fire next door outranks a curiosity. */
  peakUrgency: string | null;
};

/** The order urgency ranks in. First match wins. */
const URGENCY_ORDER = ['CRITICAL', 'HIGH', 'NORMAL', 'LOW'] as const;

/** Captures kept on the device. A radar is a trend, not an archive. */
export const DEMAND_QUEUE_LIMIT = 20;

/** Radar bars shown. Enough to see a shape, few enough to read on a phone. */
export const DEMAND_RADAR_LIMIT = 8;

/** Below this many customers a "signal" is noise, and is labelled as such. */
export const DEMAND_MIN_SIGNAL = 2;

const asRecord = (value: unknown): Record<string, unknown> =>
  typeof value === 'object' && value !== null ? (value as Record<string, unknown>) : {};

const asString = (value: unknown, fallback = ''): string =>
  typeof value === 'string' ? value : fallback;

const asNullableString = (value: unknown): string | null =>
  typeof value === 'string' && value.length > 0 ? value : null;

const asStringArray = (value: unknown): string[] =>
  Array.isArray(value)
    ? value.flatMap((entry) => (typeof entry === 'string' && entry.length > 0 ? [entry] : []))
    : [];

/**
 * Order urgency ranks in, for display. Anything unrecognised sorts last.
 */
function urgencyRank(urgency: string | null): number {
  if (urgency === null) return URGENCY_ORDER.length;
  const index = URGENCY_ORDER.findIndex((level) => level === urgency);
  return index === -1 ? URGENCY_ORDER.length : index;
}

/**
 * A stable id from the content, not a random one.
 */
export function demandFingerprint(request: Omit<DemandRequest, 'createdAt'>): string {
  const source = [
    request.text.trim().toLowerCase(),
    request.categoryKey ?? '',
    request.skills.slice().sort().join(','),
    request.city ?? '',
    request.countryCode,
  ].join('|');

  let hash = 0x811c9dc5;
  for (let index = 0; index < source.length; index += 1) {
    hash ^= source.charCodeAt(index);
    // FNV prime, with Math.imul so the multiply stays in 32 bits and the hash is
    // the same on every engine.
    hash = Math.imul(hash, 0x01000193) >>> 0;
  }
  return `dm_${hash.toString(36)}`;
}

export type DemandInput = {
  text: string;
  categoryKey?: string | null;
  skills?: readonly string[];
  city?: string | null;
  countryCode: string;
  locale: string;
  channel: DemandChannel;
  urgency?: string | null;
  createdAt?: string;
};

/**
 * Builds a capture, or `null` when there is nothing worth capturing.
 */
export function buildDemandRequest(input: DemandInput): DemandRequest | null {
  const text = input.text.trim();
  const countryCode = input.countryCode.trim().toUpperCase();

  if (text.length === 0) return null;
  if (!/^[A-Z]{2}$/.test(countryCode)) return null;

  return {
    text,
    categoryKey: asNullableString(input.categoryKey ?? null),
    skills: Array.from(new Set(asStringArray(input.skills))).slice(0, 12),
    city: asNullableString(input.city ?? null),
    countryCode,
    locale: input.locale.length > 0 ? input.locale : 'en',
    channel: input.channel,
    urgency: asNullableString(input.urgency ?? null),
    createdAt: input.createdAt ?? new Date().toISOString(),
  };
}

/**
 * Adds a capture to the queue.
 *
 * Idempotent on fingerprint, newest first, capped.
 */
export function enqueueDemand(
  queue: readonly DemandRecord[],
  request: DemandRequest,
): DemandRecord[] {
  const id = demandFingerprint(request);
  if (queue.some((record) => record.id === id)) return [...queue];

  const record: DemandRecord = { ...request, id };
  return [record, ...queue].slice(0, DEMAND_QUEUE_LIMIT);
}

function toRecord(value: unknown): DemandRecord | null {
  const row = asRecord(value);
  const id = asString(row['id']);
  const text = asString(row['text']).trim();
  if (id.length === 0 || text.length === 0) return null;

  return {
    id,
    text,
    categoryKey: asNullableString(row['categoryKey']),
    skills: asStringArray(row['skills']),
    city: asNullableString(row['city']),
    countryCode: asString(row['countryCode']),
    locale: asString(row['locale'], 'en'),
    channel: row['channel'] === 'mobile' ? 'mobile' : 'web',
    urgency: asNullableString(row['urgency']),
    createdAt: asString(row['createdAt']),
  };
}

export function readDemandQueue(raw: string | null | undefined): DemandRecord[] {
  if (typeof raw !== 'string' || raw.length === 0) return [];
  if (raw.length > 64_000) return [];

  let parsed: unknown;
  try {
    parsed = JSON.parse(raw);
  } catch {
    return [];
  }
  if (!Array.isArray(parsed)) return [];

  const seen = new Set<string>();
  return parsed.flatMap((value) => {
    const record = toRecord(value);
    if (record === null || seen.has(record.id)) return [];
    seen.add(record.id);
    return [record];
  }).slice(0, DEMAND_QUEUE_LIMIT);
}

export function serialiseDemandQueue(queue: readonly DemandRecord[]): string {
  return JSON.stringify(queue.slice(0, DEMAND_QUEUE_LIMIT));
}

/**
 * The radar.
 *
 * Counts **distinct customers**, not captures. Skills outrank categories, because
 * "electrical" is actionable and "Home Services" is a filing cabinet. See the web
 * module for the full reasoning.
 */
export function aggregateDemand(records: readonly DemandRecord[]): DemandSignal[] {
  const signals = new Map<string, DemandSignal>();
  const customers = new Map<string, Set<string>>();

  for (const record of records) {
    const customer = `${record.countryCode}:${record.city ?? ''}`;

    if (record.skills.length > 0) {
      for (const skill of record.skills) {
        bump(`skill:${skill}`, skill, 'skill', customer, record.urgency);
      }
      continue;
    }

    const category = record.categoryKey;
    if (category !== null) {
      bump(`category:${category}`, category, 'category', customer, record.urgency);
    }
  }

  function bump(
    key: string,
    rawKey: string,
    dimension: 'skill' | 'category',
    customer: string,
    urgency: string | null,
  ): void {
    const existing = signals.get(key);
    if (existing === undefined) {
      signals.set(key, { dimension, key: rawKey, count: 1, peakUrgency: urgency });
    } else if (urgencyRank(urgency) < urgencyRank(existing.peakUrgency)) {
      existing.peakUrgency = urgency;
    }

    const bucket = customers.get(key) ?? new Set<string>();
    bucket.add(customer);
    customers.set(key, bucket);
  }

  return [...signals.entries()]
    .map(([key, signal]) => ({ ...signal, count: customers.get(key)?.size ?? 0 }))
    .filter((signal) => signal.count > 0)
    .sort((a, b) => {
      if (b.count !== a.count) return b.count - a.count;
      const byUrgency = urgencyRank(a.peakUrgency) - urgencyRank(b.peakUrgency);
      if (byUrgency !== 0) return byUrgency;
      return a.key.localeCompare(b.key);
    })
    .slice(0, DEMAND_RADAR_LIMIT);
}

/**
 * Whether a bar is strong enough to act on.
 */
export function isStrongSignal(signal: DemandSignal): boolean {
  return signal.count >= DEMAND_MIN_SIGNAL;
}

/** Total distinct customers behind a radar, for the summary line. */
export function radarSize(records: readonly DemandRecord[]): number {
  return new Set(records.map((record) => `${record.countryCode}:${record.city ?? ''}`)).size;
}