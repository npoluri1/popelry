import { adminToken, backendUrl, json, noSession } from '@/lib/admin-proxy';
import { proxyRefundDecision } from '@/lib/support';

/**
 * Server proxy for approving or rejecting a refund request.
 *
 * The approval posts a reversing ledger entry through the backend. The console
 * supplies only the request id, a boolean and a note; it never sends an amount,
 * so a compromised console cannot choose how much money moves.
 */
export const runtime = 'nodejs';

export async function POST(request: Request, { params }: { params: Promise<{ id: string }> }) {
  const token = await adminToken();
  if (!token) return noSession();
  const { id } = await params;
  const body = (await request.json()) as { approve: boolean; notes?: string };
  const { status, data } = await proxyRefundDecision(token, backendUrl(), id, body);
  return json(data, status);
}
