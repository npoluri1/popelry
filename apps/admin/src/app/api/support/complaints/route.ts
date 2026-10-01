import { adminToken, backendUrl, json, noSession } from '@/lib/admin-proxy';
import { proxyComplaints } from '@/lib/support';

/** Server proxy for the complaints queue. The credential stays here. */
export const runtime = 'nodejs';

export async function GET() {
  const token = await adminToken();
  if (!token) return noSession();
  const { status, data } = await proxyComplaints(token, backendUrl());
  return json(data, status);
}
