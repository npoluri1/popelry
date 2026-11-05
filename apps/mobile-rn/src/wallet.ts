import { authHeaders } from './auth/session';
import { API_BASE_URL } from './config';

/**
 * Wallet client — item M6's option screens, the RN counterpart of
 * `apps/web/src/components/wallet-panel.tsx`.
 *
 * Three endpoints on the Java backend (`/v1/wallet`, `/v1/wallet/topup`,
 * `/v1/wallet/transactions`), all authenticated, all envelope-wrapped. The
 * envelope is unwrapped once, here, for the same reason `api.ts` unwraps it:
 * no component should have to know it exists.
 *
 * `client_reference` is the idempotency key and it is required by the backend —
 * a double-tapped top-up sends the same reference twice and the server credits
 * once. One key is generated per user intent by the caller and rotated once the
 * credit is confirmed, exactly as the web panel rotates `intent_key`.
 *
 * The parsers are pure and exported so the contract is tested without an
 * emulator, and nothing here ever computes or rounds an amount: the server owns
 * the balance, and a client-side balance is a balance that can disagree with
 * the ledger the moment it does.
 */

export type Wallet = {
  currency: string;
  balanceMinor: number;
};

export type Transaction = {
  id: string;
  type: string;
  amountMinor: number;
  balanceAfterMinor: number;
  currency: string;
  description: string | null;
  createdAt: string;
};

const asRecord = (value: unknown): Record<string, unknown> =>
  typeof value === 'object' && value !== null ? (value as Record<string, unknown>) : {};

const asString = (value: unknown, fallback: string): string =>
  typeof value === 'string' ? value : fallback;

const asNumber = (value: unknown, fallback = 0): number =>
  typeof value === 'number' && Number.isFinite(value) ? value : fallback;

/** The backend's envelope: `{ success, data, meta }`. */
const dataOf = (payload: unknown): unknown => asRecord(payload)['data'];

/** Reads a wallet. `null` when there is no balance to render. */
export function parseWallet(payload: unknown): Wallet | null {
  const data = asRecord(dataOf(payload));
  const balance = data['balance_minor'];
  if (typeof balance !== 'number' || !Number.isFinite(balance)) return null;
  return { currency: asString(data['currency'], 'INR'), balanceMinor: balance };
}

/** Reads the transaction list. An absent or malformed list is an empty history. */
export function parseTransactions(payload: unknown): Transaction[] {
  const data = dataOf(payload);
  if (!Array.isArray(data)) return [];
  return data.map((entry) => {
    const row = asRecord(entry);
    const description = row['description'];
    return {
      id: asString(row['id'], ''),
      type: asString(row['type'], 'ADJUSTMENT'),
      amountMinor: asNumber(row['amount_minor']),
      balanceAfterMinor: asNumber(row['balance_after_minor']),
      currency: asString(row['currency'], 'INR'),
      description: typeof description === 'string' ? description : null,
      createdAt: asString(row['created_at'], ''),
    };
  });
}

/** The backend's error message, or `null` when it returned none. */
export function walletError(payload: unknown): string | null {
  const message = asRecord(asRecord(payload)['error'])['message'];
  return typeof message === 'string' && message.length > 0 ? message : null;
}

/**
 * Balance and history in one pair of calls — the screen needs both and they
 * are separate endpoints. Either may fail on its own, which is why they are
 * reported separately rather than as one all-or-nothing read.
 */
export async function fetchWallet(): Promise<{
  wallet: Wallet | null;
  transactions: Transaction[];
  authorized: boolean;
}> {
  try {
    const headers = { accept: 'application/json', ...(await authHeaders()) };
    const [balanceResponse, transactionsResponse] = await Promise.all([
      fetch(`${API_BASE_URL}/v1/wallet`, { headers }),
      fetch(`${API_BASE_URL}/v1/wallet/transactions`, { headers }),
    ]);
    if (balanceResponse.status === 401 || transactionsResponse.status === 401) {
      return { wallet: null, transactions: [], authorized: false };
    }
    const balancePayload: unknown = await balanceResponse.json().catch(() => null);
    const transactionsPayload: unknown = await transactionsResponse.json().catch(() => null);
    return {
      wallet: balanceResponse.ok ? parseWallet(balancePayload) : null,
      transactions: transactionsResponse.ok ? parseTransactions(transactionsPayload) : [],
      authorized: true,
    };
  } catch {
    return { wallet: null, transactions: [], authorized: true };
  }
}

/**
 * Credits the wallet. `ok: false` with a message is a refusal the screen shows
 * (insufficient auth, validation, a duplicate reference), never a silent
 * success: a top-up that reports failure after crediting is recoverable, a
 * top-up that reports success without crediting is not.
 */
export async function topUp(
  amountMinor: number,
  clientReference: string,
): Promise<{ wallet: Wallet | null; message: string | null; ok: boolean }> {
  try {
    const headers = await authHeaders();
    if (Object.keys(headers).length === 0) {
      return { wallet: null, message: null, ok: false };
    }
    const response = await fetch(`${API_BASE_URL}/v1/wallet/topup`, {
      method: 'POST',
      headers: { 'content-type': 'application/json', accept: 'application/json', ...headers },
      body: JSON.stringify({ amount_minor: amountMinor, client_reference: clientReference }),
    });
    const payload: unknown = await response.json().catch(() => null);
    if (!response.ok) return { wallet: null, message: walletError(payload), ok: false };
    return { wallet: parseWallet(payload), message: null, ok: true };
  } catch {
    return { wallet: null, message: null, ok: false };
  }
}
