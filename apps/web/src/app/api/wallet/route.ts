import { NextResponse } from 'next/server';

import { BackendApiError, authedJson } from '@/lib/dev-session';

export const dynamic = 'force-dynamic';

/**
 * GET /api/wallet — balance and recent transactions in one response so the
 * wallet page does not serialise two round trips into its first paint.
 *
 * Both reads are the caller's own (the backend takes the subject from the JWT),
 * and an unauthenticated visitor gets 401, which the page renders as a
 * sign-in prompt rather than an error.
 */
export async function GET() {
  try {
    const [wallet, transactions] = await Promise.all([
      authedJson('/v1/wallet'),
      authedJson('/v1/wallet/transactions?limit=25'),
    ]);
    const unwrap = (payload: unknown): unknown =>
      (payload as { data?: unknown } | null)?.data ?? null;
    return NextResponse.json(
      { wallet: unwrap(wallet), transactions: unwrap(transactions) ?? [] },
      { status: 200, headers: { 'cache-control': 'no-store, private' } },
    );
  } catch (error) {
    if (error instanceof BackendApiError) {
      const code = error.code === 'DEV_AUTH_DISABLED' ? 'UNAUTHENTICATED' : error.code;
      const status = error.code === 'DEV_AUTH_DISABLED' ? 401 : error.status;
      return NextResponse.json(
        { error: { code, message: error.message, details: error.details } },
        { status, headers: { 'cache-control': 'no-store, private' } },
      );
    }
    return NextResponse.json(
      { error: { code: 'INTERNAL_ERROR', message: 'The wallet could not be read.' } },
      { status: 502 },
    );
  }
}
