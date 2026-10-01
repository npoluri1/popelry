import { adminToken, backendUrl, json, noSession } from '@/lib/admin-proxy';
import { proxyResolveComplaint } from '@/lib/support';

/** Server proxy for recording a complaint resolution. */
export const runtime = 'nodejs';

export async function POST(request: Request, { params }: { params: Promise<{ id: string }> }) {
  const token = await adminToken();
  if (!token) return noSession();
  const { id } = await params;
  const body = (await request.json()) as { status: string; resolution?: string };
  const { status, data } = await proxyResolveComplaint(token, backendUrl(), id, body);
  return json(data, status);
}
