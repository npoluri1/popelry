/**
 * Demand capture and the Demand Radar.
 *
 * ## The business problem this solves
 *
 * `DELIVERY_PLAN.md` §1 names liquidity as the first delivery principle and risk
 * R2 ("experts sign up, customers do not") as *high likelihood, critical impact*.
 * The FSD's answer is wave discipline: do not acquire customers for categories
 * you cannot supply.
 *
 * Wave discipline only works if you can see where the demand is. Today, an
 * unmatched request is a dead end — the customer gets an honest empty state and
 * the platform loses the signal. The customer's words, the category the classifier
 * chose, the skills it extracted and the city they are in are *precisely* the
 * evidence needed to go and recruit the three experts who could have answered,
 * and they are currently thrown away with the response.
 *
 * So an empty match is captured, and the captures aggregate into a radar: which
 * skills, in which cities, with what urgency. That is the recruitment shortlist
 * (`docs/STAGE_14_STATUS.md`), the onboarding nudge for an expert who is not yet on
 * the platform, and eventually a subscription product for experts who are.
 *
 * It is also the only honest answer to "the ranking engine found nobody", which is
 * a fact about *supply*, and saying so — "no one in Hyderabad does this yet" — is
 * a better product than an apology.
 *
 * ## What this deliberately is not
 *
 * It is not a waitlist and it is not marketing. Nothing here promises anyone a
 * notification, because no queue exists to send one; the UI says the request is
 * saved on this device. A "notify me" button that never notifies is the single
 * most common way a marketplace loses a customer's trust, and it is worse than not
 * offering the button.
 *
 * Everything below is pure so the aggregation — which is the part with real
 * arithmetic in it — can be tested without a server.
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
 *
 * The server owns urgency; this is how to *arrange* what it said, never how to
 * invent it. An unknown urgency string is kept, not replaced — the classifier
 * may add one, and silently rewriting it to `NORMAL` would under-rank it.
 */
function urgencyRank(urgency: string | null): number {
  if (urgency === null) return URGENCY_ORDER.length;
  const index = URGENCY_ORDER.findIndex((level) => level === urgency);
  return index === -1 ? URGENCY_ORDER.length : index;
}

/**
 * A stable id from the content, not a random one.
 *
 * Two consequences, both wanted. The same person describing the same problem
 * twice does not inflate the radar — which is the whole difference between a
 * demand signal and a duplicate counter. And the function stays pure, so
 * de-duplication is a property that can be asserted in a test rather than one
 * that depends on a random generator happening to behave.
 *
 * A short FNV-1a hash. Not a security primitive and not claimed to be: this is an
 * opaque label, and the only requirement is that the same input yields the same
 * label and different inputs almost never collide.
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
    // the same on every engine. Without it this produces a different value in
    // different runtimes, which is a bug that only shows up in production.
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
 *
 * The refusals are the interesting part. A capture needs the customer's words —
 * without them the recruitment team learns nothing, because "someone wants
 * electrical work" is not a job description. A country code is required so the
 * radar never mixes markets into one bar.
 *
 * What is *not* required is a skill or a category. A request the classifier
 * could not place is often the most interesting signal on the radar — it is the
 * edge of what the platform can do, which is exactly where the next expert should
 * come from.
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
 * Idempotent on fingerprint, newest first, capped. Same three rules as the
 * shortlist, and for the same reason: this is browser state a user can edit, and
 * a queue that grows without bound on a shared device eventually stops parsing.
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
 * Counts **distinct customers**, not captures. A radar that counts captures
 * rewards whoever complains loudest, and the recruitment decision it feeds would
 * then be made by the noisiest request in the queue rather than by the widest
 * unmet need. Two people asking for the same skill is a signal; one person asking
 * twice is a repeat.
 *
 * The customer key is `country:city`, falling back to country alone when the
 * location was never resolved. That is coarse on purpose: it is a recruitment
 * shortlist, not a market-sizing model, and over-precision here would be read as
 * more confidence than the data carries.
 *
 * Skills outrank categories, because "electrical" is actionable and "Home
 * Services" is a filing cabinet. A category bar appears only where no skill bar
 * exists for the same traffic, so one unclassified request does not put a
 * category on the radar *and* a skill on it, double-counting the same signal.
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
      // A capture with skills is already on the radar as a skill. Filing it under
      // its category as well would put the same traffic on the chart twice, once
      // as something actionable and once as a filing cabinet, and inflate the
      // count against whichever the reader happens to look at first.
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
      // Most wanted first, then most urgent, then alphabetical so the list is
      // stable between renders and does not shuffle under the reader's eyes.
      if (b.count !== a.count) return b.count - a.count;
      const byUrgency = urgencyRank(a.peakUrgency) - urgencyRank(b.peakUrgency);
      if (byUrgency !== 0) return byUrgency;
      return a.key.localeCompare(b.key);
    })
    .slice(0, DEMAND_RADAR_LIMIT);
}

/**
 * Whether a bar is strong enough to act on.
 *
 * One customer is a person. It is worth showing and it is not worth recruiting
 * against, and the UI says which it is rather than presenting every bar as
 * equally real.
 */
export function isStrongSignal(signal: DemandSignal): boolean {
  return signal.count >= DEMAND_MIN_SIGNAL;
}

/** Total distinct customers behind a radar, for the summary line. */
export function radarSize(records: readonly DemandRecord[]): number {
  return new Set(records.map((record) => `${record.countryCode}:${record.city ?? ''}`)).size;
}
