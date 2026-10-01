import { adminToken, backendUrl, json, noSession } from '@/lib/admin-proxy';
import { proxyVerificationQueue } from '@/lib/support';

/** Server proxy for the expert verification queue. */
export const runtime = 'nodejs';

export async function GET() {
  const token = await adminToken();
  if (!token) return noSession();
  const { status, data } = await proxyVerificationQueue(token, backendUrl());
  return json(data, status);
}
