import { NextResponse } from 'next/server';
import { devAuthEnabled } from '@/lib/dev-session';
import { submitApplication, OnboardingApiError } from '@/lib/onboarding-api';

const NO_STORE = { 'cache-control': 'no-store, private' } as const;

/**
 * Submits the application for review.
 *
 * Idempotent on the server: a repeated submit returns the original result rather than creating a
 * second `experts` row, because a user who presses the button twice has not asked for two
 * applications. Nothing here decides whether the application is <em>complete</em> — that is the
 * backend's call on every request, and this handler does not second-guess it with its own copy of
 * the rules.
 */
export async function POST() {
  if (!devAuthEnabled()) {
    return NextResponse.json({ error: { code: 'NOT_FOUND' } }, { status: 404, headers: NO_STORE });
  }

  try {
    return NextResponse.json(await submitApplication(), { status: 200, headers: NO_STORE });
  } catch (error) {
    if (error instanceof OnboardingApiError) {
      return NextResponse.json(
        {
          error: {
            code: error.code,
            message: error.message,
            ...(error.messageKey ? { message_key: error.messageKey } : {}),
            ...(Object.keys(error.details).length > 0 ? { details: error.details } : {}),
          },
        },
        { status: error.status, headers: NO_STORE },
      );
    }

    console.error('onboarding submit failed', error);
    return NextResponse.json(
      { error: { code: 'UPSTREAM_ERROR', message: 'The onboarding service failed.' } },
      { status: 502, headers: NO_STORE },
    );
  }
}
