import { NextResponse } from 'next/server';

import { BackendApiError, authedJson } from '@/lib/dev-session';

export const dynamic = 'force-dynamic';

/**
 * POST /api/wallet/topup — applies an idempotent top-up to the caller's wallet.
 *
 * The `client_reference` is generated **here**, server-side, from a per-intent
 * value the form supplies: the server mints the key that the backend's UNIQUE
 * constraint dedupes on, so a double-clicked submit button sends one reference
 * twice (credited once) rather than two references (credited twice).
 */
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
  const payload = typeof body === 'object' && body !== null ? (body as Record<string, unknown>) : {};
  const amount = payload['amount_minor'];
  const intentKey = typeof payload['intent_key'] === 'string' ? payload['intent_key'] : '';

  if (typeof amount !== 'number' || !Number.isFinite(amount)) {
    return NextResponse.json(
      { error: { code: 'VALIDATION_ERROR', message: 'amount_minor is required.' } },
      { status: 400 },
    );
  }
  if (intentKey.length < 8) {
    return NextResponse.json(
      {
        error: {
          code: 'VALIDATION_ERROR',
          message: 'intent_key is required so a retry cannot double-credit.',
        },
      },
      { status: 400 },
    );
  }

  try {
    const wallet = await authedJson('/v1/wallet/topup', {
      method: 'POST',
      body: { amount_minor: Math.trunc(amount), client_reference: `web-${intentKey}` },
    });
    return NextResponse.json(wallet, { status: 200 });
  } catch (error) {
    if (error instanceof BackendApiError) {
      return NextResponse.json(
        { error: { code: error.code, message: error.message, details: error.details } },
        { status: error.status },
      );
    }
    return NextResponse.json(
      { error: { code: 'INTERNAL_ERROR', message: 'The top-up could not be completed.' } },
      { status: 502 },
    );
  }
}
