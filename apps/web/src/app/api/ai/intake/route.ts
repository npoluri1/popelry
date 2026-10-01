import { NextResponse } from 'next/server';

/**
 * Intake proxy.
 *
 * The browser never talks to an internal service directly. Two reasons:
 *
 * 1. The AI platform is internal-only. Exposing it to a client to save a hop
 *    would make that false in development and habitually false in production.
 * 2. Intake is about to gain auth, per-user rate limiting and an idempotency
 *    key. Those belong on a server surface, and moving the call later is a
 *    rewrite rather than a wrapper.
 *
 * **The upstream is the Java backend, not the AI platform.** Until Stage 3 the
 * backend had no intake endpoint, so this route reached past it into the AI
 * service to keep a working "Ask AI" button. That endpoint now exists, and the
 * hop through the backend is the one that matters: it is what resolves the
 * model's category against the live catalogue, fetches the candidate pool from
 * our own database, ranks it, and writes the session row. Calling the AI service
 * directly would classify a request and return nothing to act on.
 *
 * It also moves the emergency numbers, which is the more important half of that
 * change. They used to be a constant in this file, which meant a wrong number
 * could be shipped from a front-end diff by someone who had no reason to know
 * better. They now come from `country_config` in the database, so this route
 * cannot get them wrong because it no longer holds them.
 *
 * Deliberately locale-less: a language change must not silently fork the API
 * surface.
 */

const BACKEND_URL = process.env.BACKEND_URL ?? 'http://localhost:8080';
const BACKEND_TIMEOUT_MS = 30_000;
const MAX_TEXT_LENGTH = 10_000;

type ErrorEnvelope = { error: { code: string; message: string; details?: unknown } };

/**
 * Builds the error body, keeping any details the backend attached.
 *
 * `details` is not optional decoration: an emergency returns its local emergency
 * numbers there (`error.details.escalation.contacts`), and dropping it leaves
 * the one case where the client most needs to render something specific showing
 * a bare error code.
 */
const fail = (
  status: number,
  code: string,
  message: string,
  details?: unknown,
): NextResponse<ErrorEnvelope> =>
  NextResponse.json(
    { error: details === undefined ? { code, message } : { code, message, details } },
    { status },
  );

const asRecord = (value: unknown): Record<string, unknown> =>
  typeof value === 'object' && value !== null ? (value as Record<string, unknown>) : {};

/**
 * Pulls the error code, message and details out of the backend envelope.
 *
 * Both shapes are accepted because the backend is not the only thing that can
 * answer here — a reverse proxy in front of it returns its own body, and the
 * client branches on `error.code` either way. A missing code becomes
 * `UPSTREAM_PROVIDER_ERROR`, which is honest about where the failure happened
 * rather than pretending it was ours.
 */
function upstreamError(body: unknown): {
  code: string;
  message: string;
  details: unknown;
} {
  const record = asRecord(body);
  const error = asRecord(record['error']);
  const code = typeof error['code'] === 'string' ? error['code'] : 'UPSTREAM_PROVIDER_ERROR';
  const message =
    typeof error['message'] === 'string' ? error['message'] : 'Intake could not be completed.';
  return { code, message, details: error['details'] };
}

export async function POST(request: Request): Promise<NextResponse> {
  let payload: unknown;
  try {
    payload = await request.json();
  } catch {
    return fail(400, 'VALIDATION_ERROR', 'Request body must be JSON.');
  }

  if (typeof payload !== 'object' || payload === null) {
    return fail(400, 'VALIDATION_ERROR', 'Request body must be a JSON object.');
  }

  const body = payload as Record<string, unknown>;
  const text = body['text'];
  const rawLocale = body['locale'];
  const rawCountry = body['country_code'];

  if (typeof text !== 'string' || text.trim().length === 0) {
    return fail(400, 'VALIDATION_ERROR', 'text is required.');
  }
  // Checked here as well as upstream so an oversized body never leaves the
  // process. The contract limit is the same on both sides; testing it here is
  // what keeps a 10KB request from being a 10KB round trip that fails late.
  if (text.length > MAX_TEXT_LENGTH) {
    return fail(400, 'VALIDATION_ERROR', `text must be at most ${MAX_TEXT_LENGTH} characters.`);
  }

  const locale = typeof rawLocale === 'string' && rawLocale.length > 0 ? rawLocale : 'en';
  const country =
    typeof rawCountry === 'string' && /^[A-Za-z]{2}$/.test(rawCountry)
      ? rawCountry.toUpperCase()
      : 'IN';

  // The backend rate-limits anonymous intake by IP. Without this header every caller would arrive
  // from this Next.js server's address, and the whole platform would share a single daily bucket —
  // the limit would fire for everyone the moment it fired for anyone. The value is forwarded, not
  // trusted: the backend already documents that X-Forwarded-For is client-controlled and used only
  // for defensive bucketing.
  const forwardedFor = request.headers.get('x-forwarded-for');

  try {
    const upstream = await fetch(`${BACKEND_URL}/v1/intake`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        accept: 'application/json',
        ...(forwardedFor ? { 'X-Forwarded-For': forwardedFor } : {}),
      },
      body: JSON.stringify({ text, locale, country_code: country }),
      signal: AbortSignal.timeout(BACKEND_TIMEOUT_MS),
      // An intake result is per-request. A cached one would show one customer
      // another customer's classification and another customer's expert list.
      cache: 'no-store',
    });

    const data: unknown = await upstream.json();

    if (!upstream.ok) {
      const { code, message, details } = upstreamError(data);
      return fail(upstream.status, code, message, details);
    }

    // The backend wraps every response in `{ success, data }`. The client
    // contract is the inner object, so the envelope is unwrapped once, here,
    // rather than in every component that reads it.
    const envelope = asRecord(data);
    if (envelope['success'] === false) {
      // A 200 that reports failure is the upstream breaking its own envelope
      // contract. Reported as a bad gateway rather than as this route's error,
      // because nothing here can fix it.
      const { code, message, details } = upstreamError(data);
      return fail(502, code, message, details);
    }

    return NextResponse.json(envelope['data'] ?? data, { status: 200 });
  } catch {
    // Connection refused, DNS failure or timeout. A distinct code from a
    // provider error, because the fixes are different: this one means "is the
    // backend running", the other means "is the model provider up".
    return fail(503, 'AI_PLATFORM_UNAVAILABLE', 'The intake service is not reachable.');
  }
}
