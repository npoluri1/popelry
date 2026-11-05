import { NextResponse } from 'next/server';

import { BackendApiError, authedJson } from '@/lib/dev-session';

export const dynamic = 'force-dynamic';

const NO_STORE = { 'cache-control': 'no-store, private' } as const;

/**
 * Business signup funnel — `GET` resumes, `POST` saves (backend upserts one
 * application per user). The applicant is the token; the body never names an
 * identity, same as the expert funnel next door.
 *
 * Unlike the expert routes there is no dev-seam gate: a real session makes this
 * work anywhere, and without one the error is an honest 401 the sign-in page
 * knows how to show.
 */
export async function GET() {
  try {
    const application = await authedJson('/v1/onboarding/business');
    return NextResponse.json(application, { status: 200, headers: NO_STORE });
  } catch (error) {
    return failure(error);
  }
}

export async function POST(request: Request) {
  let body: unknown;
  try {
    body = await request.json();
  } catch {
    return NextResponse.json(
      { error: { code: 'VALIDATION_ERROR', message: 'Request body must be JSON.' } },
      { status: 400, headers: NO_STORE },
    );
  }
  try {
    const application = await authedJson('/v1/onboarding/business', {
      method: 'POST',
      body,
    });
    return NextResponse.json(application, { status: 200, headers: NO_STORE });
  } catch (error) {
    return failure(error);
  }
}

function failure(error: unknown): NextResponse {
  if (error instanceof BackendApiError) {
    const code = error.code === 'DEV_AUTH_DISABLED' ? 'UNAUTHENTICATED' : error.code;
    const status = error.code === 'DEV_AUTH_DISABLED' ? 401 : error.status;
    return NextResponse.json(
      { error: { code, message: error.message, details: error.details } },
      { status, headers: NO_STORE },
    );
  }
  return NextResponse.json(
    { error: { code: 'INTERNAL_ERROR', message: 'The application could not be saved.' } },
    { status: 502, headers: NO_STORE },
  );
}
