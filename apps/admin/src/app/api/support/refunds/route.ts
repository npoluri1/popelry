import { adminToken, backendUrl, json, noSession } from '@/lib/admin-proxy';
import { proxyRefundRequests } from '@/lib/support';

/** Server proxy for the refund-request approval queue. */
export const runtime = 'nodejs';

export async function GET() {
  const token = await adminToken();
  if (!token) return noSession();
  const { status, data } = await proxyRefundRequests(token, backendUrl());
  return json(data, status);
}
