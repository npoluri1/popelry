import { NextResponse } from 'next/server';

import {
  BookingApiError,
  bookingSessionEnabled,
  listMessages,
  sendChatMessage,
} from '@/lib/booking-api';

/**
 * Chat message proxy — Stage 6, item B4.
 *
 * The browser never holds the bearer token, so it cannot call the backend's chat
 * endpoints directly; this route is the authenticated hop. It is deliberately
 * REST-only: the socket is opened from the browser with a short-lived token from
 * `/api/chat/{id}/token`, but the durable read and the durable write live here, so
 * a page that never opens a socket still works and a socket that drops still has a
 * fallback.
 *
 * Guarded by the same dev seam as booking — a 404, not a 403, because the endpoint
 * does not exist in an environment that has not opted in.
 */

export const dynamic = 'force-dynamic';

const disabled = () =>
  NextResponse.json(
    { error: { code: 'DEV_BOOKING_DISABLED', message: 'Chat is not enabled.' } },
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
    { error: { code: 'INTERNAL_ERROR', message: 'Chat could not be completed.' } },
    { status: 502 },
  );
};

export async function GET(
  _request: Request,
  { params }: { params: Promise<{ bookingId: string }> },
): Promise<NextResponse> {
  if (!(await bookingSessionEnabled())) return disabled();
  const { bookingId } = await params;
  if (typeof bookingId !== 'string' || bookingId.length === 0) {
    return NextResponse.json(
      { error: { code: 'VALIDATION_ERROR', message: 'A booking id is required.' } },
      { status: 400 },
    );
  }
  try {
    return NextResponse.json({ messages: await listMessages(bookingId) });
  } catch (cause) {
    return fail(cause);
  }
}

export async function POST(
  request: Request,
  { params }: { params: Promise<{ bookingId: string }> },
): Promise<NextResponse> {
  if (!(await bookingSessionEnabled())) return disabled();
  const { bookingId } = await params;

  let body: unknown;
  try {
    body = await request.json();
  } catch {
    return NextResponse.json(
      { error: { code: 'VALIDATION_ERROR', message: 'Request body must be JSON.' } },
      { status: 400 },
    );
  }

  const text =
    typeof body === 'object' && body !== null ? (body as Record<string, unknown>)['body'] : null;
  if (typeof text !== 'string' || text.trim().length === 0) {
    return NextResponse.json(
      { error: { code: 'VALIDATION_ERROR', message: 'body is required.' } },
      { status: 400 },
    );
  }

  try {
    return NextResponse.json(await sendChatMessage(bookingId, text.trim().slice(0, 4000)), {
      status: 201,
    });
  } catch (cause) {
    return fail(cause);
  }
}
