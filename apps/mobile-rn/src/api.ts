import { API_BASE_URL, COUNTRY_CODE } from './config';
import type { ExpertSeed } from './data/catalog';
import { parseClarifyingQuestions, type ClarifyingQuestion } from './lib/clarify';

/**
 * Intake client.
 *
 * A hand-written mirror of the contract in `packages/contracts/openapi/openapi.yaml`.
 * The parsing is exported separately from the fetch so it can be unit-tested
 * without a running service or a React Native runtime — which is the only way
 * the contract stays verified on a machine with no emulator.
 *
 * **The upstream is the Java backend, not the AI platform.** Until Stage 3 this
 * called the AI service directly, because the backend had no intake endpoint.
 * That endpoint now exists and it is the one that matters: it resolves the
 * model's category against the live catalogue, reads the candidate pool out of
 * our own database, ranks it, and writes the session row. The AI service alone
 * would classify a request and return nothing to act on.
 *
 * That also removes the emergency numbers from this client. They used to be a
 * constant in `config.ts` and were sent upstream; they now come from
 * `country_config` in the database, which is the only place a wrong ambulance
 * number should ever be correctable.
 *
 * The backend wraps every response in `{ success, data }`. The envelope is
 * unwrapped here, once, so no component has to know it exists.
 */

export type EmergencyContact = {
  service: string;
  number: string;
};

export type IntakeEscalation = {
  detected: boolean;
  message: string;
  contacts: EmergencyContact[];
  flowHalted: boolean;
};

export type IntakeObservability = {
  model: string;
  promptVersion: string;
  latencyMs: number;
  tokensIn: number;
  tokensOut: number;
  revalidationNotes: string[];
};

/** One component of a match score, with its weight, so the UI can show the sum. */
export type MatchComponent = {
  name: string;
  value: number;
  weight: number;
  contribution: number;
};

/** One ranked expert, with the reasons the ranking engine produced. */
export type RankedExpert = {
  expertId: string;
  name: string;
  headline: string;
  score: number;
  components: MatchComponent[];
  reasons: string[];
  warnings: string[];
  availableNow: boolean;
  pricePerMinuteMinor: number | null;
  currency: string | null;
  city: string | null;
  ratingAvg: number;
  ratingCount: number;
  matchedSkills: string[];
  missingSkills: string[];
};

export type MatchResult = {
  experts: RankedExpert[];
  considered: number;
  noSupply: boolean;
  /** True when the ranking engine was unreachable. The order is not personalised. */
  degraded: boolean;
  weights: Record<string, number>;
};

export type IntakeResult = {
  sessionId: string;
  intent: string;
  categoryKey: string | null;
  subcategoryKey: string | null;
  location: string | null;
  language: string;
  urgency: string;
  skillsRequired: string[];
  recommendedAction: string;
  /**
   * Structured clarifying questions, matching the web client's `lib/clarify.ts`
   * shape rather than the old flat string array. The loop needs the type and the
   * options to render choices; a bare question text can only be displayed.
   */
  clarifyingQuestions: ClarifyingQuestion[];
  aiSummary: string | null;
  confidence: number;
  safetyFlags: string[];
  /** `ai_assistant` or `human_expert`. Rendered, never hard-coded in the UI. */
  disclosure: string;
  observability: IntakeObservability;
  matching: MatchResult | null;
};

/**
 * A stable API error code, plus whatever the server attached to it.
 *
 * `escalation` is why this is a class rather than a code string. An emergency
 * arrives as a `422 EMERGENCY_DETECTED` with the local emergency numbers in
 * `error.details.escalation`, and the screen that has to render those numbers is
 * the screen that catches the error. Threading them through a second channel
 * would mean the one case that must work is the one with the most plumbing.
 */
export class IntakeError extends Error {
  constructor(
    readonly code: string,
    message: string,
    readonly escalation: IntakeEscalation | null = null,
  ) {
    super(message);
    this.name = 'IntakeError';
  }
}

const asRecord = (value: unknown): Record<string, unknown> =>
  typeof value === 'object' && value !== null ? (value as Record<string, unknown>) : {};

const asString = (value: unknown, fallback: string): string =>
  typeof value === 'string' ? value : fallback;

const asNullableString = (value: unknown): string | null =>
  typeof value === 'string' ? value : null;

const asNumber = (value: unknown, fallback: number): number =>
  typeof value === 'number' && Number.isFinite(value) ? value : fallback;

const asStringArray = (value: unknown): string[] =>
  Array.isArray(value) ? value.filter((entry): entry is string => typeof entry === 'string') : [];

const asBoolean = (value: unknown, fallback: boolean): boolean =>
  typeof value === 'boolean' ? value : fallback;

/** Null when the service sent no escalation, which is the normal case. */
export function parseEscalation(value: unknown): IntakeEscalation | null {
  if (typeof value !== 'object' || value === null) return null;
  const raw = value as Record<string, unknown>;

  const contacts = Array.isArray(raw['contacts'])
    ? raw['contacts'].map((contact) => {
        const entry = asRecord(contact);
        return {
          service: asString(entry['service'], ''),
          number: asString(entry['number'], ''),
        };
      })
    : [];

  return {
    detected: asBoolean(raw['detected'], false),
    message: asString(raw['message'], ''),
    contacts,
    // Defaults to false. Treating an unparseable escalation as "halted" would
    // block a legitimate consultation on a malformed field.
    flowHalted: asBoolean(raw['flow_halted'], false),
  };
}

function parseExpert(value: unknown): RankedExpert | null {
  const row = asRecord(value);
  const expertId = asString(row['expert_id'], '');
  // An expert with no id cannot be booked or keyed, so it is dropped rather
  // than rendered as an anonymous card.
  if (expertId.length === 0) return null;

  const components = Array.isArray(row['components'])
    ? row['components'].map((entry) => {
        const component = asRecord(entry);
        return {
          name: asString(component['name'], ''),
          value: asNumber(component['value'], 0),
          weight: asNumber(component['weight'], 0),
          contribution: asNumber(component['contribution'], 0),
        };
      })
    : [];

  return {
    expertId,
    name: asString(row['name'], 'Expert'),
    headline: asString(row['headline'], ''),
    score: asNumber(row['score'], 0),
    components,
    reasons: asStringArray(row['reasons']),
    warnings: asStringArray(row['warnings']),
    availableNow: asBoolean(row['available_now'], false),
    // `null`, not `0`. A rate of zero is free, and a missing rate is unknown;
    // rendering the first when the server sent the second is a pricing bug.
    pricePerMinuteMinor:
      typeof row['price_per_minute_minor'] === 'number'
        ? asNumber(row['price_per_minute_minor'], 0)
        : null,
    currency: asNullableString(row['currency']),
    city: asNullableString(row['city']),
    ratingAvg: asNumber(row['rating_avg'], 0),
    ratingCount: asNumber(row['rating_count'], 0),
    matchedSkills: asStringArray(row['matched_skills']),
    missingSkills: asStringArray(row['missing_skills']),
  };
}

export function parseMatch(value: unknown): MatchResult | null {
  if (typeof value !== 'object' || value === null) return null;
  const raw = value as Record<string, unknown>;
  if (!Array.isArray(raw['experts'])) return null;

  const weights = asRecord(raw['weights']);
  const parsedWeights: Record<string, number> = {};
  for (const [key, weight] of Object.entries(weights)) {
    if (typeof weight === 'number' && Number.isFinite(weight)) parsedWeights[key] = weight;
  }

  return {
    experts: raw['experts']
      .map(parseExpert)
      .filter((expert): expert is RankedExpert => expert !== null),
    considered: asNumber(raw['considered'], 0),
    noSupply: asBoolean(raw['no_supply'], false),
    degraded: asBoolean(raw['degraded'], false),
    weights: parsedWeights,
  };
}

/**
 * Turns a decoded response into a result.
 *
 * A parse that threw on a missing optional field would fail a whole request over
 * a label, which is exactly the failure the server already avoids by defaulting
 * `intent` to `unclassified`.
 */
export function parseIntakeResult(payload: unknown): IntakeResult {
  const raw = asRecord(payload);
  const observability = asRecord(raw['observability']);

  return {
    sessionId: asString(raw['session_id'], ''),
    intent: asString(raw['intent'], 'unclassified'),
    categoryKey: asNullableString(raw['category_key']),
    subcategoryKey: asNullableString(raw['subcategory_key']),
    location: asNullableString(raw['location']),
    language: asString(raw['language'], 'en'),
    urgency: asString(raw['urgency'], 'NORMAL'),
    skillsRequired: asStringArray(raw['skills_required']),
    recommendedAction: asString(raw['recommended_action'], 'AI_ANSWER'),
    clarifyingQuestions: parseClarifyingQuestions(raw['clarifying_questions']),
    aiSummary: asNullableString(raw['ai_summary']),
    confidence: asNumber(raw['confidence'], 0),
    safetyFlags: asStringArray(raw['safety_flags']),
    disclosure: asString(raw['disclosure'], 'ai_assistant'),
    observability: {
      model: asString(observability['model'], 'unknown'),
      promptVersion: asString(observability['prompt_version'], 'unknown'),
      latencyMs: asNumber(observability['latency_ms'], 0),
      tokensIn: asNumber(observability['tokens_in'], 0),
      tokensOut: asNumber(observability['tokens_out'], 0),
      revalidationNotes: asStringArray(observability['revalidation_notes']),
    },
    matching: parseMatch(raw['matching']),
  };
}

/**
 * Parses `GET /v1/experts` into the card shape.
 *
 * `identityVerified` and `responseRate` are derived rather than read: the search
 * query filters on `status = 'ACTIVE'`, `verification_status = 'VERIFIED'` and a
 * non-null `profile_published_at`, so every row it returns has passed both
 * checks by construction, and there is no unverified row for this to mislabel.
 *
 * The rates are normalised from percentages to fractions here, because the card
 * multiplies by 100 to print them. Skipping that conversion renders a 96%
 * response rate as 9600%, which looks like a design bug and is really a missing
 * division.
 */
export function parseExpertDirectory(payload: unknown): ExpertSeed[] {
  const data = asRecord(asRecord(payload)['data']);
  const rows = data['experts'];
  if (!Array.isArray(rows)) return [];

  return rows.flatMap((entry) => {
    const row = asRecord(entry);
    const id = asString(row['expert_id'], '');
    if (id.length === 0) return [];

    const currency = asString(row['currency'], 'INR') === 'SGD' ? 'SG' : 'IN';
    const price = asNumber(row['price_per_minute_minor'], 0);

    const skills = Array.isArray(row['skills'])
      ? row['skills'].flatMap((skillEntry) => {
          const key = asString(asRecord(skillEntry)['key'], '');
          return key.length > 0 ? [key] : [];
        })
      : [];

    return [
      {
        id,
        name: asString(row['name'], 'Expert'),
        headline: asString(row['headline'], ''),
        skills,
        languages: asStringArray(row['languages']),
        rating: asNumber(row['rating_avg'], 0),
        sessions: asNumber(row['completed_consultations'], 0),
        repeatRate: asNumber(row['repeat_customer_rate'], 0) / 100,
        availableNow: asBoolean(row['available_now'], false),
        identityVerified: true,
        responseRate: asNumber(row['response_rate'], 0) / 100,
        // Only the market the expert is priced in gets a number. The other is
        // left at zero rather than invented.
        rates: currency === 'SG' ? { IN: 0, SG: price } : { IN: price, SG: 0 },
      },
    ];
  });
}

/**
 * The expert directory, or `null` when it cannot be read.
 *
 * `null` rather than an empty list, so the caller can distinguish "the service
 * said nobody matches" from "the service did not answer" and fall back to the
 * seed only in the second case.
 */
export async function fetchExperts(limit = 5): Promise<ExpertSeed[] | null> {
  const params = new URLSearchParams({
    country_code: COUNTRY_CODE,
    available_now: 'true',
    limit: String(limit),
  });

  try {
    const response = await fetch(`${API_BASE_URL}/v1/experts?${params.toString()}`, {
      headers: { accept: 'application/json' },
    });
    if (!response.ok) return null;
    return parseExpertDirectory(await response.json());
  } catch {
    // The directory is decoration next to the ask box. Failing it must not fail
    // the screen, so the caller keeps the seed.
    return null;
  }
}

/** Pulls a stable code out of either error envelope the service can return. */
function errorCode(body: unknown, fallback: string): string {
  const detail = asRecord(asRecord(body)['detail']);
  if (typeof detail['code'] === 'string') return detail['code'];
  const error = asRecord(asRecord(body)['error']);
  if (typeof error['code'] === 'string') return error['code'];
  return fallback;
}

/** Pulls the emergency escalation out of `error.details`, wherever the body nests it. */
function errorEscalation(body: unknown): IntakeEscalation | null {
  const error = asRecord(asRecord(body)['error']);
  const details = asRecord(error['details']);
  const fromError = parseEscalation(details['escalation']);
  if (fromError !== null) return fromError;

  const detail = asRecord(asRecord(body)['detail']);
  return parseEscalation(detail['escalation']);
}

export async function requestIntake(text: string, locale: string): Promise<IntakeResult> {
  let response: Response;

  try {
    response = await fetch(`${API_BASE_URL}/v1/intake`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', accept: 'application/json' },
      body: JSON.stringify({ text, locale, country_code: COUNTRY_CODE }),
    });
  } catch {
    // A distinct code from a provider failure, because the fixes differ: this
    // one means "is the backend reachable at API_BASE_URL", the other means
    // "is the model provider up".
    throw new IntakeError('AI_PLATFORM_UNAVAILABLE', 'The intake service is not reachable.');
  }

  let body: unknown;
  try {
    body = await response.json();
  } catch {
    throw new IntakeError('INTERNAL_ERROR', 'The intake service returned an unreadable response.');
  }

  if (!response.ok) {
    throw new IntakeError(
      errorCode(body, 'UPSTREAM_PROVIDER_ERROR'),
      'The intake service could not classify this request.',
      // Carried on the error so the screen that catches it can render the
      // numbers. An emergency is the one failure that is not a dead end.
      errorEscalation(body),
    );
  }

  // Unwrapped here rather than in the parser, so `parseIntakeResult` stays a
  // pure function over the data object and the tests do not need the envelope.
  const envelope = asRecord(body);
  if (envelope['success'] === false) {
    throw new IntakeError(
      errorCode(body, 'UPSTREAM_PROVIDER_ERROR'),
      'The intake service reported a failure.',
      errorEscalation(body),
    );
  }

  return parseIntakeResult(envelope['data'] ?? body);
}
