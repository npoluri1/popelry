import { NextResponse } from 'next/server';

import { fetchEstimate } from '@/lib/pricing';

/**
 * Cost-estimate proxy (E1).
 *
 * `GET /v1/pricing/estimate` is public on the backend, so this is a convenience
 * hop rather than a security boundary — the browser could call the backend
 * directly. It goes through the server anyway so the app has one origin, one
 * error shape and one place to add rate limiting when the estimator is wired to
 * the booking flow.
 *
 * It never computes a price. The number it returns is the number the backend
 * resolved, and the booking re-prices server-side regardless.
 */

export const dynamic = 'force-dynamic';

const MAX_MINUTES = 480;

export async function GET(request: Request): Promise<NextResponse> {
  const url = new URL(request.url);
  const expertId = (url.searchParams.get('expert_id') ?? '').trim();
  const rawMinutes = Number.parseInt(url.searchParams.get('minutes') ?? '30', 10);

  if (expertId.length === 0) {
    return NextResponse.json(
      { error: { code: 'VALIDATION_ERROR', message: 'expert_id is required.' } },
      { status: 400 },
    );
  }

  // Bounded to the same 8-hour ceiling the backend meters against. A negative or
  // absurd duration is a client bug, not a quote.
  const minutes =
    Number.isFinite(rawMinutes) && rawMinutes > 0 ? Math.min(rawMinutes, MAX_MINUTES) : 30;

  const estimate = await fetchEstimate(expertId, minutes);
  if (estimate === null) {
    return NextResponse.json(
      { error: { code: 'ESTIMATE_UNAVAILABLE', message: 'No estimate is available.' } },
      { status: 404 },
    );
  }

  return NextResponse.json({ estimate });
}
