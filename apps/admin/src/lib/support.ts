/**
 * Typed access to the support surfaces — Stage 8, item D7.
 *
 * Same two-layer shape as `lib/analytics.ts`, and for the same reason: the
 * backend credential lives on the server (the console's proxy routes), and the
 * browser only ever reads a same-origin route that carries no token. Each
 * function therefore has a `proxy*` server half and a `fetch*` client half.
 *
 * Three queues, three staff endpoints:
 *   - complaints            GET/POST  /v1/admin/complaints
 *   - refund requests       GET/POST  /v1/admin/refund-requests
 *   - expert verification   GET       /v1/admin/experts/pending-verification
 *
 * Field names are the backend's snake_case contract, kept verbatim so a change
 * shows up as a type error rather than a silent drift.
 */

import type { ApiEnvelope } from './analytics';
import { HttpError } from './analytics';

export { HttpError };

type FetchLike = (input: RequestInfo | URL, init?: RequestInit) => Promise<Response>;
const defaultFetchImpl: FetchLike = (input, init) => globalThis.fetch(input, init);

// ------------------------------------------------------------------- types

export type ComplaintRow = {
  id: string;
  booking_id: string | null;
  reporter_id: string;
  category: string;
  severity: 'LOW' | 'MEDIUM' | 'HIGH' | 'CRITICAL';
  description: string;
  status: string;
  assigned_to: string | null;
  resolution: string | null;
  created_at: string | null;
  resolved_at: string | null;
};

export type RefundRequestView = {
  id: string;
  booking_id: string;
  payment_id: string;
  reason: string;
  description: string | null;
  amount_minor: number;
  expert_reversal_minor: number;
  state: 'PENDING' | 'APPROVED' | 'REJECTED' | 'WITHDRAWN';
  eligibility: 'ELIGIBLE' | 'NOT_ELIGIBLE';
  decision_notes: string | null;
  refund_id: string | null;
  created_at: string | null;
  decided_at: string | null;
};

export type VerificationQueueItem = {
  verification_id: string;
  expert_id: string;
  verification_type: string;
  status: string;
  claimed_by: string | null;
  created_at: string | null;
  country_code: string | null;
};

type Envelope<T> = Partial<ApiEnvelope<T>> & { error?: { code?: string } };

async function readEnvelope<T>(res: Response): Promise<T> {
  let body: Envelope<T> | null = null;
  try {
    body = (await res.json()) as Envelope<T>;
  } catch {
    body = null;
  }
  if (!res.ok) {
    throw new HttpError(res.status, body?.error?.code ?? 'REQUEST_FAILED');
  }
  if (!body?.data) {
    throw new HttpError(res.status, 'EMPTY_RESPONSE');
  }
  return body.data;
}

async function proxyJson(
  token: string,
  url: string,
  init: RequestInit,
  fetchImpl: FetchLike,
): Promise<{ status: number; data: unknown }> {
  const res = await fetchImpl(url, {
    ...init,
    headers: { Authorization: `Bearer ${token}`, ...(init.headers ?? {}) },
    cache: 'no-store',
  });
  const data: unknown = await res.json();
  return { status: res.status, data };
}

// --------------------------------------------------------- complaints (server)

export const COMPLAINTS_PATH = '/api/support/complaints';

export function proxyComplaints(
  token: string,
  backendUrl: string,
  fetchImpl: FetchLike = defaultFetchImpl,
) {
  return proxyJson(token, `${backendUrl}/v1/admin/complaints`, { method: 'GET' }, fetchImpl);
}

export function proxyResolveComplaint(
  token: string,
  backendUrl: string,
  id: string,
  body: { status: string; resolution?: string },
  fetchImpl: FetchLike = defaultFetchImpl,
) {
  return proxyJson(
    token,
    `${backendUrl}/v1/admin/complaints/${id}/resolve`,
    {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(body),
    },
    fetchImpl,
  );
}

// --------------------------------------------------------- refunds (server)

export const REFUNDS_PATH = '/api/support/refunds';

export function proxyRefundRequests(
  token: string,
  backendUrl: string,
  fetchImpl: FetchLike = defaultFetchImpl,
) {
  return proxyJson(token, `${backendUrl}/v1/admin/refund-requests`, { method: 'GET' }, fetchImpl);
}

export function proxyRefundDecision(
  token: string,
  backendUrl: string,
  id: string,
  body: { approve: boolean; notes?: string },
  fetchImpl: FetchLike = defaultFetchImpl,
) {
  return proxyJson(
    token,
    `${backendUrl}/v1/admin/refund-requests/${id}/decision`,
    {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(body),
    },
    fetchImpl,
  );
}

// ------------------------------------------------ expert verification (server)

export const VERIFICATION_PATH = '/api/support/experts';

export function proxyVerificationQueue(
  token: string,
  backendUrl: string,
  fetchImpl: FetchLike = defaultFetchImpl,
) {
  return proxyJson(
    token,
    `${backendUrl}/v1/admin/experts/pending-verification`,
    { method: 'GET' },
    fetchImpl,
  );
}

// --------------------------------------------------------- operator (browser)

export async function fetchComplaints(
  fetchImpl: FetchLike = defaultFetchImpl,
): Promise<ComplaintRow[]> {
  const res = await fetchImpl(COMPLAINTS_PATH, { cache: 'no-store' });
  return readEnvelope<ComplaintRow[]>(res);
}

export async function resolveComplaint(
  id: string,
  body: { status: string; resolution?: string },
  fetchImpl: FetchLike = defaultFetchImpl,
): Promise<ComplaintRow> {
  const res = await fetchImpl(`${COMPLAINTS_PATH}/${id}/resolve`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(body),
  });
  return readEnvelope<ComplaintRow>(res);
}

export async function fetchRefundRequests(
  fetchImpl: FetchLike = defaultFetchImpl,
): Promise<RefundRequestView[]> {
  const res = await fetchImpl(REFUNDS_PATH, { cache: 'no-store' });
  return readEnvelope<RefundRequestView[]>(res);
}

export async function decideRefundRequest(
  id: string,
  body: { approve: boolean; notes?: string },
  fetchImpl: FetchLike = defaultFetchImpl,
): Promise<RefundRequestView> {
  const res = await fetchImpl(`${REFUNDS_PATH}/${id}/decision`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(body),
  });
  return readEnvelope<RefundRequestView>(res);
}

export async function fetchVerificationQueue(
  fetchImpl: FetchLike = defaultFetchImpl,
): Promise<VerificationQueueItem[]> {
  const res = await fetchImpl(VERIFICATION_PATH, { cache: 'no-store' });
  return readEnvelope<VerificationQueueItem[]>(res);
}
