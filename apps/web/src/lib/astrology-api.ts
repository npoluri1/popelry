/**
 * Astrology proxy plumbing — server-side only.
 *
 * The browser never calls the AI platform directly (same rule as intake: it is
 * an internal service). These routes sit in front of it so the horoscope,
 * kundli, matching and report endpoints work in both run modes — Docker-free
 * (`node scripts/dev.mjs` runs just the AI platform and this app) and the full
 * stack — because they resolve `AI_PLATFORM_URL` rather than assuming either.
 *
 * The endpoints themselves are deterministic arithmetic, not model calls, so
 * there is no provider key, no quota and no outage coupling on this path.
 */

export const AI_PLATFORM_URL = process.env.AI_PLATFORM_URL ?? 'http://localhost:8000';
export const AI_TIMEOUT_MS = 15_000;

const asRecord = (value: unknown): Record<string, unknown> =>
  typeof value === 'object' && value !== null ? (value as Record<string, unknown>) : {};

/** Forwards a request body to an AI-platform astrology endpoint. */
export async function forwardAstrology(
  path: string,
  body: unknown,
): Promise<{ status: number; payload: unknown }> {
  let upstream: Response;
  try {
    upstream = await fetch(`${AI_PLATFORM_URL}/internal/v1/astrology${path}`, {
      method: 'POST',
      headers: { 'content-type': 'application/json', accept: 'application/json' },
      body: JSON.stringify(body),
      signal: AbortSignal.timeout(AI_TIMEOUT_MS),
      cache: 'no-store',
    });
  } catch {
    return {
      status: 503,
      payload: {
        error: {
          code: 'ASTROLOGY_UNAVAILABLE',
          message: 'The astrology service is not reachable. Is the AI platform running?',
        },
      },
    };
  }
  let payload: unknown = null;
  try {
    payload = await upstream.json();
  } catch {
    payload = null;
  }
  // FastAPI errors arrive as {detail: {...}}; normalise to the platform envelope
  // so the client has one error shape across every service it talks to.
  if (!upstream.ok) {
    const detail = asRecord(payload)['detail'];
    if (typeof detail === 'object' && detail !== null) return { status: upstream.status, payload: { error: detail } };
    if (typeof detail === 'string') {
      return {
        status: upstream.status,
        payload: { error: { code: 'VALIDATION_ERROR', message: detail } },
      };
    }
    return {
      status: upstream.status,
      payload: { error: { code: 'UPSTREAM_PROVIDER_ERROR', message: 'Astrology request failed.' } },
    };
  }
  return { status: 200, payload };
}

/** Forwards a query string to the horoscope GET endpoint. */
export async function forwardHoroscopeQuery(query: string): Promise<{ status: number; payload: unknown }> {
  let upstream: Response;
  try {
    upstream = await fetch(
      `${AI_PLATFORM_URL}/internal/v1/astrology/horoscope${query ? `?${query}` : ''}`,
      {
        headers: { accept: 'application/json' },
        signal: AbortSignal.timeout(AI_TIMEOUT_MS),
        cache: 'no-store',
      },
    );
  } catch {
    return {
      status: 503,
      payload: {
        error: {
          code: 'ASTROLOGY_UNAVAILABLE',
          message: 'The astrology service is not reachable. Is the AI platform running?',
        },
      },
    };
  }
  let payload: unknown = null;
  try {
    payload = await upstream.json();
  } catch {
    payload = null;
  }
  if (!upstream.ok) {
    const detail = asRecord(asRecord(payload)['detail']);
    const message = typeof detail['message'] === 'string' ? (detail['message'] as string) : 'Horoscope request failed.';
    return {
      status: upstream.status,
      payload: { error: { code: typeof detail['code'] === 'string' ? (detail['code'] as string) : 'VALIDATION_ERROR', message } },
    };
  }
  return { status: 200, payload };
}
