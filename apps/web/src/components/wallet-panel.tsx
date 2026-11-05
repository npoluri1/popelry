'use client';

import { useTranslations } from 'next-intl';
import { useCallback, useState } from 'react';

export interface Wallet {
  currency: string;
  balance_minor: number;
}

export interface Transaction {
  id: string;
  type: string;
  amount_minor: number;
  balance_after_minor: number;
  currency: string;
  description: string | null;
  created_at: string;
}

const PRESETS_INR = [1000, 5000, 10000];
const PRESETS_SGD = [1000, 5000, 10000];

const newIntentKey = (): string =>
  typeof crypto !== 'undefined' && 'randomUUID' in crypto
    ? crypto.randomUUID()
    : `k-${Date.now()}-${Math.random().toString(36).slice(2, 10)}`;

const format = (minor: number, currency: string): string => {
  const major = minor / 100;
  const symbol = currency === 'SGD' ? 'S$' : '₹';
  return `${symbol}${major.toLocaleString('en', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
};

const typeLabel: Record<string, string> = {
  SIGNUP_CREDIT: 'signupCredit',
  TOPUP: 'topup',
  ADJUSTMENT: 'adjustment',
  // The referral programme (F6) writes this row type. It is named rather than
  // falling through to "Adjustment": a balance a customer did not add themselves
  // should say which programme put it there.
  REFERRAL_REWARD: 'referralReward',
};

/**
 * Wallet — balance, top-up, history.
 *
 * The `intent_key` is the idempotency story: one key per user intent, held in
 * state until the credit is confirmed, then rotated. A double-clicked button
 * sends the same key twice (the backend credits once); a deliberate second
 * top-up gets a fresh key. The server-side route namespaces it before it
 * reaches the backend's UNIQUE constraint.
 */
export function WalletPanel({
  initialWallet,
  initialTransactions,
  signedIn,
}: {
  initialWallet: Wallet;
  initialTransactions: Transaction[];
  signedIn: boolean;
}) {
  const t = useTranslations('wallet');
  const [wallet, setWallet] = useState<Wallet>(initialWallet);
  const [transactions, setTransactions] = useState<Transaction[]>(initialTransactions);
  const [amount, setAmount] = useState<number>(PRESETS_INR[0]!);
  const [intentKey, setIntentKey] = useState<string>(newIntentKey);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

  const refresh = useCallback(async () => {
    try {
      const response = await fetch('/api/wallet', { cache: 'no-store' });
      if (!response.ok) return;
      const payload = (await response.json()) as {
        wallet?: Wallet;
        transactions?: Transaction[];
      };
      if (payload.wallet) setWallet(payload.wallet);
      if (payload.transactions) setTransactions(payload.transactions);
    } catch {
      // The rendered balance stays; the next action refreshes it.
    }
  }, []);

  const topup = async (amountMinor: number) => {
    setBusy(true);
    setError(null);
    setNotice(null);
    try {
      const response = await fetch('/api/wallet/topup', {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ amount_minor: amountMinor, intent_key: intentKey }),
      });
      const payload = (await response.json().catch(() => null)) as {
        data?: Wallet;
        error?: { message?: string };
      } | null;
      if (!response.ok || !payload?.data) {
        setError(payload?.error?.message || t('topupFailed'));
        return;
      }
      setWallet(payload.data);
      setNotice(t('topupDone', { amount: format(amountMinor, payload.data.currency) }));
      // The credit landed: this intent is spent, the next one gets a new key.
      setIntentKey(newIntentKey());
      await refresh();
    } catch {
      setError(t('topupFailed'));
    } finally {
      setBusy(false);
    }
  };

  const presets = wallet.currency === 'SGD' ? PRESETS_SGD : PRESETS_INR;

  return (
    <div className="wallet">
      <section className="card wallet__balance">
        <p className="wallet__label">{t('balance')}</p>
        <p className="wallet__amount">{format(wallet.balance_minor, wallet.currency)}</p>
        <p className="wallet__currency">{t('currencyNote', { currency: wallet.currency })}</p>
        <p className="wallet__credit">{t('signupCreditNote')}</p>
      </section>

      <section className="card">
        <h2>{t('topupTitle')}</h2>
        <p className="wallet__label">{t('topupHint')}</p>
        <div className="wallet__presets">
          {presets.map((preset) => (
            <button
              key={preset}
              type="button"
              className={`btn ${amount === preset ? 'btn--primary' : 'btn--ghost'}`}
              onClick={() => setAmount(preset)}
            >
              {format(preset, wallet.currency)}
            </button>
          ))}
        </div>
        <p className="field">
          <label htmlFor="wallet-custom">{t('customAmount')}</label>
          <input
            id="wallet-custom"
            type="number"
            min={1}
            max={10000}
            step={1}
            value={Math.round(amount / 100)}
            onChange={(event) => setAmount(Math.max(1, Math.trunc(Number(event.target.value))) * 100)}
          />
          <span className="field__hint">{t('customHint')}</span>
        </p>

        {error ? (
          <p className="form-error" role="alert">
            {error}
          </p>
        ) : null}
        {notice ? (
          <p className="form-notice" role="status">
            {notice}
          </p>
        ) : null}

        <button
          type="button"
          className="btn btn--warm"
          disabled={busy || !signedIn}
          onClick={() => void topup(amount)}
        >
          {busy ? t('topupBusy') : t('topupSubmit', { amount: format(amount, wallet.currency) })}
        </button>
        {!signedIn ? <p className="form-notice">{t('needSignIn')}</p> : null}
        <p className="field__hint">{t('demoNotice')}</p>
      </section>

      <section className="card">
        <h2>{t('history')}</h2>
        {transactions.length === 0 ? (
          <p className="wallet__label">{t('noTransactions')}</p>
        ) : (
          <table className="astro-table">
            <thead>
              <tr>
                <th>{t('when')}</th>
                <th>{t('what')}</th>
                <th>{t('amount')}</th>
                <th>{t('after')}</th>
              </tr>
            </thead>
            <tbody>
              {transactions.map((transaction) => (
                <tr key={transaction.id}>
                  <td>{transaction.created_at.slice(0, 10)}</td>
                  <td>{t(`types.${typeLabel[transaction.type] ?? 'adjustment'}`)}</td>
                  <td>
                    {transaction.amount_minor > 0 ? '+' : ''}
                    {format(transaction.amount_minor, transaction.currency)}
                  </td>
                  <td>{format(transaction.balance_after_minor, transaction.currency)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </section>
    </div>
  );
}
