import { describe, expect, it } from 'vitest';

import {
  parseIntakeResult,
  parseEscalation,
  parseExpertDirectory,
  parseMatch,
} from './api';

/**
 * The parsing tests are the contract test for this client.
 *
 * They are written from the *server's* response shape, so a change to the intake
 * contract that is not reflected here shows up as a failing test rather than as
 * a null field in a component after a release — and they run without an
 * emulator, which is the only reason they run at all on a build machine.
 *
 * The shape is the Java backend's `IntakeView`. The two differences from the AI
 * platform's classification — `safety_flags` instead of a `safety` object, and a
 * `matching` block carrying the ranked experts — are the reason this client now
 * talks to the backend: an emergency is a 422, and everything else comes back
 * with an expert list attached.
 */
function basePayload(): Record<string, unknown> {
  return {
    session_id: '8f5c1f9e-0000-4000-8000-000000000001',
    intent: 'auto_troubleshooting',
    category_key: 'AUTO',
    subcategory_key: 'CAR_SERVICE',
    location: 'Bengaluru',
    language: 'en',
    urgency: 'NORMAL',
    skills_required: ['car_maintenance'],
    recommended_action: 'HUMAN_EXPERT',
    clarifying_questions: [{ q: 'Petrol or electric?', type: 'SINGLE_CHOICE', options: [] }],
    ai_summary: 'Engine noise reported.',
    confidence: 0.82,
    safety_flags: [],
    disclosure: 'ai_assistant',
    observability: {
      model: 'mock-1',
      prompt_version: 'intake.v1',
      latency_ms: 12,
      tokens_in: 30,
      tokens_out: 60,
      revalidation_notes: [],
    },
    matching: {
      considered: 4,
      no_supply: false,
      degraded: false,
      weights: { skill_fit: 0.35, trust: 0.25, availability: 0.15, language: 0.15, price: 0.1 },
      experts: [
        {
          expert_id: 'e-1',
          name: 'Suresh Kumar',
          headline: 'Licensed electrician',
          score: 85.83,
          components: [{ name: 'skill_fit', value: 1, weight: 0.35, contribution: 0.35 }],
          reasons: ['covers all 1 skills needed', 'available right now'],
          warnings: [],
          available_now: true,
          price_per_minute_minor: 900,
          currency: 'INR',
          city: 'Bengaluru',
          rating_avg: 4.7,
          rating_count: 512,
          matched_skills: ['electrical'],
          missing_skills: [],
        },
      ],
    },
  };
}

describe('parseIntakeResult', () => {
  it('parses a full payload', () => {
    const result = parseIntakeResult(basePayload());

    expect(result.intent).toBe('auto_troubleshooting');
    expect(result.categoryKey).toBe('AUTO');
    expect(result.recommendedAction).toBe('HUMAN_EXPERT');
    expect(result.confidence).toBeCloseTo(0.82);
    expect(result.skillsRequired).toEqual(['car_maintenance']);
    expect(result.clarifyingQuestions).toEqual([
      { q: 'Petrol or electric?', type: 'SINGLE_CHOICE', options: [] },
    ]);
    expect(result.disclosure).toBe('ai_assistant');
    expect(result.observability.model).toBe('mock-1');
    expect(result.observability.latencyMs).toBe(12);
    expect(result.safetyFlags).toEqual([]);
  });

  it('parses the ranked experts with their reasons', () => {
    const match = parseIntakeResult(basePayload()).matching;

    expect(match).not.toBeNull();
    expect(match?.considered).toBe(4);
    expect(match?.degraded).toBe(false);
    expect(match?.weights['skill_fit']).toBeCloseTo(0.35);
    expect(match?.experts).toHaveLength(1);
    expect(match?.experts[0]).toMatchObject({
      expertId: 'e-1',
      name: 'Suresh Kumar',
      score: 85.83,
      availableNow: true,
      pricePerMinuteMinor: 900,
      currency: 'INR',
      ratingAvg: 4.7,
      ratingCount: 512,
      matchedSkills: ['electrical'],
    });
    // The explanation is the point of the ranked list, so it is asserted.
    expect(match?.experts[0]?.reasons).toEqual([
      'covers all 1 skills needed',
      'available right now',
    ]);
  });

  it('keeps a missing rate null rather than reading it as free', () => {
    // Zero is a price. Absent is not a price, and rendering the first when the
    // server sent the second is a pricing bug, not a display bug.
    const payload = basePayload();
    const matching = payload['matching'] as { experts: Record<string, unknown>[] };
    delete matching.experts[0]?.['price_per_minute_minor'];

    expect(parseIntakeResult(payload).matching?.experts[0]?.pricePerMinuteMinor).toBeNull();
  });

  it('drops an expert with no id instead of rendering an anonymous card', () => {
    const payload = basePayload();
    const matching = payload['matching'] as { experts: unknown[] };
    matching.experts = [{ name: 'Ghost', score: 50 }];

    expect(parseIntakeResult(payload).matching?.experts).toEqual([]);
  });

  it('treats a missing matching block as no match rather than an empty one', () => {
    // `null` and `{ experts: [] }` mean different things: no ranking happened,
    // versus ranking happened and returned nobody. The UI words them differently.
    const payload = basePayload();
    delete payload['matching'];

    expect(parseIntakeResult(payload).matching).toBeNull();
    expect(parseMatch(undefined)).toBeNull();
    expect(parseMatch({ considered: 0 })).toBeNull();
  });

  it('does not fail the parse when intent is omitted', () => {
    // The server defaults this rather than requiring it, for the same reason: a
    // whole intake must not be lost over a label.
    const payload = basePayload();
    delete payload['intent'];
    expect(parseIntakeResult(payload).intent).toBe('unclassified');
  });

  it('carries a null category through rather than stringifying it', () => {
    // The revalidator sets this to null when the model invented a key. A UI
    // rendering the string "null" would show a hallucination as data.
    const payload = basePayload();
    payload['category_key'] = null;
    expect(parseIntakeResult(payload).categoryKey).toBeNull();
  });

  it('survives a completely wrong payload shape', () => {
    // A proxy or an error page returning HTML must not throw inside a render.
    expect(parseIntakeResult('not-an-object').intent).toBe('unclassified');
    expect(parseIntakeResult(null).urgency).toBe('NORMAL');
    expect(parseIntakeResult({}).observability.model).toBe('unknown');
    expect(parseIntakeResult({}).matching).toBeNull();
  });

  it('drops clarifying questions with no text', () => {
    const payload = basePayload();
    payload['clarifying_questions'] = [
      { q: 'Which city?', type: 'FREE_TEXT' },
      { type: 'FREE_TEXT' },
      'not-an-object',
    ];
    expect(parseIntakeResult(payload).clarifyingQuestions).toEqual([
      { q: 'Which city?', type: 'FREE_TEXT', options: [] },
    ]);
  });
});

describe('parseEscalation', () => {
  it('returns null when there is no escalation', () => {
    expect(parseEscalation(null)).toBeNull();
    expect(parseEscalation(undefined)).toBeNull();
  });

  it('does not halt the flow on a malformed escalation block', () => {
    // Failing open is deliberate: refusing a legitimate consultation because a
    // field had the wrong type is worse than not showing a banner that the
    // safety pipeline did not actually raise.
    expect(parseEscalation('yes')?.flowHalted ?? false).toBe(false);
    expect(parseEscalation({ flow_halted: 'true' })?.flowHalted).toBe(false);
  });

  it('parses a real emergency escalation', () => {
    const escalation = parseEscalation({
      detected: true,
      country_code: 'IN',
      contacts: [
        { service: 'Fire service', number: '101' },
        { service: 'Ambulance', number: '108' },
      ],
      message: 'This looks like an emergency.',
      flow_halted: true,
    });

    expect(escalation?.flowHalted).toBe(true);
    expect(escalation?.contacts).toHaveLength(2);
    expect(escalation?.contacts[0]).toEqual({ service: 'Fire service', number: '101' });
  });
});

describe('parseExpertDirectory', () => {
  const row = {
    expert_id: 'e-9',
    name: 'Aarav Menon',
    headline: 'Applied AI and LLM systems',
    skills: [{ skill_id: 's-1', key: 'llm_agents', name: 'LLM agents', proficiency_level: 5 }],
    languages: ['en', 'hi', 'te'],
    currency: 'INR',
    price_per_minute_minor: 2000,
    rating_avg: 4.9,
    response_rate: 96,
    repeat_customer_rate: 71,
    completed_consultations: 388,
    available_now: true,
    trust_score: 95.88,
  };

  it('maps a search row onto the card shape', () => {
    const experts = parseExpertDirectory({ success: true, data: { experts: [row] } });

    expect(experts).toHaveLength(1);
    expect(experts[0]).toMatchObject({
      id: 'e-9',
      name: 'Aarav Menon',
      skills: ['llm_agents'],
      languages: ['en', 'hi', 'te'],
      rating: 4.9,
      sessions: 388,
      availableNow: true,
      identityVerified: true,
      rates: { IN: 2000, SG: 0 },
    });
  });

  it('normalises percentage rates to fractions', () => {
    // The backend sends 96 and 71. The card prints `rate * 100` percent, so
    // without this division a 96% response rate renders as 9600%.
    const [expert] = parseExpertDirectory({ success: true, data: { experts: [row] } });

    expect(expert?.responseRate).toBeCloseTo(0.96);
    expect(expert?.repeatRate).toBeCloseTo(0.71);
    expect(expert?.responseRate).toBeLessThanOrEqual(1);
  });

  it('prices in the market the backend reported', () => {
    const [expert] = parseExpertDirectory({
      success: true,
      data: { experts: [{ ...row, currency: 'SGD', price_per_minute_minor: 50 }] },
    });

    expect(expert?.rates.SG).toBe(50);
    expect(expert?.rates.IN).toBe(0);
  });

  it('returns nothing for a body that is not the expected envelope', () => {
    expect(parseExpertDirectory(null)).toEqual([]);
    expect(parseExpertDirectory({ data: { experts: 'nope' } })).toEqual([]);
    expect(parseExpertDirectory({ data: { experts: [{ name: 'Ghost' }] } })).toEqual([]);
  });
});
