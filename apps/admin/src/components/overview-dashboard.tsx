'use client';

import { useQuery } from '@tanstack/react-query';
import {
  Area,
  AreaChart,
  Bar,
  BarChart,
  CartesianGrid,
  Cell,
  Pie,
  PieChart,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts';
import { fetchOverview, HttpError, type AnalyticsOverview } from '@/lib/analytics';
import {
  formatCompact,
  formatCurrencyMinor,
  formatDateShort,
  formatLatency,
  formatMinorAmount,
  formatPercentage,
} from '@/lib/format';

/**
 * The operations dashboard: supply, demand and the operations stack, all read
 * from `GET /v1/admin/analytics/overview` through the same-origin proxy.
 *
 * This is a read-only surface. There is no action here that mutates state, and
 * the only buttons in this file refresh or sign in — a dashboard that can
 * change the world it measures stops being a dashboard.
 */

const PALETTE = [
  '#1f77b4', '#2ca02c', '#d62728', '#ff7f0e', '#9467bd', '#8c564b',
  '#e377c2', '#7f7f7f', '#17becf', '#bcbd22',
];

export function OverviewDashboard() {
  const query = useQuery({
    queryKey: ['analytics', 'overview'],
    queryFn: () => fetchOverview(),
    refetchInterval: 60_000,
    staleTime: 30_000,
    retry: 1,
  });

  if (query.isPending) {
    return <StatusPane kind="loading" />;
  }

  if (query.isError) {
    const status = query.error instanceof HttpError ? query.error.status : null;
    if (status === 401) {
      return <StatusPane kind="no-session" onRetry={() => query.refetch()} />;
    }
    return <StatusPane kind="error" onRetry={() => query.refetch()} />;
  }

  return <Panel overview={query.data} onRefresh={() => query.refetch()} />;
}

// ------------------------------------------------------------------ layout

function Panel({
  overview,
  onRefresh,
}: {
  overview: AnalyticsOverview;
  onRefresh: () => void;
}) {
  const { supply, demand, ops } = overview;
  const generatedAt = new Date(overview.generated_at).toLocaleString('en');

  return (
    <div className="panel">
      <header className="panel__header">
        <div>
          <h1>popelry operations</h1>
          <p className="panel__meta">
            Snapshot generated at {generatedAt} — refreshes every minute
          </p>
        </div>
        <button type="button" onClick={onRefresh}>
          Refresh
        </button>
      </header>

      <Section title="Supply" hint="Verification and availability of the expert marketplace">
        <KpiGrid
          kpis={[
            { label: 'Experts total', value: formatCompact(supply.experts_total) },
            { label: 'Available now', value: formatCompact(supply.experts_available_now) },
            { label: 'Verified', value: formatCompact(supply.experts_verified) },
            {
              label: 'Pending verification',
              value: formatCompact(supply.experts_pending_verification),
            },
          ]}
        />
        <ChartCard title="Supply by market">
          <BarChart data={supply.by_country.map((c) => ({ ...c, country: c.country_code }))}>
            <CartesianGrid strokeDasharray="3 3" />
            <XAxis dataKey="country" />
            <YAxis width={40} />
            <Tooltip />
            <Bar dataKey="available_now" name="Available now" fill={PALETTE[0]} />
            <Bar dataKey="active" name="Active" fill={PALETTE[1]} />
          </BarChart>
        </ChartCard>
      </Section>

      <Section title="Demand" hint="Requests recorded by the intake flow">
        <KpiGrid
          kpis={[
            { label: 'Requests total', value: formatCompact(demand.requests_total) },
            { label: 'Emergency', value: formatCompact(demand.requests_emergency) },
            { label: 'Unclassified', value: formatCompact(demand.requests_unclassified) },
            { label: 'With safety flags', value: formatCompact(demand.requests_with_safety_flags) },
            { label: 'AI cost', value: formatMinorAmount(demand.cost_total_minor) },
            { label: 'Latency p95', value: formatLatency(demand.latency_p95_ms) },
          ]}
        />
        <div className="chart-grid">
          <ChartCard title="Requests over 30 days">
            <AreaChart
              data={demand.trend_daily.map((d) => ({ label: formatDateShort(d.date), requests: d.count }))}
            >
              <defs>
                <linearGradient id="trendFill" x1="0" y1="0" x2="0" y2="1">
                  <stop offset="5%" stopColor={PALETTE[0]} stopOpacity={0.3} />
                  <stop offset="95%" stopColor={PALETTE[0]} stopOpacity={0} />
                </linearGradient>
              </defs>
              <CartesianGrid strokeDasharray="3 3" />
              <XAxis dataKey="label" interval="preserveStartEnd" />
              <YAxis width={40} />
              <Tooltip />
              <Area
                type="monotone"
                dataKey="requests"
                name="Requests"
                stroke={PALETTE[0]}
                fill="url(#trendFill)"
              />
            </AreaChart>
          </ChartCard>

          <ChartCard title="Category mix">
            <BarChart
              layout="vertical"
              data={demand.by_category.slice(0, 8).map((c) => ({
                name: c.category_key ?? '(unclassified)',
                requests: c.count,
              }))}
            >
              <CartesianGrid strokeDasharray="3 3" />
              <XAxis type="number" />
              <YAxis type="category" dataKey="name" width={110} />
              <Tooltip />
              <Bar dataKey="requests" name="Requests" fill={PALETTE[2]} />
            </BarChart>
          </ChartCard>

          <ChartCard title="Recommended action">
            <PieChart>
              <Tooltip />
              <Pie
                data={demand.by_action.map((a) => ({ name: actionLabel(a.action), value: a.count }))}
                dataKey="value"
                nameKey="name"
                outerRadius={90}
              >
                {demand.by_action.map((a, i) => (
                  <Cell key={a.action} fill={PALETTE[i % PALETTE.length] ?? PALETTE[0]} />
                ))}
              </Pie>
            </PieChart>
          </ChartCard>

          <ChartCard title="Demand by market">
            <BarChart data={demand.by_country.map((c) => ({ country: c.country_code, requests: c.count }))}>
              <CartesianGrid strokeDasharray="3 3" />
              <XAxis dataKey="country" />
              <YAxis width={40} />
              <Tooltip />
              <Bar dataKey="requests" name="Requests" fill={PALETTE[4]} />
            </BarChart>
          </ChartCard>
        </div>
      </Section>

      <Section title="Operations" hint="Bookings, payments, provider events and complaints">
        <KpiGrid
          kpis={[
            { label: 'Bookings (all time)', value: formatCompact(ops.bookings_total) },
            { label: 'Bookings active', value: formatCompact(ops.bookings_active) },
            { label: 'Bookings cancelled', value: formatCompact(ops.bookings_cancelled) },
            { label: 'Payments captured', value: formatCompact(ops.payments_captured) },
            {
              label: 'Captured volume',
              value: formatCurrencyMinor(ops.payments_captured_minor, 'INR'),
            },
            { label: 'Payments failed', value: formatCompact(ops.payments_failed) },
            { label: 'Provider events queued', value: formatCompact(ops.provider_events_queued) },
            { label: 'Complaints open', value: formatCompact(ops.complaints_open) },
            { label: 'Users', value: formatCompact(ops.users_total) },
          ]}
        />
        <p className="panel__meta">
          {formatPercentage(demand.requests_emergency, demand.requests_total)} of requests were
          emergencies; {formatPercentage(demand.requests_unclassified, demand.requests_total)} were
          unclassified.
        </p>
      </Section>
    </div>
  );
}

// ------------------------------------------------------------ subcomponents

function Section({ title, hint, children }: { title: string; hint: string; children: React.ReactNode }) {
  return (
    <section className="section">
      <h2>{title}</h2>
      <p className="section__hint">{hint}</p>
      {children}
    </section>
  );
}

function KpiGrid({ kpis }: { kpis: { label: string; value: string }[] }) {
  return (
    <div className="kpi-grid">
      {kpis.map(({ label, value }) => (
        <div key={label} className="kpi">
          <span className="kpi__value">{value}</span>
          <span className="kpi__label">{label}</span>
        </div>
      ))}
    </div>
  );
}

function ChartCard({ title, children }: { title: string; children: React.ReactElement }) {
  return (
    <div className="chart-card">
      <h3>{title}</h3>
      <ResponsiveContainer width="100%" height={224}>
        {children}
      </ResponsiveContainer>
    </div>
  );
}

function StatusPane({
  kind,
  onRetry,
}: {
  kind: 'loading' | 'no-session' | 'error';
  onRetry?: () => void;
}) {
  return (
    <main className="status">
      <h1>popelry operations</h1>
      {kind === 'loading' && <p>Loading the operations snapshot…</p>}
      {kind === 'no-session' && (
        <>
          <p>Sign in is not wired up yet.</p>
          <p>
            The dashboard is built, but authentication must come from the backend OIDC flow. Until a
            session exists this console has no data to show. A developer preview can mint a dev
            token and run with <code>ADMIN_DEV_TOKEN</code> set.
          </p>
          {onRetry && (
            <button type="button" onClick={onRetry}>
              Check for a session
            </button>
          )}
        </>
      )}
      {kind === 'error' && (
        <>
          <p>The analytics snapshot could not be loaded.</p>
          <p>Check that the backend is reachable and the session is still valid.</p>
          {onRetry && (
            <button type="button" onClick={onRetry}>
              Retry
            </button>
          )}
        </>
      )}
    </main>
  );
}

function actionLabel(action: string): string {
  switch (action) {
    case 'HUMAN_EXPERT':
    case 'LOCAL_SERVICE':
      return 'Human expert';
    case 'VIDEO_CONSULTATION':
      return 'Video call';
    case 'SCHEDULED_BOOKING':
      return 'Booking';
    case 'AI_ANSWER':
      return 'AI answer';
    case 'EMERGENCY_GUIDANCE':
      return 'Emergency';
    case 'NONE':
      return 'None';
    default:
      return action.toLowerCase().replaceAll('_', ' ');
  }
}