import { formatMinor, type PriceEstimate } from '@/lib/pricing';

/**
 * The cost-estimate line (E1).
 *
 * Deliberately not interactive. The estimate is server-resolved and the booking
 * re-prices server-side, so there is nothing to recompute on the client — a
 * client-side duration picker would invite a number the server never agreed to.
 * When the booking sheet lands it takes the duration and refetches; this line is
 * the "before you commit" figure.
 */
export function EstimateLine({
  estimate,
  label,
  locale,
}: {
  estimate: PriceEstimate;
  label: string;
  locale: string;
}) {
  return (
    <p
      style={{
        display: 'flex',
        alignItems: 'baseline',
        gap: 'var(--space-3, 0.5rem)',
        padding: 'var(--space-3, 0.5rem) 0',
        color: 'var(--text-muted, #6b6880)',
        fontSize: '0.95rem',
      }}
    >
      <span>{label}</span>
      <strong style={{ color: 'var(--text, #1a1633)', fontSize: '1.05rem' }}>
        {formatMinor(estimate.totalMinor, estimate.currency, locale)}
      </strong>
    </p>
  );
}
