import { NextRequest, NextResponse } from 'next/server';
import { devAuthEnabled } from '@/lib/dev-session';
import {
  loadProgress,
  saveStep,
  OnboardingApiError,
  ONBOARDING_STEPS,
  type OnboardingStep,
} from '@/lib/onboarding-api';

const NO_STORE = { 'cache-control': 'no-store, private' } as const;

/**
 * The expert application's current state, and the write that advances it.
 *
 * Two handlers, one route: `GET` is "where am I?", `POST` is "here is a step". They share a path
 * because they are two verbs on one resource — the applicant's own application — and splitting
 * them across routes would mean two places that both had to refuse when the seam is off.
 *
 * The applicant is the token. `POST /step` merges into what is already stored server-side, so a
 * caller cannot write into another application even by changing the request body.
 */
export async function GET() {
  if (!devAuthEnabled()) return disabled();

  try {
    return NextResponse.json(await loadProgress(), { status: 200, headers: NO_STORE });
  } catch (error) {
    return failure(error, 'progress');
  }
}

export async function POST(req: NextRequest) {
  if (!devAuthEnabled()) return disabled();

  let body: unknown;
  try {
    body = await req.json();
  } catch {
    // A malformed body is the client's bug, not a server error. 400 with the same envelope
    // shape as everything else, so the client has one error path rather than two.
    return NextResponse.json(
      { error: { code: 'BAD_REQUEST', message: 'The request body was not valid JSON.' } },
      { status: 400, headers: NO_STORE },
    );
  }

  const step = readStep(body);
  if (step === null) {
    // Rejected here as well as by Jackson's enum binding downstream. Doing it in both places is
    // deliberate: this message can list the steps the client is allowed to send, and Jackson's
    // cannot be localised.
    return NextResponse.json(
      {
        error: {
          code: 'VALIDATION_ERROR',
          message: `step must be one of ${ONBOARDING_STEPS.join(', ')}.`,
          details: { field: 'step', reason: `unknown step` },
        },
      },
      { status: 400, headers: NO_STORE },
    );
  }

  const data = readData(body);
  if (data === null) {
    return NextResponse.json(
      {
        error: {
          code: 'VALIDATION_ERROR',
          message: 'data must be an object.',
          details: { step, field: 'data', reason: 'data must be an object' },
        },
      },
      { status: 400, headers: NO_STORE },
    );
  }

  try {
    // The response is the whole progress, so the client re-renders from server state rather
    // than from an optimistic guess — a step the backend rejected must not look complete.
    return NextResponse.json(await saveStep(step, data), { status: 200, headers: NO_STORE });
  } catch (error) {
    return failure(error, 'save step');
  }
}

function readStep(body: unknown): OnboardingStep | null {
  if (typeof body !== 'object' || body === null) return null;
  const value = (body as { step?: unknown }).step;
  if (typeof value !== 'string') return null;
  return (ONBOARDING_STEPS as readonly string[]).includes(value)
    ? (value as OnboardingStep)
    : null;
}

function readData(body: unknown): Record<string, unknown> | null {
  if (typeof body !== 'object' || body === null) return null;
  const value = (body as { data?: unknown }).data;
  if (typeof value !== 'object' || value === null || Array.isArray(value)) return null;
  return value as Record<string, unknown>;
}

/** Not a 401 — the seam is off, not the caller. 404 keeps it from looking like a capability. */
function disabled() {
  return NextResponse.json({ error: { code: 'NOT_FOUND' } }, { status: 404, headers: NO_STORE });
}

function failure(error: unknown, action: string) {
  if (error instanceof OnboardingApiError) {
    return NextResponse.json(
      {
        error: {
          code: error.code,
          message: error.message,
          ...(error.messageKey ? { message_key: error.messageKey } : {}),
          // Forwarded so the form can mark the field the backend objected to.
          ...(Object.keys(error.details).length > 0 ? { details: error.details } : {}),
        },
      },
      { status: error.status, headers: NO_STORE },
    );
  }

  console.error(`onboarding ${action} failed`, error);
  return NextResponse.json(
    { error: { code: 'UPSTREAM_ERROR', message: 'The onboarding service failed.' } },
    { status: 502, headers: NO_STORE },
  );
}
