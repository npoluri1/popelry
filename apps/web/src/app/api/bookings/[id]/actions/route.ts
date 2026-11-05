import { NextResponse } from 'next/server';

import {
  applyBookingAction,
  BookingApiError,
  bookingSessionEnabled,
  payBooking,
} from '@/lib/booking-api';

/**
 * One endpoint for the customer-reachable booking actions.
 *
 * `pay` is the Stage 5 half — create the payment and capture it — and the rest are
 * Stage 4 transitions. They share a route because they share a caller, a guard and
 * a response shape, and because the alternative (four nearly identical files) is
 * four places for the dev-seam guard to be forgotten in.
 *
 * The action is a verb, never a target state. `POST { "state": "COMPLETED" }` would
 * let a client assert a lifecycle; `POST { "action": "complete" }` asks the server
 * to move it, and the server answers with what actually happened.
 */

export const dynamic = 'force-dynamic';

const CUSTOMER_ACTIONS = new Set(['start', 'complete', 'cancel']);

const disabled = () =>
  NextResponse.json(
    { error: { code: 'DEV_BOOKING_DISABLED', message: 'Booking is not enabled.' } },
    { status: 404 },
  );

const badRequest = (message: string) =>
  NextResponse.json({ error: { code: 'VALIDATION_ERROR', message } }, { status: 400 });

const fail = (cause: unknown): NextResponse => {
  if (cause instanceof BookingApiError) {
    return NextResponse.json(
      { error: { code: cause.code, message: cause.message } },
      { status: cause.status },
    );
  }
  return NextResponse.json(
    { error: { code: 'INTERNAL_ERROR', message: 'The booking action failed.' } },
    { status: 502 },
  );
};

export async function POST(
  request: Request,
  { params }: { params: Promise<{ id: string }> },
): Promise<NextResponse> {
  if (!(await bookingSessionEnabled())) return disabled();

  const { id } = await params;
  if (typeof id !== 'string' || id.length === 0) return badRequest('A booking id is required.');

  let body: unknown;
  try {
    body = await request.json();
  } catch {
    return badRequest('Request body must be JSON.');
  }

  const action =
    typeof body === 'object' && body !== null ? (body as Record<string, unknown>)['action'] : null;
  if (typeof action !== 'string' || action.length === 0) {
    return badRequest('action is required.');
  }

  try {
    if (action === 'pay') {
      return NextResponse.json({ booking: await payBooking(id) });
    }
    if (!CUSTOMER_ACTIONS.has(action)) {
      return badRequest(`Unknown action: ${action}`);
    }
    return NextResponse.json({
      booking: await applyBookingAction(id, action as 'start' | 'complete' | 'cancel'),
    });
  } catch (cause) {
    return fail(cause);
  }
}
