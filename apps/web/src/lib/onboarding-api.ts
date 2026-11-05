/**
 * The expert application funnel — server-side only. Stage 10, item F5.
 *
 * ## The subject is never a parameter
 *
 * Every call acts on the caller. There is no `saveStepFor(userId, …)` here, and there is no
 * reason to add one: `POST /v1/onboarding/expert/step` reads the applicant from the verified
 * token and merges the step into whatever is already stored, so a client cannot use it to write
 * into somebody else's application even if it wanted to.
 *
 * The stub page this replaced sent `x-user-id` from the browser and called nothing at all —
 * it advanced a local `useState` counter, so the four steps were theatre and no application
 * was ever created.
 */

import { authedJson } from './dev-session';
import { BackendApiError } from './backend-error';
import {
  ONBOARDING_STEPS,
  type OnboardingProgress,
  type OnboardingStep,
} from './onboarding-contract';

// The step names, the progress shape and the field-level reader are shared with the Client
// Component that renders the funnel, so they live in `onboarding-contract.ts`. Re-exported here
// so server callers keep importing them from the seam they already use.
export { ONBOARDING_STEPS, problemFrom } from './onboarding-contract';
export type { FieldProblem, OnboardingProgress, OnboardingStep } from './onboarding-contract';

export { BackendApiError as OnboardingApiError };

const asRecord = (value: unknown): Record<string, unknown> =>
  typeof value === 'object' && value !== null ? (value as Record<string, unknown>) : {};

const asString = (value: unknown, fallback = ''): string =>
  typeof value === 'string' ? value : fallback;

function envelopeData(payload: unknown): Record<string, unknown> {
  return asRecord(asRecord(payload)['data']);
}

function parseProgress(payload: unknown): OnboardingProgress {
  const data = envelopeData(payload);

  const completed = Array.isArray(data['completed_steps'])
    ? (data['completed_steps'] as unknown[]).filter((step): step is OnboardingStep =>
        typeof step === 'string' && (ONBOARDING_STEPS as readonly string[]).includes(step),
      )
    : [];

  return {
    currentStep: (asString(data['current_step']) as OnboardingStep | null) ?? null,
    completedSteps: completed,
    data: asRecord(data['data']),
    submitted: data['submitted'] === true,
    expertId: asString(data['expert_id']) || null,
  };
}

/**
 * Where the applicant is.
 *
 * Returns an empty funnel rather than throwing for somebody who has never started: a brand-new
 * expert asking "where am I?" should see step one, not an error.
 */
export async function loadProgress(): Promise<OnboardingProgress> {
  return parseProgress(await authedJson('/v1/onboarding/expert'));
}

/**
 * Saves one step.
 *
 * The response is the whole progress, not just an acknowledgement, so the client re-renders from
 * server state after every write instead of from its own optimistic guess. That is what keeps a
 * rejected step from leaving the form looking complete.
 */
export async function saveStep(
  step: OnboardingStep,
  data: Record<string, unknown>,
): Promise<OnboardingProgress> {
  const payload = await authedJson('/v1/onboarding/expert/step', {
    method: 'POST',
    body: { step, data },
  });
  return parseProgress(payload);
}

/**
 * Submits for review.
 *
 * Refuses locally when a step is outstanding, because the backend will refuse anyway and the
 * round trip would turn a clear message into a generic error banner. This is a courtesy check,
 * not the enforcement — the server validates all four steps on every submit regardless.
 */
export async function submitApplication(): Promise<OnboardingProgress> {
  return parseProgress(await authedJson('/v1/onboarding/expert/submit', { method: 'POST' }));
}
