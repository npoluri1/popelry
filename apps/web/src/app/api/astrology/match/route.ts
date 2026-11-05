import { NextResponse } from 'next/server';

import { forwardAstrology } from '@/lib/astrology-api';

export const dynamic = 'force-dynamic';

/** POST /api/astrology/match — 36-point guna milan, proxied to the AI platform. */
export async function POST(request: Request) {
  let body: unknown;
  try {
    body = await request.json();
  } catch {
    return NextResponse.json(
      { error: { code: 'VALIDATION_ERROR', message: 'Request body must be JSON.' } },
      { status: 400 },
    );
  }
  const { status, payload } = await forwardAstrology('/match', body);
  return NextResponse.json(payload, { status });
}
