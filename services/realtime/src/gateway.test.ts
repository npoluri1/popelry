import { createLocalJWKSet, exportJWK, generateKeyPair, SignJWT } from 'jose';
import { WebSocket } from 'ws';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';

import { TokenVerifier } from './auth.ts';
import { InMemoryStore } from './hub.ts';
import { createRealtimeGateway } from './server.ts';

/**
 * The Stage 6 exit gate over a real socket: "real-time delivery holds through a
 * network drop. Kill the app mid-conversation and reconnect without message
 * loss." The verifier is a real RS256 verifier backed by a local key set, so the
 * handshake path is exercised with real cryptography, not a stub.
 */

const ISSUER = 'https://api.popelry.com';
const AUDIENCE = 'popelry-api';
const CONVERSATION = 'c1';

let port: number;
let gateway: ReturnType<typeof createRealtimeGateway>;
let sign: (subject: string) => Promise<string>;

beforeAll(async () => {
  const { publicKey, privateKey } = await generateKeyPair('RS256', { extractable: true });
  const jwk = { ...(await exportJWK(publicKey)), kid: 'test-kid', use: 'sig', alg: 'RS256' };
  const verifier = new TokenVerifier({
    keySource: createLocalJWKSet({ keys: [jwk] }),
    issuer: ISSUER,
    audience: AUDIENCE,
  });
  sign = (subject) =>
    new SignJWT({ roles: ['CUSTOMER'] })
      .setProtectedHeader({ alg: 'RS256', kid: 'test-kid' })
      .setIssuer(ISSUER)
      .setAudience(AUDIENCE)
      .setSubject(subject)
      .setExpirationTime('5m')
      .sign(privateKey);

  const store = new InMemoryStore();
  store.seed(CONVERSATION, ['alice', 'bob']);
  gateway = createRealtimeGateway({ verifier, store });
  port = await gateway.listen(0);
});

afterAll(async () => {
  await gateway.close();
});

/**
 * Buffers every frame and resolves waiters over the buffer, so two frames that
 * arrive in one tick cannot slip past a listener registered after the first.
 */
class Client {
  readonly frames: unknown[] = [];
  private readonly waiters: Array<{
    predicate: (frame: any) => boolean;
    resolve: (frame: any) => void;
  }> = [];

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

  static async connect(token: string): Promise<Client> {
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

  waitFor(predicate: (frame: any) => boolean, timeoutMs = 3000): Promise<any> {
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

function closeCode(socket: WebSocket): Promise<number> {
  return new Promise((resolve) => socket.on('close', (code) => resolve(code)));
}

async function join(client: Client): Promise<void> {
  client.send({ type: 'resume', conversation_id: CONVERSATION, last_seq: 0 });
  await client.waitFor((f) => f.type === 'resumed');
}

describe('handshake authentication', () => {
  it('closes an unverifiable socket with 4401', async () => {
    const socket = new WebSocket(`ws://localhost:${port}/v1/ws?token=not-a-real-token`);
    await expect(closeCode(socket)).resolves.toBe(4401);
  });

  it('accepts a verified token', async () => {
    const client = await Client.connect(await sign('alice'));
    client.socket.close();
  });
});

describe('live delivery and reconnect (Stage 6 gate)', () => {
  it('delivers to a peer and replays from the last sequence after a drop', async () => {
    const alice = await Client.connect(await sign('alice'));
    const bob = await Client.connect(await sign('bob'));
    await join(alice);
    await join(bob);

    alice.send({ type: 'message.send', conversation_id: CONVERSATION, client_id: 'k1', body: 'one' });
    const first = await bob.waitFor((f) => f.type === 'message.new');
    expect(first.body).toBe('one');
    expect(first.seq).toBe(1);

    // Bob's app dies after seq 1. While he is gone, Alice sends two more. Alice
    // is subscribed, so her copies land only after the server has sequenced and
    // stored them — awaiting them removes the race before the replay.
    bob.socket.terminate();
    alice.send({ type: 'message.send', conversation_id: CONVERSATION, client_id: 'k2', body: 'two' });
    alice.send({ type: 'message.send', conversation_id: CONVERSATION, client_id: 'k3', body: 'three' });
    await alice.waitFor((f) => f.type === 'message.new' && f.body === 'two');
    await alice.waitFor((f) => f.type === 'message.new' && f.body === 'three');

    const bobAgain = await Client.connect(await sign('bob'));
    bobAgain.send({ type: 'resume', conversation_id: CONVERSATION, last_seq: first.seq });
    const resumed = await bobAgain.waitFor((f) => f.type === 'resumed');
    expect(resumed.messages.map((m: any) => m.body)).toEqual(['two', 'three']);

    alice.socket.close();
    bobAgain.socket.close();
  });

  it('a retried client_id delivers once', async () => {
    const alice = await Client.connect(await sign('alice'));
    const bob = await Client.connect(await sign('bob'));
    await join(alice);
    await join(bob);

    const frame = { type: 'message.send', conversation_id: CONVERSATION, client_id: 'dup', body: 'charged once' };
    alice.send(frame);
    alice.send(frame);
    const delivered = await bob.waitFor((f) => f.type === 'message.new');
    expect(delivered.body).toBe('charged once');

    // A second delivery would carry the next sequence; confirm none arrives.
    const extra = await Promise.race([
      bob.waitFor((f) => f.type === 'message.new' && f.seq > delivered.seq),
      new Promise((resolve) => setTimeout(() => resolve('timeout'), 200)),
    ]);
    expect(extra).toBe('timeout');

    alice.socket.close();
    bob.socket.close();
  });
});
