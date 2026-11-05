import { NextRequest, NextResponse } from 'next/server';
import { devAuthEnabled } from '@/lib/dev-session';
import { requestErasure, PrivacyApiError } from '@/lib/privacy-api';

/**
 * Anonymises the signed-in visitor's own account.
 *
 * Identity comes from the server-side session. The earlier version read `x-user-id`
 * from the request and forwarded it — an unauthenticated caller could have named any
 * user id and anonymised that account. The header was never validated, and the backend
 * ignored it in favour of the token subject, so the request would have failed anyway;
 * but the route advertised a capability it did not have. Gone.
 *
 * The `reason` is recorded on the audit row and never interpreted, so it is safe to
 * accept free text from the user — it is their own explanation of their own request.
 */
export async function POST(req: NextRequest) {
  if (!devAuthEnabled()) {
    // Not a 401 — see the export route. The seam is off, not the visitor.
    return NextResponse.json({ error: { code: 'NOT_FOUND' } }, { status: 404 });
  }

  // The body is optional, so a malformed one must not be fatal: a user pressing the
  // button should not get a parse error for sending nothing.
  let reason: string | undefined;
  try {
    const body = await req.json();
    if (body && typeof body === 'object' && typeof (body as { reason?: unknown }).reason === 'string') {
      reason = (body as { reason: string }).reason;
    }
  } catch {
    reason = undefined;
  }

  try {
    const result = await requestErasure(reason);

    // 200 with a body, not 204.
    //
    // A 204 must carry no body, and the old handler returned `{ status: 'SUCCESS' }` with
    // one — which browsers discard, leaving the UI unable to tell the user what happened.
    // It also reported a fixed 'SUCCESS' string rather than the backend's own answer.
    // The body below is the actual result, including whether this was a repeat request.
    return NextResponse.json(result, {
      status: 200,
      headers: { 'cache-control': 'no-store, private' },
    });
  } catch (error) {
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

    console.error('privacy erase failed', error);
    return NextResponse.json(
      { error: { code: 'UPSTREAM_ERROR', message: 'The privacy erasure service failed.' } },
      { status: 502, headers: { 'cache-control': 'no-store, private' } },
    );
  }
}
