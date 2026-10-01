import { createServer, type IncomingMessage, type ServerResponse } from 'node:http';

import { createLocalJWKSet, exportJWK, generateKeyPair, SignJWT } from 'jose';
import { WebSocket } from 'ws';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';

import { TokenVerifier } from './auth.ts';
import { createRealtimeGateway } from './server.ts';
import { HttpConversationStore } from './store.ts';

/**
 * B1 acceptance test: "Gateway survives a restart with messages intact; replay
 * matches the REST contract."
 *
 * The backend is a minimal real HTTP server — participants, replay and append on
 * the same paths the Spring controller serves — so the gateway talks over a real
 * socket to a real service boundary. The gateway is then torn down and rebuilt
 * with a fresh store, and the message must still be there. An in-memory store
 * would lose it; that is exactly the gap this closes.
 */

const ISSUER = 'https://api.popelry.com';
const AUDIENCE = 'popelry-api';
const BOOKING = 'aaaa1111-1111-4111-8111-111111111111';
const SERVICE_TOKEN = 'ai-platform';

interface StoredMessage {
  id: string;
  sender_id: string;
  body: string;
  sequence_no: number;
  created_at: string;
}

/** A stand-in for the backend's `/internal/chat/**` surface. */
function startFakeBackend() {
  const messages: StoredMessage[] = [];
  let seq = 0;

  const server = createServer((req: IncomingMessage, res: ServerResponse) => {
    void (async () => {
      if (req.headers['x-internal-call'] !== SERVICE_TOKEN) {
        res.writeHead(403).end();
        return;
      }
      const url = new URL(req.url ?? '/', 'http://localhost');
      const match = url.pathname.match(/^\/internal\/chat\/bookings\/([^/]+)\/(participants|messages)$/);
      if (!match) {
        res.writeHead(404).end();
        return;
      }
      const conversationId = decodeURIComponent(match[1]!);
      if (conversationId !== BOOKING) {
        res.writeHead(404).end();
        return;
      }

      const send = (status: number, body: unknown) => {
        res.writeHead(status, { 'content-type': 'application/json' });
        res.end(JSON.stringify(body));
      };

      if (match[2] === 'participants') {
        send(200, { participants: ['alice', 'bob'], current_seq: seq });
        return;
      }

      if (req.method === 'GET') {
        const after = Number(url.searchParams.get('after_sequence') ?? 0);
        const limit = Number(url.searchParams.get('limit') ?? 200);
        send(200, messages.filter((m) => m.sequence_no > after).slice(0, limit));
        return;
      }

      // POST append
      const chunks: Buffer[] = [];
      for await (const chunk of req) chunks.push(chunk as Buffer);
      const body = JSON.parse(Buffer.concat(chunks).toString()) as {
        sender_id: string;
        body: string;
      };
      if (body.sender_id !== 'alice' && body.sender_id !== 'bob') {
        send(403, { error: 'not a participant' });
        return;
      }
      const row: StoredMessage = {
        id: `msg-${++seq}`,
        sender_id: body.sender_id,
        body: body.body,
        sequence_no: seq,
        created_at: new Date().toISOString(),
      };
      messages.push(row);
      send(201, row);
    })().catch(() => {
      res.writeHead(500).end();
    });
  });

  return {
    messages,
    listen: () =>
      new Promise<number>((resolve) => {
        server.listen(0, () => {
          const address = server.address();
          resolve(typeof address === 'object' && address !== null ? address.port : 0);
        });
      }),
    close: () => new Promise<void>((resolve) => server.close(() => resolve())),
  };
}

let verifier: TokenVerifier;
let sign: (subject: string) => Promise<string>;
let backend: ReturnType<typeof startFakeBackend>;
let backendPort: number;

beforeAll(async () => {
  const { publicKey, privateKey } = await generateKeyPair('RS256', { extractable: true });
  const jwk = { ...(await exportJWK(publicKey)), kid: 'k', use: 'sig', alg: 'RS256' };
  verifier = new TokenVerifier({
    keySource: createLocalJWKSet({ keys: [jwk] }),
    issuer: ISSUER,
    audience: AUDIENCE,
  });
  sign = (subject) =>
    new SignJWT({ roles: ['CUSTOMER'] })
      .setProtectedHeader({ alg: 'RS256', kid: 'k' })
      .setIssuer(ISSUER)
      .setAudience(AUDIENCE)
      .setSubject(subject)
      .setExpirationTime('5m')
      .sign(privateKey);

  backend = startFakeBackend();
  backendPort = await backend.listen();
});

afterAll(async () => {
  await backend.close();
});

function durableStore(): HttpConversationStore {
  return new HttpConversationStore({
    baseUrl: `http://localhost:${backendPort}`,
    serviceToken: SERVICE_TOKEN,
  });
}

class Client {
  readonly frames: unknown[] = [];
  private waiters: Array<{ predicate: (f: any) => boolean; resolve: (f: any) => void }> = [];

  constructor(readonly socket: WebSocket) {
    socket.on('message', (raw: Buffer) => {
      const frame = JSON.parse(String(raw));
      this.frames.push(frame);
      for (const waiter of [...this.waiters]) {
        if (waiter.predicate(frame)) {
          this.waiters.splice(this.waiters.indexOf(waiter), 1);
          waiter.resolve(frame);
        }
      }
    });
  }

  static async connect(port: number, token: string): Promise<Client> {
    const socket = new WebSocket(`ws://localhost:${port}/v1/ws?token=${encodeURIComponent(token)}`);
    await new Promise<void>((resolve, reject) => {
      socket.on('open', () => resolve());
      socket.on('error', reject);
      socket.on('close', (code) => reject(new Error(`closed before open: ${code}`)));
    });
    return new Client(socket);
  }

  send(frame: unknown): void {
    this.socket.send(JSON.stringify(frame));
  }

  waitFor(predicate: (f: any) => boolean, timeoutMs = 3000): Promise<any> {
    const existing = this.frames.find(predicate);
    if (existing !== undefined) return Promise.resolve(existing);
    return new Promise((resolve, reject) => {
      const timer = setTimeout(() => reject(new Error('timed out waiting for frame')), timeoutMs);
      this.waiters.push({
        predicate,
        resolve: (frame) => {
          clearTimeout(timer);
          resolve(frame);
        },
      });
    });
  }
}

describe('durable gateway (B1)', () => {
  it('persists a message and replays it after a full gateway restart', async () => {
    const first = createRealtimeGateway({ verifier, store: durableStore() });
    const firstPort = await first.listen(0);

    const alice = await Client.connect(firstPort, await sign('alice'));
    const bob = await Client.connect(firstPort, await sign('bob'));
    alice.send({ type: 'resume', conversation_id: BOOKING, last_seq: 0 });
    await alice.waitFor((f) => f.type === 'resumed');
    bob.send({ type: 'resume', conversation_id: BOOKING, last_seq: 0 });
    await bob.waitFor((f) => f.type === 'resumed');

    alice.send({ type: 'message.send', conversation_id: BOOKING, client_id: 'k1', body: 'durable' });
    const delivered = await bob.waitFor((f) => f.type === 'message.new');
    expect(delivered.body).toBe('durable');
    expect(delivered.id).toBe('msg-1');
    expect(delivered.seq).toBe(1);

    // Tear the whole gateway down — new process, new store, empty memory.
    alice.socket.close();
    bob.socket.close();
    await first.close();
    expect(backend.messages).toHaveLength(1);

    const second = createRealtimeGateway({ verifier, store: durableStore() });
    const secondPort = await second.listen(0);
    const bobAgain = await Client.connect(secondPort, await sign('bob'));
    bobAgain.send({ type: 'resume', conversation_id: BOOKING, last_seq: 0 });
    const resumed = await bobAgain.waitFor((f) => f.type === 'resumed');

    // The REST contract: everything after last_seq, oldest first, same sequence numbers.
    expect(resumed.messages.map((m: any) => [m.seq, m.body])).toEqual([[1, 'durable']]);

    bobAgain.socket.close();
    await second.close();
  });

  it('refuses to persist on behalf of a non-participant', async () => {
    const gateway = createRealtimeGateway({ verifier, store: durableStore() });
    const port = await gateway.listen(0);

    // 'mallory' is not in the store's participant list, so ensureJoined refuses
    // the subscription and the send never reaches the store.
    const mallory = await Client.connect(port, await sign('mallory'));
    mallory.send({ type: 'message.send', conversation_id: BOOKING, client_id: 'x', body: 'nope' });
    const error = await mallory.waitFor((f) => f.type === 'error');
    expect(error.code).toBe('FORBIDDEN');
    expect(backend.messages).toHaveLength(1);

    mallory.socket.close();
    await gateway.close();
  });
});
