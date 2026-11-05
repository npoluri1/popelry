import { NextResponse } from 'next/server';
import { devAuthEnabled } from '@/lib/dev-session';
import { requestExport, PrivacyApiError } from '@/lib/privacy-api';

/**
 * Serves the signed-in visitor's own data export.
 *
 * The identity comes from the server-side session, never from the request. The earlier
 * version read `x-user-id` off the request and forwarded it to the backend, which meant
 * any caller could name any user id and ask for their export — the header was never
 * checked against anything. It is gone, and there is now no parameter through which a
 * caller could express a target identity.
 */
export async function POST() {
  if (!devAuthEnabled()) {
    // Not a 401. The visitor is not who is missing here — the seam is not configured, so
    // there is no session to be unauthorised against. 404 keeps the route from looking
    // like a supported capability in an environment that has not opted in.
    return NextResponse.json({ error: { code: 'NOT_FOUND' } }, { status: 404 });
  }

  try {
    const result = await requestExport();

    // The dataset is per-person and changes whenever they do anything. Caching it would
    // hand one visitor another's data, or show a stale copy after an erasure.
    return NextResponse.json(result, {
      status: 200,
      headers: { 'cache-control': 'no-store, private' },
    });
  } catch (error) {
    return failureResponse(error, 'export');
  }
}

function failureResponse(error: unknown, action: string) {
  if (error instanceof PrivacyApiError) {
    return NextResponse.json(
      {
        error: {
          code: error.code,
          message: error.message,
          ...(error.messageKey ? { message_key: error.messageKey } : {}),
        },
      },
      { status: error.status, headers: { 'cache-control': 'no-store, private' } },
    );
  }

  // An unexpected throw here would otherwise surface as an HTML error page from Next.
  console.error(`privacy ${action} failed`, error);
  return NextResponse.json(
    { error: { code: 'UPSTREAM_ERROR', message: `The privacy ${action} service failed.` } },
    { status: 502, headers: { 'cache-control': 'no-store, private' } },
  );
}
