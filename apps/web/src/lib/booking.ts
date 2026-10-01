/**
 * Booking view model (Stage 4) and its parsers.
 *
 * Read-only and pure. Nothing here decides what a booking may do next, computes an
 * amount, or derives a state — those are the server's answers to give. What this
 * module does is read `GET /v1/bookings` and order it for a human, and it is
 * separate from fetching so the contract is unit-tested with no backend running.
 *
 * ## Why the actions are derived from `allowed_next_states`
 *
 * `BookingView` ships `allowed_next_states` — the states the state machine would
 * actually accept from here, per booking. The UI renders a button only for an
 * action the server listed, so a button that would return `400
 * INVALID_STATE_TRANSITION` is never drawn. That is the same defence-in-depth
 * shape as the state machine itself, and it means a rule change lands on the
 * server without this file having to agree about it.
 */

export type BookingState =
  | 'CREATED'
  | 'PENDING_PAYMENT'
  | 'PAID'
  | 'CONFIRMED'
  | 'IN_PROGRESS'
  | 'COMPLETED'
  | 'REVIEWED'
  | 'CANCELLED'
  | 'REFUNDED'
  | 'DISPUTED'
  | 'NO_SHOW'
  | 'EXPIRED';

/** The customer-reachable transitions this surface can drive. */
export type BookingAction = 'pay' | 'start' | 'complete' | 'cancel';

export type PaymentSummary = {
  id: string;
  amountMinor: number;
  currency: string;
  status: string;
  provider: string;
  platformFeeMinor: number;
  expertEarningMinor: number;
  capturedAt: string | null;
};

export type Booking = {
  id: string;
  customerId: string;
  expertId: string;
  /** Verbatim from the server. Never a state the client inferred. */
  state: string;
  consultationType: string;
  pricingModel: string;
  currency: string;
  /** The booking's immutable price snapshot: the rate agreed at creation. */
  unitPriceMinor: number;
  scheduledStart: string | null;
  createdAt: string | null;
  startedAt: string | null;
  endedAt: string | null;
  allowedNextStates: readonly string[];
  /** Present once a payment exists. `null` before that, which is not an error. */
  payment: PaymentSummary | null;
};

const asRecord = (value: unknown): Record<string, unknown> =>
  typeof value === 'object' && value !== null ? (value as Record<string, unknown>) : {};

const asString = (value: unknown, fallback = ''): string =>
  typeof value === 'string' ? value : fallback;

const asNullableString = (value: unknown): string | null =>
  typeof value === 'string' && value.length > 0 ? value : null;

const asNumber = (value: unknown, fallback = 0): number =>
  typeof value === 'number' && Number.isFinite(value) ? value : fallback;

const asStringArray = (value: unknown): string[] =>
  Array.isArray(value)
    ? value.flatMap((entry) => (typeof entry === 'string' ? [entry] : []))
    : [];

/**
 * The rate from the booking's price snapshot.
 *
 * The snapshot is JSON the booking already carries, so this is a read of what the
 * server agreed rather than a price computed here. A missing snapshot yields 0 and
 * the UI shows no amount, because a rate rendered as 0 reads as a free
 * consultation — a worse lie than a blank.
 */
function readSnapshotUnitPrice(snapshot: unknown): number {
  const row = asRecord(snapshot);
  if (typeof row['unit_price_minor'] === 'number') return asNumber(row['unit_price_minor']);
  if (typeof row['price_per_minute_minor'] === 'number') {
    return asNumber(row['price_per_minute_minor']);
  }
  return asNumber(row['fixed_price_minor']);
}

/** Reads the payment object out of a booking or a standalone payment envelope. */
export function parsePayment(payload: unknown): PaymentSummary | null {
  const data = asRecord(payload);
  const id = asString(data['id']);
  if (id.length === 0) return null;

  return {
    id,
    amountMinor: asNumber(data['amount_minor']),
    currency: asString(data['currency'], 'INR'),
    status: asString(data['status'], 'CREATED'),
    provider: asString(data['provider'], 'manual'),
    platformFeeMinor: asNumber(data['platform_fee_minor']),
    expertEarningMinor: asNumber(data['expert_earning_minor']),
    capturedAt: asNullableString(data['captured_at']),
  };
}

/**
 * Parses one booking.
 *
 * Returns `null` only when there is no id: a booking without an id cannot be
 * linked to or acted on, so rendering it would produce a card whose buttons all
 * fail. Anything else is a field the UI can render around.
 */
export function parseBooking(payload: unknown): Booking | null {
  const envelope = asRecord(payload);
  const data = asRecord(envelope['data']);
  const row = Object.keys(data).length > 0 ? data : envelope;

  const id = asString(row['id']);
  if (id.length === 0) return null;

  const consultation = asRecord(row['consultation']);

  return {
    id,
    customerId: asString(row['customer_id']),
    expertId: asString(row['expert_id']),
    state: asString(row['state'], 'CREATED'),
    consultationType: asString(row['consultation_type']),
    pricingModel: asString(row['pricing_model_applied'] ?? row['pricing_model']),
    currency: asString(row['currency'], 'INR'),
    unitPriceMinor: readSnapshotUnitPrice(row['price_snapshot']),
    scheduledStart: asNullableString(row['scheduled_start']),
    createdAt: asNullableString(row['created_at']),
    startedAt: asNullableString(row['started_at'] ?? consultation['started_at_server']),
    endedAt: asNullableString(row['ended_at'] ?? consultation['ended_at_server']),
    allowedNextStates: asStringArray(row['allowed_next_states']),
    payment: parsePayment(row['payment']),
  };
}

/** Parses `GET /v1/bookings`, dropping rows the UI could not act on. */
export function parseBookingList(payload: unknown): Booking[] {
  const envelope = asRecord(payload);
  const data = envelope['data'];
  const rows = Array.isArray(data) ? data : Array.isArray(envelope) ? envelope : [];

  return rows.flatMap((entry) => {
    const booking = parseBooking(entry);
    return booking === null ? [] : [booking];
  });
}

/**
 * The actions this surface may offer, filtered to what the server allows.
 *
 * Deliberately conservative: it only ever returns an action whose target state the
 * server listed. An expert's `accept` appears in no response here — it is not a
 * customer action, so a customer's token is refused it, and offering the button
 * would be offering a 403.
 */
export function nextActions(booking: Booking): BookingAction[] {
  const allowed = new Set(booking.allowedNextStates);
  const actions: BookingAction[] = [];

  if (booking.state === 'CREATED' && allowed.has('PENDING_PAYMENT')) actions.push('pay');
  if (allowed.has('IN_PROGRESS')) actions.push('start');
  if (allowed.has('COMPLETED')) actions.push('complete');
  if (allowed.has('CANCELLED')) actions.push('cancel');

  return actions;
}

/** True when the state can still move without another actor. Used to group the list. */
export function isActive(booking: Booking): boolean {
  return ![
    'COMPLETED',
    'REVIEWED',
    'CANCELLED',
    'REFUNDED',
    'DISPUTED',
    'NO_SHOW',
    'EXPIRED',
  ].includes(booking.state);
}

/**
 * Formats an instant for display.
 *
 * Returns an empty string for a missing timestamp rather than "Invalid Date": an
 * absent timestamp means the thing has not happened, and there is nothing to show.
 */
export function formatInstant(iso: string | null, locale = 'en'): string {
  if (iso === null) return '';
  const parsed = Date.parse(iso);
  if (!Number.isFinite(parsed)) return '';
  try {
    return new Intl.DateTimeFormat(locale, {
      dateStyle: 'medium',
      timeStyle: 'short',
    }).format(new Date(parsed));
  } catch {
    return new Date(parsed).toISOString();
  }
}
