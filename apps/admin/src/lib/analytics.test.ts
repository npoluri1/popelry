import { describe, expect, it, vi } from 'vitest';

import {
  HttpError,
  fetchOverview,
  proxyOverview,
  type AnalyticsOverview,
  type ApiEnvelope,
} from './analytics';

function envelope(): ApiEnvelope<AnalyticsOverview> {
  return {
    success: true,
    data: {
      generated_at: '2026-10-01T04:00:00Z',
      supply: {
        experts_total: 12,
        experts_active: 10,
        experts_available_now: 4,
        experts_verified: 8,
        experts_pending_verification: 2,
        by_country: [{ country_code: 'IN', total: 12, active: 10, available_now: 4 }],
      },
      demand: {
        requests_total: 3,
        requests_emergency: 0,
        requests_unclassified: 1,
        requests_with_safety_flags: 0,
        cost_total_minor: 9,
        latency_p50_ms: 240,
        latency_p95_ms: 415,
        by_action: [{ action: 'HUMAN_EXPERT', count: 2 }],
        by_country: [{ country_code: 'IN', count: 3 }],
        by_category: [{ category_key: 'AI_TECHNOLOGY', count: 2 }],
        trend_daily: [{ date: '2026-10-01', count: 3 }],
      },
      ops: {
        bookings_total: 3,
        bookings_active: 1,
        bookings_cancelled: 0,
        payments_captured: 0,
        payments_captured_minor: 0,
        payments_failed: 0,
        provider_events_queued: 0,
        complaints_open: 0,
        users_total: 14,
      },
    },
    meta: { request_id: 'rid', timestamp: '2026-10-01T04:00:00Z' },
  };
}

describe('proxyOverview', () => {
  it('calls the backend endpoint with the operator bearer token', async () => {
    const fetchImpl = vi.fn(
      async () => new Response(JSON.stringify(envelope()), { status: 200 }),
    );

    const { status, data } = await proxyOverview('tok-123', 'http://localhost:8080', fetchImpl);

    expect(status).toBe(200);
    expect(data).toEqual(envelope());
    expect(fetchImpl).toHaveBeenCalledWith(
      'http://localhost:8080/v1/admin/analytics/overview',
      expect.objectContaining({
        headers: { Authorization: 'Bearer tok-123' },
        cache: 'no-store',
      }),
    );
  });

  it('forwards a refusal status and body verbatim instead of throwing', async () => {
    const fetchImpl = vi.fn(
      async () =>
        new Response(JSON.stringify({ success: false, error: { code: 'FORBIDDEN' } }), {
          status: 403,
        }),
    );

    const { status, data } = await proxyOverview('tok', 'http://localhost:8080', fetchImpl);

    expect(status).toBe(403);
    expect(data).toEqual({ success: false, error: { code: 'FORBIDDEN' } });
  });
});

describe('fetchOverview', () => {
  it('returns the typed data when the proxy answers ok', async () => {
    const fetchImpl = vi.fn(
      async () => new Response(JSON.stringify(envelope()), { status: 200 }),
    );

    const overview = await fetchOverview(fetchImpl);

    expect(overview.supply.experts_total).toBe(12);
    expect(overview.demand.requests_total).toBe(3);
    expect(overview.ops.bookings_total).toBe(3);
    expect(fetchImpl).toHaveBeenCalledWith('/api/analytics/overview', expect.anything());
  });

  it('throws an HttpError carrying the status and the backend code', async () => {
    const fetchImpl = vi.fn(
      async () =>
        new Response(JSON.stringify({ success: false, error: { code: 'NO_SESSION' } }), {
          status: 401,
        }),
    );

    await expect(fetchOverview(fetchImpl)).rejects.toMatchObject({
      status: 401,
      code: 'NO_SESSION',
    });
  });

  it('maps a response with no error code to REQUEST_FAILED', async () => {
    const fetchImpl = vi.fn(async () => new Response('Bad gateway', { status: 502 }));

    await expect(fetchOverview(fetchImpl)).rejects.toMatchObject({
      status: 502,
      code: 'REQUEST_FAILED',
    });
  });

  it('refuses a 200 that carries no data', async () => {
    const fetchImpl = vi.fn(
      async () => new Response(JSON.stringify({ success: true }), { status: 200 }),
    );

    await expect(fetchOverview(fetchImpl)).rejects.toMatchObject({
      status: 200,
      code: 'EMPTY_RESPONSE',
    });
  });
});