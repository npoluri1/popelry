/**
 * Expert profile and availability.
 *
 * `GET /v1/experts/{expert_id}` and `GET /v1/experts/{expert_id}/availability`
 * exist in the contract and are called by nothing. They are the two endpoints that
 * turn a card into a decision, and they are anonymous, so there is no
 * authentication reason for the gap.
 *
 * ## A contract asymmetry worth knowing about
 *
 * `ExpertCard` (the search row) and `Expert` (the profile) do not use the same
 * field names: the search row carries `expert_id` and `name`, the profile carries
 * `id` and `display_name`. Both are accepted here.
 *
 * That is a deliberate accommodation rather than an accident, and it is worth
 * being explicit about which way it should eventually go. The search shape is the
 * one with the consumer — it is what the ranked list, the directory and the
 * shortlist all read, and it is the one the backend actually serves. So `Expert`
 * is the odd one out, and the honest fix is to align `Expert` to `expert_id` /
 * `name` in `packages/contracts/openapi/openapi.yaml` and on the backend, not to
 * keep a dual-name parser forever. Until that lands, the parser accepts both and
 * this comment is the record of why.
 *
 * ## What the client is allowed to do here
 *
 * Non-negotiable rule 1 is *server decides, client requests*. So: no price is
 * computed here, no booking state is derived here, no refund amount appears. What
 * this module does is read what the server sent and order it for reading.
 * `nextAvailableSlots` filters past timestamps and takes the first N — that is
 * presentation, and it deliberately does not invent a slot the server did not
 * return.
 */

import { EXPERT_SEEDS, type ExpertSeed } from './experts';
import type { MarketCode } from './market';

const BACKEND_URL = process.env.BACKEND_URL ?? 'http://localhost:8080';
const PROFILE_REVALIDATE_SECONDS = 60;

/** Where a profile came from, so the page can say so rather than imply freshness. */
export type ProfileSource = 'api' | 'seed';

export type TrustComponent = {
  key: string;
  /** 0–1, or null when the server did not measure this component. */
  value: number | null;
  /** Percentage, for the components the API documents as 0–100. */
  display: string;
};

export type ExpertProfile = {
  id: string;
  name: string;
  headline: string;
  countryCode: string;
  city: string | null;
  skills: readonly string[];
  languages: readonly string[];
  experienceYears: number | null;
  rating: number | null;
  ratingCount: number;
  sessions: number;
  repeatRate: number;
  responseRate: number;
  cancellationRate: number;
  availableNow: boolean;
  pricingModel: string;
  rates: Record<MarketCode, number>;
  currency: string;
  verificationStatus: string;
  trustScore: number | null;
  trustComponents: readonly TrustComponent[];
};

export type AvailabilitySlot = {
  /** ISO 8601, verbatim from the server. Never reformatted into a claim. */
  start: string;
  end: string;
  available: boolean;
};

const asRecord = (value: unknown): Record<string, unknown> =>
  typeof value === 'object' && value !== null ? (value as Record<string, unknown>) : {};

const asString = (value: unknown, fallback = ''): string =>
  typeof value === 'string' ? value : fallback;

const asNullableString = (value: unknown): string | null =>
  typeof value === 'string' ? value : null;

const asNumber = (value: unknown, fallback = 0): number =>
  typeof value === 'number' && Number.isFinite(value) ? value : fallback;

const asStringArray = (value: unknown): string[] =>
  Array.isArray(value)
    ? value.flatMap((entry) => (typeof entry === 'string' ? entry : []))
    : [];

/**
 * The trust breakdown and its composite.
 *
 * `trust_score` is polymorphic in the contract: a bare 0–100 number on
 * `ExpertCard`, a `TrustScore` object on `Expert`. Both are read, because the
 * endpoint that answers can be either depending on the row it resolved.
 *
 * `TrustScore` also mixes units: `response_rate`, `repeat_customer_rate` and
 * `cancellation_rate` are 0–100, while the matching engine's components are 0–1.
 * The same mistake that once rendered a 96% response rate as 9600% is exactly
 * the kind of thing that gets re-introduced by a future edit, so the division
 * happens here once and every consumer reads `display`.
 */
function readTrust(value: unknown): { score: number | null; components: TrustComponent[] } {
  if (typeof value === 'number' && Number.isFinite(value)) {
    // A bare composite with no breakdown. Shown as the headline number, with no
    // invented parts underneath it.
    return { score: value, components: [] };
  }

  const trust = asRecord(value);
  const percent = (key: string): TrustComponent | null => {
    const raw = trust[key];
    if (typeof raw !== 'number' || !Number.isFinite(raw)) return null;
    return { key, value: raw / 100, display: `${Math.round(raw)}%` };
  };

  const components = [
    trust['identity_verified'] === true
      ? { key: 'identity_verified', value: 1, display: 'Verified' }
      : null,
    trust['qualification_verified'] === true
      ? { key: 'qualification_verified', value: 1, display: 'Verified' }
      : null,
    trust['experience_verified'] === true
      ? { key: 'experience_verified', value: 1, display: 'Verified' }
      : null,
    percent('response_rate'),
    percent('repeat_customer_rate'),
    percent('cancellation_rate'),
  ].filter((component): component is TrustComponent => component !== null);

  return { score: null, components };
}

/**
 * Parses the profile envelope.
 *
 * `null` when there is no id, because an expert that cannot be keyed cannot be
 * linked to, shortlisted or booked — a nameless profile is not a degraded view,
 * it is a broken row.
 */
export function parseExpertProfile(payload: unknown): ExpertProfile | null {
  const data = asRecord(asRecord(payload)['data']);
  const row = Object.keys(data).length > 0 ? data : asRecord(payload);

  const id = asString(row['expert_id']) || asString(row['id']);
  if (id.length === 0) return null;

  const name = asString(row['name']) || asString(row['display_name']) || 'Expert';
  const currency = asString(row['currency'], 'INR');
  const perMinute = typeof row['price_per_minute_minor'] === 'number' ? row['price_per_minute_minor'] : 0;

  // Same rule as the search client: only the market the expert is priced in gets
  // a number, and the other is zero rather than an invented conversion.
  const rates: Record<MarketCode, number> = currency === 'SGD' ? { IN: 0, SG: perMinute } : { IN: perMinute, SG: 0 };

  const skills = Array.isArray(row['skills'])
    ? row['skills'].flatMap((entry) => {
        const key = asString(asRecord(entry)['key']);
        return key.length > 0 ? [key] : [];
      })
    : [];

  const trust = readTrust(row['trust_score'] ?? row['trust']);

  return {
    id,
    name,
    headline: asString(row['headline']),
    countryCode: asString(row['country_code'], 'IN'),
    city: asNullableString(row['city']),
    skills,
    languages: asStringArray(row['languages']),
    experienceYears: typeof row['experience_years'] === 'number' ? row['experience_years'] : null,
    rating: typeof row['rating'] === 'number' ? row['rating'] : null,
    ratingCount: asNumber(row['rating_count']),
    sessions: asNumber(row['completed_consultations']),
    repeatRate: asNumber(row['repeat_customer_rate']) / 100,
    responseRate: asNumber(row['response_rate']) / 100,
    cancellationRate: asNumber(row['cancellation_rate']) / 100,
    availableNow: row['is_available_now'] === true || row['available_now'] === true,
    pricingModel: asString(row['pricing_model'], 'PER_MINUTE'),
    rates,
    currency,
    verificationStatus: asString(row['verification_status'], 'VERIFIED'),
    trustScore: trust.score,
    trustComponents: trust.components,
  };
}

/**
 * Parses the availability envelope.
 *
 * The contract documents "recurring weekly slots plus the self-expiring presence
 * window", and the exact envelope is not pinned down, so both `data.slots` and a
 * bare `data` array are accepted. A slot with no parseable `start` is dropped:
 * offering a slot the customer then cannot book is worse than showing fewer.
 */
export function parseAvailability(payload: unknown): AvailabilitySlot[] {
  const data = asRecord(asRecord(payload)['data']);
  const rows = Array.isArray(data['slots']) ? data['slots'] : Array.isArray(data) ? data : [];
  const now = Date.now();

  return rows.flatMap((entry) => {
    const row = asRecord(entry);
    const start = asString(row['start']) || asString(row['starts_at']) || asString(row['slot_start']);
    if (start.length === 0) return [];

    const startMs = Date.parse(start);
    // A window that has already closed is not shown. Filtering it here is
    // presentation, and it never invents a replacement.
    if (Number.isFinite(startMs) && startMs + 60_000 < now) return [];

    return [
      {
        start,
        end: asString(row['end']) || asString(row['ends_at']) || start,
        available: row['available'] !== false,
      },
    ];
  });
}

function seedProfile(id: string): ExpertProfile | null {
  const seed: ExpertSeed | undefined = EXPERT_SEEDS.find((expert) => expert.id === id);
  if (seed === undefined) return null;

  return {
    id: seed.id,
    name: seed.name,
    headline: seed.headline,
    countryCode: 'IN',
    city: null,
    skills: seed.skills,
    languages: seed.languages,
    experienceYears: null,
    rating: seed.rating,
    ratingCount: 0,
    sessions: seed.sessions,
    repeatRate: seed.repeatRate,
    responseRate: seed.trust.responseRate,
    cancellationRate: 0,
    availableNow: seed.availableNow,
    pricingModel: 'PER_MINUTE',
    rates: seed.rates,
    currency: seed.rates.SG > 0 ? 'SGD' : 'INR',
    verificationStatus: 'VERIFIED',
    trustScore: null,
    trustComponents: [
      { key: 'identity_verified', value: seed.trust.identityVerified ? 1 : 0, display: 'Verified' },
      {
        key: 'qualification_verified',
        value: seed.trust.qualificationVerified ? 1 : 0,
        display: 'Verified',
      },
      { key: 'response_rate', value: seed.trust.responseRate, display: `${Math.round(seed.trust.responseRate * 100)}%` },
      { key: 'repeat_customer_rate', value: seed.repeatRate, display: `${Math.round(seed.repeatRate * 100)}%` },
    ],
  };
}

/** Never throws. A missing profile is a 404 upstream and the seed is honest. */
export async function fetchExpertProfile(
  id: string,
  options: { locale?: string } = {},
): Promise<{ profile: ExpertProfile | null; source: ProfileSource }> {
  const locale = options.locale ?? 'en';
  const params = new URLSearchParams({ locale });

  try {
    const response = await fetch(`${BACKEND_URL}/v1/experts/${encodeURIComponent(id)}?${params.toString()}`, {
      headers: { accept: 'application/json' },
      next: { revalidate: PROFILE_REVALIDATE_SECONDS },
    });

    if (!response.ok) {
      console.warn(`[expert-profile] backend returned ${response.status} for ${id}`);
      return { profile: seedProfile(id), source: 'seed' };
    }

    const profile = parseExpertProfile(await response.json());
    if (profile === null) return { profile: seedProfile(id), source: 'seed' };
    return { profile, source: 'api' };
  } catch (cause) {
    console.warn('[expert-profile] backend unreachable, using the seed profile', cause);
    return { profile: seedProfile(id), source: 'seed' };
  }
}

/**
 * The next few bookable windows.
 *
 * Presentation only: it filters what the server returned and takes the first N in
 * the order the server sent. It does not create, merge or shift a slot, and it
 * does not decide that a slot is bookable — the booking endpoint still does, and
 * still refuses a taken one.
 */
export function nextAvailableSlots(
  slots: readonly AvailabilitySlot[],
  count = 5,
  from: number = Date.now(),
): AvailabilitySlot[] {
  return slots
    .filter((slot) => slot.available)
    .filter((slot) => {
      const startMs = Date.parse(slot.start);
      return !Number.isFinite(startMs) || startMs >= from - 60_000;
    })
    .slice(0, count);
}

export async function fetchExpertAvailability(id: string): Promise<AvailabilitySlot[]> {
  try {
    const response = await fetch(
      `${BACKEND_URL}/v1/experts/${encodeURIComponent(id)}/availability`,
      {
        headers: { accept: 'application/json' },
        next: { revalidate: PROFILE_REVALIDATE_SECONDS },
      },
    );
    if (!response.ok) return [];
    return parseAvailability(await response.json());
  } catch {
    // Availability is an optional section of the page. A profile with no slots is
    // a real state — the expert may be fully booked — and is not a failure.
    return [];
  }
}
