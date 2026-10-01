import { describe, expect, it, vi } from 'vitest';

import { HttpConversationStore, storeFromEnv } from './store.ts';

/**
 * B1 — the durable store. The backend is a fake `fetch` here: what is under test
 * is the gateway's side of the contract — the paths, the service-token header,
 * the mapping onto the wire frames — not the backend, which has its own suite.
 */

function jsonResponse(status: number, body: unknown): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { 'content-type': 'application/json' },
  });
}

function store(fetchImpl: typeof fetch): HttpConversationStore {
  return new HttpConversationStore({
    baseUrl: 'http://localhost:8080/',
    serviceToken: 'ai-platform',
    fetchImpl,
  });
}

describe('HttpConversationStore', () => {
  it('reads participants and sends the service token', async () => {
    const fetchImpl = vi.fn(async () =>
      jsonResponse(200, { participants: ['u1', 'u2'], current_seq: 7 }),
    ) as unknown as typeof fetch;

    const participants = await store(fetchImpl).participants('booking-1');

    expect(participants).toEqual(['u1', 'u2']);
    const [url, init] = (fetchImpl as any).mock.calls[0];
    expect(url).toBe('http://localhost:8080/internal/chat/bookings/booking-1/participants');
    expect((init.headers as Record<string, string>)['X-Internal-Call']).toBe('ai-platform');
  });

  it('treats a missing conversation as null, not an error', async () => {
    const fetchImpl = vi.fn(async () => new Response('', { status: 404 })) as unknown as typeof fetch;
    await expect(store(fetchImpl).participants('nope')).resolves.toBeNull();
  });

  it('reads the current sequence', async () => {
    const fetchImpl = vi.fn(async () =>
      jsonResponse(200, { participants: ['u1'], current_seq: 42 }),
    ) as unknown as typeof fetch;
    await expect(store(fetchImpl).currentSeq('b')).resolves.toBe(42);
  });

  it('appends and returns the database-assigned identity', async () => {
    const fetchImpl = vi.fn(async () =>
      jsonResponse(201, { id: 'msg-1', sequence_no: 11, created_at: '2026-10-01T10:00:00Z' }),
    ) as unknown as typeof fetch;

    const appended = await store(fetchImpl).append('b', {
      client_id: 'k1',
      sender_id: 'u1',
      body: 'hello',
    });

    expect(appended).toEqual({ id: 'msg-1', seq: 11, created_at: '2026-10-01T10:00:00Z' });
    const [, init] = (fetchImpl as any).mock.calls[0];
    expect(init.method).toBe('POST');
    expect(JSON.parse(init.body)).toEqual({ sender_id: 'u1', body: 'hello', client_id: 'k1' });
  });

  it('maps replayed rows onto message frames, oldest first as received', async () => {
    const fetchImpl = vi.fn(async () =>
      jsonResponse(200, [
        { id: 'a', sender_id: 'u1', body: 'one', sequence_no: 2, created_at: 't2' },
        { id: 'b', sender_id: 'u2', body: 'two', sequence_no: 3, created_at: 't3' },
      ]),
    ) as unknown as typeof fetch;

    const frames = await store(fetchImpl).after('b', 1, 200);

    expect(frames.map((f) => [f.seq, f.body])).toEqual([
      [2, 'one'],
      [3, 'two'],
    ]);
    expect(frames[0]!.conversation_id).toBe('b');
    expect(frames[0]!.client_id).toBe('');
  });

  it('surfaces a backend refusal as a thrown error rather than an empty replay', async () => {
    const fetchImpl = vi.fn(async () => new Response('forbidden', { status: 403 })) as unknown as typeof fetch;
    await expect(store(fetchImpl).after('b', 0, 200)).rejects.toThrow(/403/);
  });
});

describe('storeFromEnv', () => {
  it('chooses the durable store when both backend URL and token are set', () => {
    const chosen = storeFromEnv({ backendBaseUrl: 'http://localhost:8080', serviceToken: 'tok' });
    expect(chosen.constructor.name).toBe('HttpConversationStore');
  });

  it('falls back to the in-memory store and says so otherwise', () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
    const chosen = storeFromEnv({});
    expect(chosen.constructor.name).toBe('InMemoryStore');
    expect(warn).toHaveBeenCalled();
    warn.mockRestore();
  });
});

describe('HttpConversationStore construction', () => {
  it('refuses to build without a service token', () => {
    expect(() => new HttpConversationStore({ baseUrl: 'http://x', serviceToken: '' })).toThrow();
  });
});
