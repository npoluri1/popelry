/**
 * Typed access to the ops-console analytics.
 *
 * Two entry points, deliberately split by who holds the credential:
 *
 * 1. `proxyOverview` — server-side. The console server holds the admin
 *    credential (an httpOnly session cookie set by the future OIDC callback,
 *    or `ADMIN_DEV_TOKEN` for a local preview) and calls the backend on the
 *    operator's behalf. The browser never sees the token.
 *
 * 2. `fetchOverview` — client-side, same origin. The dashboard reads the
 *    operator-facing route `/api/analytics/overview` which is the thin Next
 *    wrapper around the proxy. It carries no credential, so a 401 in the
 *    browser means "not signed in", never "leaked a token".
 *
 * Field names are the backend's snake_case contract, kept verbatim so a change
 * in the API shows up as a type error rather than a silent drift.
 */

export const ANALYTICS_PATH = '/api/analytics/overview';

export type CountrySupply = {
  country_code: string;
  total: number;
  active: number;
  available_now: number;
};

export type Supply = {
  experts_total: number;
  experts_active: number;
  experts_available_now: number;
  experts_verified: number;
  experts_pending_verification: number;
  by_country: CountrySupply[];
};

export type ActionCount = { action: string; count: number };
export type CountryCount = { country_code: string; count: number };
export type CategoryCount = { category_key: string | null; count: number };
export type DailyCount = { date: string; count: number };

export type Demand = {
  requests_total: number;
  requests_emergency: number;
  requests_unclassified: number;
  requests_with_safety_flags: number;
  cost_total_minor: number;
  latency_p50_ms: number | null;
  latency_p95_ms: number | null;
  by_action: ActionCount[];
  by_country: CountryCount[];
  by_category: CategoryCount[];
  trend_daily: DailyCount[];
};

export type Ops = {
  bookings_total: number;
  bookings_active: number;
  bookings_cancelled: number;
  payments_captured: number;
  payments_captured_minor: number;
  payments_failed: number;
  provider_events_queued: number;
  complaints_open: number;
  users_total: number;
};

export type AnalyticsOverview = {
  generated_at: string;
  supply: Supply;
  demand: Demand;
  ops: Ops;
};

export type ApiEnvelope<T> = {
  success: boolean;
  data: T;
  meta: { request_id: string | null; timestamp: string };
};

export class HttpError extends Error {
  constructor(
    readonly status: number,
    readonly code: string,
  ) {
    super(`analytics request failed (${status} ${code})`);
    this.name = 'HttpError';
  }
}

type FetchLike = (input: RequestInfo | URL, init?: RequestInit) => Promise<Response>;

// The admin lint bans the bare `fetch` identifier so no caller can exfiltrate
// an untyped request; `globalThis.fetch` is the one deliberate escape hatch the
// typed client itself is allowed to use.
const defaultFetchImpl: FetchLike = (input, init) => globalThis.fetch(input, init);

/** Calls the backend read-only analytics endpoint with the operator token. */
export async function proxyOverview(
  token: string,
  backendUrl: string,
  fetchImpl: FetchLike = defaultFetchImpl,
): Promise<{ status: number; data: unknown }> {
  const res = await fetchImpl(`${backendUrl}/v1/admin/analytics/overview`, {
    headers: { Authorization: `Bearer ${token}` },
    cache: 'no-store',
  });
  const data: unknown = await res.json();
  return { status: res.status, data };
}

type OverviewResponse = Partial<ApiEnvelope<AnalyticsOverview>> & {
  error?: { code?: string };
};

/** Reads the operator-facing route from the dashboard. No credential involved. */
export async function fetchOverview(
  fetchImpl: FetchLike = defaultFetchImpl,
): Promise<AnalyticsOverview> {
  const res = await fetchImpl(ANALYTICS_PATH, { cache: 'no-store' });
  // The route always answers with a JSON body, success or error; a proxy in
  // between may still return something non-JSON, and that is an error, not a
  // crash. Any refusal without a body is reported with the generic code.
  let body: OverviewResponse | null = null;
  try {
    body = (await res.json()) as OverviewResponse;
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