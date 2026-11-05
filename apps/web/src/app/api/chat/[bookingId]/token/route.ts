import { NextResponse } from 'next/server';

import { bookingSessionEnabled, mintSocketToken, realtimeSocketUrl } from '@/lib/booking-api';

/**
 * Hands the browser a short-lived token and the socket URL — Stage 6, item B4.
 *
 * This is the one place a token crosses into the browser, and it exists because
 * the alternative is worse: a socket cannot be opened server-side and streamed
 * into the browser without reimplementing the WebSocket protocol over HTTP. The
 * mitigations are the same ones the rest of the dev seam relies on —
 *
 * 1. it is off unless `POPELRY_DEV_AUTH=1` and `DEV_TOKEN_SECRET` is set, so it
 *    404s everywhere that has not opted in;
 * 2. the token is minted for the fixed demo fixture identity, not an arbitrary
 *    user, so it cannot be used to impersonate a real account;
 * 3. it is short-lived and re-minted per page load.
 *
 * When real sign-in lands, the session cookie replaces the mint and this route
 * stops existing. It is named `/token` rather than `/ws-token` because it is the
 * only credential this surface issues.
 */

export const dynamic = 'force-dynamic';

export async function GET(): Promise<NextResponse> {
  if (!(await bookingSessionEnabled())) {
    return NextResponse.json(
      { error: { code: 'DEV_BOOKING_DISABLED', message: 'Chat is not enabled.' } },
      { status: 404 },
    );
  }

  const wsUrl = realtimeSocketUrl();
  if (wsUrl === null) {
    // No gateway configured is a deployment fact, not an error the user caused.
    return NextResponse.json(
      {
        error: {
          code: 'REALTIME_NOT_CONFIGURED',
          message: 'Live chat is not configured; messages update on refresh.',
        },
      },
      { status: 503 },
    );
  }

  try {
    return NextResponse.json({ token: await mintSocketToken(), ws_url: wsUrl });
  } catch {
    return NextResponse.json(
      { error: { code: 'BACKEND_UNAVAILABLE', message: 'The chat service is not reachable.' } },
      { status: 503 },
    );
  }
}
