import { describe, expect, it, vi } from 'vitest';

import {
  HttpError,
  decideRefundRequest,
  fetchComplaints,
  fetchRefundRequests,
  fetchVerificationQueue,
  proxyComplaints,
  proxyRefundDecision,
  proxyResolveComplaint,
  resolveComplaint,
  type ComplaintRow,
  type RefundRequestView,
} from './support';

function complaint(): ComplaintRow {
  return {
    id: 'c1',
    booking_id: 'b1',
    reporter_id: 'u1',
    category: 'QUALITY',
    severity: 'MEDIUM',
    description: 'generic advice',
    status: 'OPEN',
    assigned_to: null,
    resolution: null,
    created_at: '2026-10-01T04:00:00Z',
    resolved_at: null,
  };
}

function refund(): RefundRequestView {
  return {
    id: 'r1',
    booking_id: 'b1',
    payment_id: 'p1',
    reason: 'SERVICE_DISPUTE',
    description: null,
    amount_minor: 2500,
    expert_reversal_minor: 2000,
    state: 'PENDING',
    eligibility: 'ELIGIBLE',
    decision_notes: null,
    refund_id: null,
    created_at: '2026-10-01T04:00:00Z',
    decided_at: null,
  };
}

function envelope<T>(data: T): string {
  return JSON.stringify({
    success: true,
    data,
    meta: { request_id: 'rid', timestamp: '2026-10-01T04:00:00Z' },
  });
}

describe('proxy helpers', () => {
  it('reads the complaints queue with the operator bearer token', async () => {
    const fetchImpl = vi.fn(async () => new Response(envelope([complaint()]), { status: 200 }));

    const { status, data } = await proxyComplaints('tok', 'http://localhost:8080', fetchImpl);

    expect(status).toBe(200);
    // The proxy forwards the backend envelope verbatim; the queue is its `data`.
    expect((data as { data: ComplaintRow[] }).data).toEqual([complaint()]);
    expect(fetchImpl).toHaveBeenCalledWith(
      'http://localhost:8080/v1/admin/complaints',
      expect.objectContaining({
        method: 'GET',
        headers: { Authorization: 'Bearer tok' },
        cache: 'no-store',
      }),
    );
  });

  it('posts a complaint resolution to the backend', async () => {
    const fetchImpl = vi.fn(async () => new Response(envelope(complaint()), { status: 200 }));

    await proxyResolveComplaint(
      'tok',
      'http://localhost:8080',
      'c1',
      { status: 'RESOLVED', resolution: 'coached' },
      fetchImpl,
    );

    expect(fetchImpl).toHaveBeenCalledWith(
      'http://localhost:8080/v1/admin/complaints/c1/resolve',
      expect.objectContaining({
        method: 'POST',
        headers: { Authorization: 'Bearer tok', 'Content-Type': 'application/json' },
        body: JSON.stringify({ status: 'RESOLVED', resolution: 'coached' }),
      }),
    );
  });

  it('sends only a boolean and a note for a refund decision, never an amount', async () => {
    const fetchImpl = vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
      void input;
      void init;
      return new Response(envelope(refund()), { status: 200 });
    });

    await proxyRefundDecision('tok', 'http://localhost:8080', 'r1', { approve: true }, fetchImpl);

    const call = fetchImpl.mock.calls[0]?.[1];
    expect(call?.body).toBe(JSON.stringify({ approve: true }));
    expect(String(call?.body)).not.toContain('amount');
  });

  it('forwards a backend refusal verbatim instead of throwing', async () => {
    const fetchImpl = vi.fn(
      async () => new Response(JSON.stringify({ success: false, error: { code: 'FORBIDDEN' } }), { status: 403 }),
    );

    const { status, data } = await proxyComplaints('tok', 'http://localhost:8080', fetchImpl);

    expect(status).toBe(403);
    expect(data).toEqual({ success: false, error: { code: 'FORBIDDEN' } });
  });
});

describe('operator fetches', () => {
  it('loads complaints, refunds and the verification queue from same-origin routes', async () => {
    const fetchImpl = vi.fn(async () => new Response(envelope([]), { status: 200 }));

    expect(await fetchComplaints(fetchImpl)).toEqual([]);
    expect(await fetchRefundRequests(fetchImpl)).toEqual([]);
    expect(await fetchVerificationQueue(fetchImpl)).toEqual([]);

    expect(fetchImpl).toHaveBeenCalledWith('/api/support/complaints', expect.anything());
    expect(fetchImpl).toHaveBeenCalledWith('/api/support/refunds', expect.anything());
    expect(fetchImpl).toHaveBeenCalledWith('/api/support/experts', expect.anything());
  });

  it('throws an HttpError carrying the backend code', async () => {
    const fetchImpl = vi.fn(
      async () =>
        new Response(JSON.stringify({ success: false, error: { code: 'NO_SESSION' } }), { status: 401 }),
    );

    await expect(fetchComplaints(fetchImpl)).rejects.toMatchObject({ status: 401, code: 'NO_SESSION' });
  });

  it('posts a resolution to the same-origin route', async () => {
    const fetchImpl = vi.fn(async () => new Response(envelope(complaint()), { status: 200 }));

    const result = await resolveComplaint('c1', { status: 'INVESTIGATING' }, fetchImpl);

    expect(result.id).toBe('c1');
    expect(fetchImpl).toHaveBeenCalledWith(
      '/api/support/complaints/c1/resolve',
      expect.objectContaining({ method: 'POST' }),
    );
  });

  it('posts a refund decision to the same-origin route', async () => {
    const fetchImpl = vi.fn(async () => new Response(envelope(refund()), { status: 200 }));

    const result = await decideRefundRequest('r1', { approve: false, notes: 'not eligible' }, fetchImpl);

    expect(result.state).toBe('PENDING');
    expect(fetchImpl).toHaveBeenCalledWith(
      '/api/support/refunds/r1/decision',
      expect.objectContaining({ method: 'POST' }),
    );
  });

  it('is an HttpError, not a crash, when the proxy returns no body', async () => {
    const fetchImpl = vi.fn(async () => new Response('Bad gateway', { status: 502 }));

    await expect(fetchRefundRequests(fetchImpl)).rejects.toBeInstanceOf(HttpError);
  });
});
