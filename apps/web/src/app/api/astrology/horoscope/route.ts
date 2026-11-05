import { NextResponse } from 'next/server';

import { forwardHoroscopeQuery } from '@/lib/astrology-api';

export const dynamic = 'force-dynamic';

/** GET /api/astrology/horoscope?sign=&period=&on= — proxied to the AI platform. */
export async function GET(request: Request) {
  const url = new URL(request.url);
  const { status, payload } = await forwardHoroscopeQuery(url.searchParams.toString());
  return NextResponse.json(payload, { status });
}
