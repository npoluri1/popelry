/**
 * The expert-onboarding contract — client-safe.
 *
 * ## Why this is its own module
 *
 * `onboarding-api.ts` performs the authenticated backend calls, so it depends on
 * `dev-session.ts`, which reads cookies and is therefore server-only. `expert-signup.tsx` is a
 * Client Component and needs the step names and the progress shape — but it posts to our own
 * `/api/onboarding/*` route handlers, never to the backend directly, so it needs nothing from the
 * server module.
 *
 * Importing the types from `onboarding-api` therefore pulled `next/headers` into the browser bundle
 * and the build failed. The types live here instead, and `onboarding-api` re-exports them so server
 * callers keep one import site.
 *
 * Nothing in this module reads the environment or the request scope.
 */

import { BackendApiError } from './backend-error';

export const ONBOARDING_STEPS = ['PROFILE', 'CREDENTIALS', 'SERVICES', 'AVAILABILITY'] as const;

export type OnboardingStep = (typeof ONBOARDING_STEPS)[number];

/**
 * Field-level validation detail, when the backend rejected a step.
 *
 * `ErrorCode.VALIDATION_ERROR` puts `{ step, field, reason }` in `error.details`, which is what
 * lets the form mark the offending input instead of showing one banner at the top. The backend is
 * the authority on every rule — this only surfaces what it already decided.
 */
export interface FieldProblem {
  step: string | null;
  field: string | null;
  reason: string | null;
}

/**
 * Pulls the field-level problem out of a backend error, when it sent one.
 *
 * `ErrorCode.VALIDATION_ERROR` puts `{ step, field, reason }` in `error.details`, which is what
 * lets the form mark the offending input instead of showing one banner at the top. The backend is
 * the authority on every rule — this only surfaces what it already decided, and returns null for
 * any other error so the caller falls back to the message.
 */
export function problemFrom(error: unknown): FieldProblem | null {
  if (!(error instanceof BackendApiError)) return null;

  const { step, field, reason } = error.details;
  if (typeof field !== 'string' && typeof reason !== 'string') return null;

  return {
    step: typeof step === 'string' ? step : null,
    field: typeof field === 'string' ? field : null,
    reason: typeof reason === 'string' ? reason : (error.message || null),
  };
}

export interface OnboardingProgress {
  /** The step to resume at. Null once the funnel is done or submitted. */
  currentStep: OnboardingStep | null;
  completedSteps: OnboardingStep[];
  /** The merged payload of completed steps, so a resumed form is pre-filled. */
  data: Record<string, unknown>;
  submitted: boolean;
  expertId: string | null;
}