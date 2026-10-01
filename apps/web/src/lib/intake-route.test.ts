import { afterEach, describe, expect, it, vi } from 'vitest';

import { POST } from '../app/api/ai/intake/route';

/**
 * Tests for the intake proxy.
 *
 * The route is the seam between a browser and an internal service, so the things
 * worth pinning are the ones a browser can trigger: a malformed body, an
 * oversized one, and what a caller learns when the service is down. The upstream
 * error code must survive the hop — clients branch on `error.code`, and a proxy
 * that rewrote it would turn a specific failure into a generic one.
 *
 * Two of these changed when the upstream moved from the AI platform to the Java
 * backend, and both changes are the point rather than maintenance:
 *
 *   - the backend wraps responses in `{ success, data }`, so the envelope is
 *     unwrapped here and the inner object is the client contract;
 *   - the emergency numbers left this file. They are read from `country_config`
 *     by the backend, so the assertion is now that this route does *not* send
 *     them — a front-end diff can no longer ship a wrong ambulance number.
 */

const ENDPOINT = 'http://localhost/api/ai/intake';

const jsonRequest = (body: unknown): Request =>
  new Request(ENDPOINT, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(body),
  });

const upstream = (status: number, body: unknown): Response =>
  new Response(JSON.stringify(body), {
    status,
    headers: { 'content-type': 'application/json' },
  });

/** The shape the backend actually returns, envelope included. */
const envelope = (data: unknown): Response => upstream(200, { success: true, data });

afterEach(() => {
  vi.unstubAllGlobals();
});

describe('POST /api/ai/intake', () => {
  it('rejects a body that is not JSON', async () => {
    const response = await POST(new Request(ENDPOINT, { method: 'POST', body: 'not-json' }));

    expect(response.status).toBe(400);
    await expect(response.json()).resolves.toMatchObject({
      error: { code: 'VALIDATION_ERROR' },
    });
  });

  it('rejects empty text', async () => {
    const response = await POST(jsonRequest({ text: '   ' }));

    expect(response.status).toBe(400);
    await expect(response.json()).resolves.toMatchObject({
      error: { code: 'VALIDATION_ERROR' },
    });
  });

  it('rejects text past the 10k contract limit without calling upstream', async () => {
    const fetchMock = vi.fn<typeof fetch>();
    vi.stubGlobal('fetch', fetchMock);

    const response = await POST(jsonRequest({ text: 'x'.repeat(10_001) }));

    expect(response.status).toBe(400);
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it('unwraps the backend envelope and returns the inner result', async () => {
    // The client contract is the data object, not the transport envelope. If the
    // envelope leaked, every consumer would have to know it exists.
    vi.stubGlobal(
      'fetch',
      vi.fn<typeof fetch>(async () =>
        envelope({
          session_id: 's-1',
          intent: 'auto_troubleshooting',
          disclosure: 'ai_assistant',
          matching: { considered: 3, degraded: false, weights: {}, experts: [] },
        }),
      ),
    );

    const response = await POST(jsonRequest({ text: 'my car is noisy', locale: 'en' }));

    expect(response.status).toBe(200);
    await expect(response.json()).resolves.toMatchObject({
      session_id: 's-1',
      intent: 'auto_troubleshooting',
      disclosure: 'ai_assistant',
    });
  });

  it('posts to the backend intake endpoint, not the AI platform', async () => {
    const fetchMock = vi.fn<typeof fetch>(async () => envelope({ intent: 'general_inquiry' }));
    vi.stubGlobal('fetch', fetchMock);

    await POST(jsonRequest({ text: 'help' }));

    const url = String(fetchMock.mock.calls[0]?.[0]);
    expect(url).toBe('http://localhost:8080/v1/intake');
  });

  it('does not carry emergency numbers, which the backend owns', async () => {
    // This used to be a hard-coded map here. A wrong emergency number is the
    // worst constant the product could ship, and the fix was to stop having one
    // on this side of the hop at all.
    const fetchMock = vi.fn<typeof fetch>(async () =>
      envelope({ intent: 'general_inquiry' }),
    );
    vi.stubGlobal('fetch', fetchMock);

    await POST(jsonRequest({ text: 'help', country_code: 'IN' }));

    const init = fetchMock.mock.calls[0]?.[1] as RequestInit | undefined;
    const sent = JSON.parse(String(init?.body)) as Record<string, unknown>;
    expect(sent['country_code']).toBe('IN');
    expect(sent).not.toHaveProperty('emergency_numbers');
  });

  it('defaults to the primary market when the country is not a 2-letter code', async () => {
    // India, not Singapore: it is the launch market, and a demo that defaulted
    // to the wrong currency puts the wrong prices in front of the audience the
    // product is aimed at.
    const fetchMock = vi.fn<typeof fetch>(async () => envelope({ intent: 'general_inquiry' }));
    vi.stubGlobal('fetch', fetchMock);

    await POST(jsonRequest({ text: 'help', country_code: 'SINGAPORE' }));

    const init = fetchMock.mock.calls[0]?.[1] as RequestInit | undefined;
    const sent = JSON.parse(String(init?.body)) as { country_code: string };
    expect(sent.country_code).toBe('IN');
  });

  it('preserves the upstream error code instead of flattening it', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn<typeof fetch>(async () =>
        upstream(503, {
          success: false,
          error: { code: 'UPSTREAM_PROVIDER_ERROR', message: 'provider down' },
        }),
      ),
    );

    const response = await POST(jsonRequest({ text: 'my car is noisy' }));

    expect(response.status).toBe(503);
    await expect(response.json()).resolves.toMatchObject({
      error: { code: 'UPSTREAM_PROVIDER_ERROR' },
    });
  });

  it('passes the emergency escalation through on a 422', async () => {
    // The one error whose details the client must render: the phone numbers to
    // call. Dropping `details` here would leave an emergency showing a code.
    const escalation = {
      detected: true,
      country_code: 'IN',
      contacts: [
        { service: 'police', number: '112' },
        { service: 'fire', number: '101' },
      ],
      flow_halted: true,
    };
    vi.stubGlobal(
      'fetch',
      vi.fn<typeof fetch>(async () =>
        upstream(422, {
          success: false,
          error: {
            code: 'EMERGENCY_DETECTED',
            message: 'This looks like an emergency.',
            details: { escalation, disclosure: 'ai_assistant' },
          },
        }),
      ),
    );

    const response = await POST(jsonRequest({ text: 'my house is on fire' }));

    expect(response.status).toBe(422);
    await expect(response.json()).resolves.toMatchObject({
      error: {
        code: 'EMERGENCY_DETECTED',
        details: { escalation: { flow_halted: true } },
      },
    });
  });

  it('returns a distinct code when the service cannot be reached at all', async () => {
    // "Is the backend running" and "is the provider up" are different fixes.
    vi.stubGlobal(
      'fetch',
      vi.fn<typeof fetch>(async () => {
        throw new Error('connect ECONNREFUSED 127.0.0.1:8080');
      }),
    );

    const response = await POST(jsonRequest({ text: 'my car is noisy' }));

    expect(response.status).toBe(503);
    await expect(response.json()).resolves.toMatchObject({
      error: { code: 'AI_PLATFORM_UNAVAILABLE' },
    });
  });
});
