import { NextResponse } from 'next/server';

import { forwardAstrology } from '@/lib/astrology-api';

export const dynamic = 'force-dynamic';

/** POST /api/astrology/kundli — birth chart computation, proxied to the AI platform. */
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
  const { status, payload } = await forwardAstrology('/kundli', body);
  return NextResponse.json(payload, { status });
}
