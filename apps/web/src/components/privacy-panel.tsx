'use client';

import { useState } from 'react';
import { useTranslations } from 'next-intl';

/**
 * The data-subject controls — Stage 9.
 *
 * ## Why this is a client component that talks to our own routes
 *
 * Both actions are irreversible or near-irreversible, and neither may be issued from a
 * page render. This component therefore holds only view state and calls
 * `/api/privacy/export` and `/api/privacy/erase` — our own route handlers, which attach
 * the bearer token server-side. There is no header here that names a target identity,
 * because there is no such concept: the subject comes from the session.
 *
 * ## Why erasure is two-step, inline
 *
 * The previous version used `window.confirm`. That is a browser dialog the app cannot
 * style, cannot translate, and which returns a bare boolean with no room to say what is
 * about to happen — on a screen whose whole job is to make an irreversible choice
 * informed. The second press here exists to make the consequence explicit, and it
 * says what is kept and why, because "your account will be erased" is not the whole
 * truth: financial records survive by law.
 */
export function PrivacyPanel({ enabled }: { enabled: boolean }) {
  const t = useTranslations('privacy');

  const [exporting, setExporting] = useState(false);
  const [erasing, setErasing] = useState(false);
  const [confirming, setConfirming] = useState(false);

  const [exportResult, setExportResult] = useState<{ requestId: string } | null>(null);
  const [eraseResult, setEraseResult] = useState<{
    requestId: string;
    alreadyDone: boolean;
  } | null>(null);
  const [error, setError] = useState<string | null>(null);

  async function handleExport() {
    setExporting(true);
    setError(null);
    setExportResult(null);

    try {
      const response = await fetch('/api/privacy/export', { method: 'POST' });
      const payload = await response.json().catch(() => null);

      if (!response.ok) {
        setError(readError(payload, t('exportError')));
        return;
      }

      // The route returns the dataset itself. Reporting only the reference keeps a
      // full copy of someone's personal data out of the DOM, where it would survive in
      // the page, in "view source", and in any screenshot — the download is the point,
      // and the browser's own download handling is a better place for it than a
      // pre-rendered <pre>.
      setExportResult({ requestId: String(payload?.requestId ?? '') });
      downloadExport(payload);
    } catch {
      setError(t('exportError'));
    } finally {
      setExporting(false);
    }
  }

  async function handleErase() {
    setErasing(true);
    setError(null);

    try {
      const response = await fetch('/api/privacy/erase', {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        // A stable machine reason, not a sentence. The backend records this verbatim on
        // the audit row and never interprets it, so an auditable fixed value is more
        // useful than prose that would differ per locale.
        body: JSON.stringify({ reason: 'WEB_PORTAL_REQUEST' }),
      });
      const payload = await response.json().catch(() => null);

      if (!response.ok) {
        setError(readError(payload, t('eraseError')));
        return;
      }

      setConfirming(false);
      setEraseResult({
        requestId: String(payload?.requestId ?? ''),
        alreadyDone: payload?.alreadyErasured === true,
      });
    } catch {
      setError(t('eraseError'));
    } finally {
      setErasing(false);
    }
  }

  if (!enabled) {
    return (
      <div className="card">
        <p role="status">{t('disabledNotice')}</p>
      </div>
    );
  }

  return (
    <div style={{ display: 'grid', gap: 'var(--space-6)', marginTop: 'var(--space-8)' }}>
      <section className="card">
        <h2>{t('exportTitle')}</h2>
        <p className="lede">{t('exportDescription')}</p>

        <p>
          <button
            className="btn btn--primary"
            onClick={handleExport}
            disabled={exporting}
            type="button"
          >
            {exporting ? t('exportWorking') : t('exportCta')}
          </button>
        </p>

        {exportResult ? (
          <p role="status">
            {t('exportSuccess')}{' '}
            {exportResult.requestId ? (
              <span>
                {t('exportRequestId')}: <code>{exportResult.requestId}</code>
              </span>
            ) : null}
          </p>
        ) : null}
      </section>

      <section className="card">
        <h2>{t('eraseTitle')}</h2>
        <p className="lede">{t('eraseDescription')}</p>

        {/*
          The warning is always visible, not only inside the confirmation. Someone reading
          this page to decide whether to erase should not have to press a button to find
          out that financial records are kept.
        */}
        <p className="booking-panel__error">{t('eraseWarning')}</p>

        {eraseResult ? (
          <p role="status">
            {eraseResult.alreadyDone ? t('eraseAlreadyDone') : t('eraseSuccess')}{' '}
            {eraseResult.requestId ? (
              <span>
                {t('eraseRequestId')}: <code>{eraseResult.requestId}</code>
              </span>
            ) : null}
          </p>
        ) : confirming ? (
          <div>
            <p>{t('eraseConfirm')}</p>
            <p>
              <button
                className="btn btn--primary"
                onClick={handleErase}
                disabled={erasing}
                type="button"
              >
                {erasing ? t('eraseWorking') : t('eraseConfirmCta')}
              </button>{' '}
              <button
                className="btn"
                onClick={() => setConfirming(false)}
                disabled={erasing}
                type="button"
              >
                {t('eraseCancel')}
              </button>
            </p>
          </div>
        ) : (
          <p>
            <button className="btn" onClick={() => setConfirming(true)} type="button">
              {t('eraseCta')}
            </button>
          </p>
        )}
      </section>

      {error ? (
        <p className="booking-panel__error" role="alert">
          {error}
        </p>
      ) : null}
    </div>
  );
}

/**
 * Hands the export to the browser as a file download.
 *
 * The route deliberately answers with no `content-disposition`, so the file name is
 * chosen here — where the reference id is available and can make two exports
 * distinguishable instead of both becoming `download.json`.
 */
function downloadExport(payload: unknown): void {
  const requestId =
    typeof payload === 'object' && payload !== null
      ? String((payload as { requestId?: unknown }).requestId ?? '')
      : '';

  const stamp = requestId.length > 0 ? requestId.slice(0, 8) : 'export';
  const blob = new Blob([JSON.stringify(payload, null, 2)], { type: 'application/json' });
  const url = URL.createObjectURL(blob);

  const anchor = document.createElement('a');
  anchor.href = url;
  anchor.download = `popelry-data-export-${stamp}.json`;
  document.body.appendChild(anchor);
  anchor.click();
  anchor.remove();

  // Revoked after the click, not before: revoking first cancels the download in some
  // browsers, and leaving it leaks the blob for the life of the document.
  URL.revokeObjectURL(url);
}

/** Surfaces the backend's message when it sent one, and the localised fallback otherwise. */
function readError(payload: unknown, fallback: string): string {
  if (typeof payload === 'object' && payload !== null) {
    const message = (payload as { error?: { message?: unknown } }).error?.message;
    if (typeof message === 'string' && message.length > 0) return message;
  }
  return fallback;
}
