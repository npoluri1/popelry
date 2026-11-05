import { describe, expect, it } from 'vitest';

import { parseTransactions, parseWallet, walletError } from './wallet';

/**
 * Contract tests written from the server's side — `WalletView` and
 * `TransactionView` from `WalletService`, plus the ApiResponse envelope they
 * travel in. No backend, no emulator, no Docker.
 */

const envelope = (data: unknown) => ({ success: true, data, meta: { request_id: 'r-1' } });

describe('parseWallet', () => {
  it('reads the balance out of the envelope', () => {
    expect(parseWallet(envelope({ currency: 'INR', balance_minor: 100000 }))).toEqual({
      currency: 'INR',
      balanceMinor: 100000,
    });
  });

  it('returns null rather than rendering a balance that is not a number', () => {
    expect(parseWallet(envelope({ currency: 'INR' }))).toBeNull();
    expect(parseWallet(envelope({ balance_minor: '100' }))).toBeNull();
    expect(parseWallet(null)).toBeNull();
  });

  it('keeps a zero balance — zero is a real balance, not a missing one', () => {
    expect(parseWallet(envelope({ currency: 'SGD', balance_minor: 0 }))).toEqual({
      currency: 'SGD',
      balanceMinor: 0,
    });
  });

  it('defaults the currency to INR, the default market', () => {
    expect(parseWallet(envelope({ balance_minor: 1 }))?.currency).toBe('INR');
  });
});

describe('parseTransactions', () => {
  it('reads history rows, including a null description', () => {
    const rows = parseTransactions(
      envelope([
        {
          id: 't-1',
          type: 'TOPUP',
          amount_minor: 5000,
          balance_after_minor: 6000,
          currency: 'INR',
          description: null,
          created_at: '2026-10-05T10:00:00Z',
        },
      ]),
    );
    expect(rows).toEqual([
      {
        id: 't-1',
        type: 'TOPUP',
        amountMinor: 5000,
        balanceAfterMinor: 6000,
        currency: 'INR',
        description: null,
        createdAt: '2026-10-05T10:00:00Z',
      },
    ]);
  });

  it('is an empty history rather than a crash for a malformed payload', () => {
    expect(parseTransactions(envelope({ nope: true }))).toEqual([]);
    expect(parseTransactions(null)).toEqual([]);
  });

  it('falls back to ADJUSTMENT for an unknown type rather than losing the row', () => {
    const [row] = parseTransactions(envelope([{ id: 't-2', amount_minor: -100 }]));
    expect(row?.type).toBe('ADJUSTMENT');
  });
});

describe('walletError', () => {
  it('reads the platform error envelope', () => {
    expect(walletError({ error: { code: 'UNAUTHORIZED', message: 'Sign in first.' } })).toBe(
      'Sign in first.',
    );
  });

  it('returns null when there is no message', () => {
    expect(walletError(null)).toBeNull();
    expect(walletError({ error: { code: 'FORBIDDEN' } })).toBeNull();
  });
});
