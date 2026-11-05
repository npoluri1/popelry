import { NextResponse } from 'next/server';

import {
  BookingApiError,
  bookingSessionEnabled,
  createBooking,
  listMyBookings,
} from '@/lib/booking-api';

/**
 * Booking proxy.
 *
 * The browser never holds a bearer token and never calls the backend directly — the
 * same rule the intake proxy follows, and the same one the AI platform's
 * internal-only binding depends on. The customer session is minted here, on the
 * server, and stays here.
 *
 * Every handler 404s when the local booking seam is off. A 404 rather than a 403:
 * the endpoints do not exist in an environment that has not opted in, and saying
 * so is more honest than advertising a feature that will not work.
 *
 * Deliberately locale-less: the API surface must not fork per language.
 */

export const dynamic = 'force-dynamic';

const disabled = () =>
  NextResponse.json(
    { error: { code: 'DEV_BOOKING_DISABLED', message: 'Booking is not enabled.' } },
    { status: 404 },
  );

const fail = (cause: unknown): NextResponse => {
  if (cause instanceof BookingApiError) {
    return NextResponse.json(
      { error: { code: cause.code, message: cause.message } },
      { status: cause.status },
    );
  }
  return NextResponse.json(
    { error: { code: 'INTERNAL_ERROR', message: 'Booking could not be completed.' } },
    { status: 502 },
  );
};

const CONSULTATION_TYPES = new Set(['CHAT', 'AUDIO', 'VIDEO']);

export async function GET(): Promise<NextResponse> {
  if (!(await bookingSessionEnabled())) return disabled();
  try {
    return NextResponse.json({ bookings: await listMyBookings() });
  } catch (cause) {
    return fail(cause);
  }
}

export async function POST(request: Request): Promise<NextResponse> {
  if (!(await bookingSessionEnabled())) return disabled();

  let body: unknown;
  try {
    body = await request.json();
  } catch {
    return NextResponse.json(
      { error: { code: 'VALIDATION_ERROR', message: 'Request body must be JSON.' } },
      { status: 400 },
    );
  }

  const payload = typeof body === 'object' && body !== null ? (body as Record<string, unknown>) : {};
  const expertId = payload['expert_id'];
  const consultationType = payload['consultation_type'];
  const problemDescription = payload['problem_description'];

  if (typeof expertId !== 'string' || expertId.length === 0) {
    return NextResponse.json(
      { error: { code: 'VALIDATION_ERROR', message: 'expert_id is required.' } },
      { status: 400 },
    );
  }

  // Only the three on-demand types. A scheduled consultation needs a start that is
  // inside the expert's published availability, and choosing one belongs with the
  // availability picker rather than with a free-text field here.
  const type =
    typeof consultationType === 'string' && CONSULTATION_TYPES.has(consultationType.toUpperCase())
      ? consultationType.toUpperCase()
      : 'CHAT';

  try {
    const booking = await createBooking({
      expertId,
      consultationType: type,
      problemDescription:
        typeof problemDescription === 'string' && problemDescription.trim().length > 0
          ? problemDescription.trim().slice(0, 2000)
          : undefined,
    });
    return NextResponse.json({ booking }, { status: 201 });
  } catch (cause) {
    return fail(cause);
  }
}
