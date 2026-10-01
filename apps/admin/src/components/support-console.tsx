'use client';

import { useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import {
  decideRefundRequest,
  fetchComplaints,
  fetchRefundRequests,
  fetchVerificationQueue,
  resolveComplaint,
  HttpError,
  type ComplaintRow,
  type RefundRequestView,
  type VerificationQueueItem,
} from '@/lib/support';
import { formatMinorAmount } from '@/lib/format';

/**
 * The support console — Stage 8, item D7.
 *
 * Three queues an operator works: complaints, customer refund requests and the
 * expert verification backlog. The two that change state (complaint resolution,
 * refund decision) send an intent and render what the server decided — the
 * refund approval carries a boolean and a note, never an amount, so the console
 * cannot choose how much money moves.
 */

const OPEN_COMPLAINT_STATUSES = new Set(['OPEN', 'INVESTIGATING', 'ESCALATED']);

export function SupportConsole() {
  const complaints = useQuery({
    queryKey: ['support', 'complaints'],
    queryFn: () => fetchComplaints(),
  });
  const refunds = useQuery({
    queryKey: ['support', 'refunds'],
    queryFn: () => fetchRefundRequests(),
  });
  const experts = useQuery({
    queryKey: ['support', 'experts'],
    queryFn: () => fetchVerificationQueue(),
  });

  const refresh = () => {
    void complaints.refetch();
    void refunds.refetch();
    void experts.refetch();
  };

  if (complaints.isPending || refunds.isPending || experts.isPending) {
    return <StatusPane kind="loading" />;
  }

  const firstError = complaints.error ?? refunds.error ?? experts.error;
  if (firstError) {
    const status = firstError instanceof HttpError ? firstError.status : null;
    return <StatusPane kind={status === 401 ? 'no-session' : 'error'} onRetry={refresh} />;
  }

  return (
    <div className="panel">
      <header className="panel__header">
        <div>
          <h1>popelry support</h1>
          <p className="panel__meta">Complaints, refund requests and verification — refreshes every minute</p>
        </div>
        <button type="button" onClick={refresh}>
          Refresh
        </button>
      </header>

      <Section title="Complaints" hint="Serious cases escalate themselves; these are the rest, plus anything still open">
        <ComplaintTable rows={complaints.data ?? []} />
      </Section>

      <Section title="Refund requests" hint="Customer-initiated; approving posts the reversing ledger entry">
        <RefundTable rows={refunds.data ?? []} />
      </Section>

      <Section title="Expert verification" hint="Identity cases waiting for a reviewer">
        <VerificationTable rows={experts.data ?? []} />
      </Section>
    </div>
  );
}

// ------------------------------------------------------------------ complaints

function ComplaintTable({ rows }: { rows: ComplaintRow[] }) {
  if (rows.length === 0) {
    return <p className="panel__meta">No complaints in the queue.</p>;
  }
  return (
    <table className="table">
      <thead>
        <tr>
          <th>Severity</th>
          <th>Category</th>
          <th>Status</th>
          <th>Filed</th>
          <th>Detail</th>
          <th>Resolution</th>
        </tr>
      </thead>
      <tbody>
        {rows.map((row) => (
          <ComplaintRowView key={row.id} row={row} />
        ))}
      </tbody>
    </table>
  );
}

function ComplaintRowView({ row }: { row: ComplaintRow }) {
  const queryClient = useQueryClient();
  const [status, setStatus] = useState('INVESTIGATING');
  const [note, setNote] = useState('');
  const open = OPEN_COMPLAINT_STATUSES.has(row.status);

  const mutation = useMutation({
    mutationFn: () => resolveComplaint(row.id, { status, resolution: note }),
    onSuccess: () => queryClient.invalidateQueries({ queryKey: ['support', 'complaints'] }),
  });

  return (
    <tr>
      <td>{row.severity}</td>
      <td>{row.category}</td>
      <td>{row.status}</td>
      <td>{formatWhen(row.created_at)}</td>
      <td>{row.description}</td>
      <td>
        {open ? (
          <form
            onSubmit={(event) => {
              event.preventDefault();
              mutation.mutate();
            }}
          >
            <select value={status} onChange={(event) => setStatus(event.target.value)}>
              <option value="INVESTIGATING">Investigating</option>
              <option value="RESOLVED">Resolved</option>
              <option value="DISMISSED">Dismissed</option>
            </select>
            <input
              value={note}
              onChange={(event) => setNote(event.target.value)}
              placeholder="Resolution note"
            />
            <button type="submit" disabled={mutation.isPending}>
              Record
            </button>
            {mutation.isError && <span className="error">Failed</span>}
          </form>
        ) : (
          <span>{row.resolution ?? '—'}</span>
        )}
      </td>
    </tr>
  );
}

// --------------------------------------------------------------------- refunds

function RefundTable({ rows }: { rows: RefundRequestView[] }) {
  if (rows.length === 0) {
    return <p className="panel__meta">No refund requests.</p>;
  }
  return (
    <table className="table">
      <thead>
        <tr>
          <th>State</th>
          <th>Amount</th>
          <th>Reason</th>
          <th>Filed</th>
          <th>Decision</th>
        </tr>
      </thead>
      <tbody>
        {rows.map((row) => (
          <RefundRowView key={row.id} row={row} />
        ))}
      </tbody>
    </table>
  );
}

function RefundRowView({ row }: { row: RefundRequestView }) {
  const queryClient = useQueryClient();
  const [note, setNote] = useState('');
  const pending = row.state === 'PENDING';

  const mutation = useMutation({
    mutationFn: (approve: boolean) => decideRefundRequest(row.id, { approve, notes: note }),
    onSuccess: () => queryClient.invalidateQueries({ queryKey: ['support', 'refunds'] }),
  });

  return (
    <tr>
      <td>{row.state}</td>
      <td>{formatMinorAmount(row.amount_minor)}</td>
      <td>{row.reason}</td>
      <td>{formatWhen(row.created_at)}</td>
      <td>
        {pending ? (
          <div>
            <input
              value={note}
              onChange={(event) => setNote(event.target.value)}
              placeholder="Decision note"
            />
            <button type="button" disabled={mutation.isPending} onClick={() => mutation.mutate(true)}>
              Approve
            </button>
            <button type="button" disabled={mutation.isPending} onClick={() => mutation.mutate(false)}>
              Reject
            </button>
            {mutation.isError && <span className="error">Failed</span>}
          </div>
        ) : (
          <span>{row.decision_notes ?? '—'}</span>
        )}
      </td>
    </tr>
  );
}

// ------------------------------------------------------------------ verification

function VerificationTable({ rows }: { rows: VerificationQueueItem[] }) {
  if (rows.length === 0) {
    return <p className="panel__meta">No verification cases waiting.</p>;
  }
  return (
    <table className="table">
      <thead>
        <tr>
          <th>Type</th>
          <th>Status</th>
          <th>Market</th>
          <th>Expert</th>
          <th>Filed</th>
        </tr>
      </thead>
      <tbody>
        {rows.map((row) => (
          <tr key={row.verification_id}>
            <td>{row.verification_type}</td>
            <td>{row.status}</td>
            <td>{row.country_code ?? '—'}</td>
            <td>{row.expert_id}</td>
            <td>{formatWhen(row.created_at)}</td>
          </tr>
        ))}
      </tbody>
    </table>
  );
}

// ------------------------------------------------------------------ shared

function Section({ title, hint, children }: { title: string; hint: string; children: React.ReactNode }) {
  return (
    <section className="section">
      <h2>{title}</h2>
      <p className="section__hint">{hint}</p>
      {children}
    </section>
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
      <h1>popelry support</h1>
      {kind === 'loading' && <p>Loading the support queues…</p>}
      {kind === 'no-session' && (
        <>
          <p>Sign in is not wired up yet.</p>
          <p>
            A developer preview can mint a dev token and run with <code>ADMIN_DEV_TOKEN</code> set.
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
          <p>The support queues could not be loaded.</p>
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

function formatWhen(value: string | null): string {
  if (!value) return '—';
  const parsed = new Date(value);
  return Number.isNaN(parsed.getTime()) ? '—' : parsed.toLocaleString('en');
}
