import { describe, expect, it } from 'vitest';

import { Hub, InMemoryStore, type Connection } from './hub.ts';
import { InMemoryMetrics } from './metrics.ts';
import type {
  MessageNewFrame,
  MessageSendFrame,
  PresenceSnapshotFrame,
  ResumeFrame,
  ServerFrame,
} from './protocol.ts';

/**
 * Stage 6 exit gate, in miniature: "real-time delivery holds through a network
 * drop. Kill the app mid-conversation and reconnect without message loss."
 *
 * Each test drives the hub exactly as the WebSocket server would — frames in,
 * frames out — with no socket involved, so the delivery guarantees are tested
 * without a network.
 */

class FakeConnection implements Connection {
  readonly sent: ServerFrame[] = [];
  constructor(readonly userId: string) {}
  send(frame: ServerFrame): void {
    this.sent.push(frame);
  }
  messages(): MessageNewFrame[] {
    return this.sent.filter((frame): frame is MessageNewFrame => frame.type === 'message.new');
  }
}

function makeHub(...participantIds: string[]): { hub: Hub; store: InMemoryStore } {
  const store = new InMemoryStore();
  store.seed('c1', participantIds);
  return { hub: new Hub(store), store };
}

function sendFrame(clientId: string, body: string): MessageSendFrame {
  return { type: 'message.send', conversation_id: 'c1', client_id: clientId, body };
}

describe('delivery', () => {
  it('fans a message out to every participant and orders by seq', async () => {
    const { hub } = makeHub('alice', 'bob');
    const alice = new FakeConnection('alice');
    const bob = new FakeConnection('bob');
    hub.join(['c1'], alice);
    hub.join(['c1'], bob);

    await hub.handle(alice, sendFrame('k1', 'first'));
    await hub.handle(bob, sendFrame('k2', 'second'));

    const bobCopy = bob.messages();
    expect(bobCopy.map((m) => m.body)).toEqual(['first', 'second']);
    expect(bobCopy.map((m) => m.seq)).toEqual([1, 2]);
    // The sender's other devices see it too — fan-out includes the sender.
    expect(alice.messages().map((m) => m.body)).toEqual(['first', 'second']);
  });

  it('a retried send with the same client_id delivers once', async () => {
    const { hub } = makeHub('alice', 'bob');
    const alice = new FakeConnection('alice');
    const bob = new FakeConnection('bob');
    hub.join(['c1'], alice);
    hub.join(['c1'], bob);

    await hub.handle(alice, sendFrame('k1', 'charged once'));
    // The retry: same client_id, e.g. after an app kill before the ack landed.
    await hub.handle(alice, sendFrame('k1', 'charged once'));

    expect(bob.messages()).toHaveLength(1);
    expect(bob.messages()[0]!.body).toBe('charged once');
  });
});

describe('authorization', () => {
  it('a stranger cannot send into a conversation', async () => {
    const { hub } = makeHub('alice', 'bob');
    const stranger = new FakeConnection('mallory');
    hub.join(['c1'], stranger);

    await hub.handle(stranger, sendFrame('k1', 'hello?'));

    // The join also emits a presence snapshot; the refusal is the error frame.
    expect(stranger.sent).toContainEqual(
      expect.objectContaining({ type: 'error', code: 'FORBIDDEN' }),
    );
  });

  it('resume for a conversation you are not in is refused', async () => {
    const { hub } = makeHub('alice', 'bob');
    const stranger = new FakeConnection('mallory');
    hub.join(['c1'], stranger);

    const resume: ResumeFrame = { type: 'resume', conversation_id: 'c1', last_seq: 0 };
    await hub.handle(stranger, resume);

    expect(stranger.sent).toContainEqual(
      expect.objectContaining({ type: 'error', code: 'FORBIDDEN' }),
    );
  });
});

describe('reconnect without loss', () => {
  it('resume replays everything after the last seq the client saw', async () => {
    const { hub, store } = makeHub('alice', 'bob');
    const alice = new FakeConnection('alice');
    const bob = new FakeConnection('bob');
    hub.join(['c1'], alice);
    hub.join(['c1'], bob);

    await hub.handle(alice, sendFrame('k1', 'one'));
    await hub.handle(bob, sendFrame('k2', 'two'));
    await hub.handle(alice, sendFrame('k3', 'three'));

    // Bob's connection drops after rendering seq 1. Messages two and three
    // must come back, oldest first.
    const reconnected = new FakeConnection('bob');
    hub.join(['c1'], reconnected);
    const resume: ResumeFrame = { type: 'resume', conversation_id: 'c1', last_seq: 1 };
    await hub.handle(reconnected, resume);

    const resumed = reconnected.sent.find((frame) => frame.type === 'resumed');
    expect(resumed).toBeDefined();
    if (resumed?.type !== 'resumed') return;
    expect(resumed.messages.map((m) => [m.seq, m.body])).toEqual([
      [2, 'two'],
      [3, 'three'],
    ]);
    // Nothing was lost: the store still holds all three, in order.
    expect(await store.after('c1', 0, 200)).toHaveLength(3);
  });

  it('resume from 0 replays the whole conversation', async () => {
    const { hub } = makeHub('alice', 'bob');
    const alice = new FakeConnection('alice');
    hub.join(['c1'], alice);
    await hub.handle(alice, sendFrame('k1', 'one'));
    await hub.handle(alice, sendFrame('k2', 'two'));

    const fresh = new FakeConnection('bob');
    hub.join(['c1'], fresh);
    await hub.handle(fresh, { type: 'resume', conversation_id: 'c1', last_seq: 0 });

    const resumed = fresh.sent.find((frame) => frame.type === 'resumed');
    if (resumed?.type !== 'resumed') return expect.unreachable();
    expect(resumed.messages).toHaveLength(2);
  });
});

describe('presence and typing', () => {
  it('join and leave broadcast presence to peers already connected', async () => {
    const { hub } = makeHub('alice', 'bob');
    const alice = new FakeConnection('alice');
    const bob = new FakeConnection('bob');

    hub.join(['c1'], alice);
    hub.join(['c1'], bob);

    // Alice was connected when Bob joined, so Alice hears Bob come online.
    // (Learning who is already online is a snapshot concern; live joins are
    // what the protocol carries.)
    const statuses = alice.sent
      .filter((frame) => frame.type === 'presence.update')
      .map((frame) => (frame.type === 'presence.update' ? [frame.user_id, frame.status] : null));
    expect(statuses).toContainEqual(['bob', 'online']);

    hub.leave(['c1'], alice);
    const afterLeave = bob.sent
      .filter((frame) => frame.type === 'presence.update')
      .map((frame) => (frame.type === 'presence.update' ? [frame.user_id, frame.status] : null));
    expect(afterLeave).toContainEqual(['alice', 'offline']);
  });

  it('typing frames reach peers but not the typer', async () => {
    const { hub } = makeHub('alice', 'bob');
    const alice = new FakeConnection('alice');
    const bob = new FakeConnection('bob');
    hub.join(['c1'], alice);
    hub.join(['c1'], bob);

    await hub.handle(alice, { type: 'typing.start', conversation_id: 'c1', user_id: 'alice' });

    expect(bob.sent.some((frame) => frame.type === 'typing.start')).toBe(true);
    expect(alice.sent.some((frame) => frame.type === 'typing.start')).toBe(false);
  });
});

describe('presence snapshot (B3)', () => {
  function snapshots(connection: FakeConnection): PresenceSnapshotFrame[] {
    return connection.sent.filter(
      (frame): frame is PresenceSnapshotFrame => frame.type === 'presence.snapshot',
    );
  }

  it('a joining client is told who is already online', async () => {
    const { hub } = makeHub('alice', 'bob');
    const alice = new FakeConnection('alice');
    const bob = new FakeConnection('bob');

    hub.join(['c1'], alice);
    hub.join(['c1'], bob);

    // Alice joined an empty room, so her snapshot is empty...
    expect(snapshots(alice)[0]?.online).toEqual([]);
    // ...and Bob learns Alice was already here, which live updates cannot tell him.
    expect(snapshots(bob)[0]?.online).toEqual(['alice']);
  });

  it('an explicit presence.query returns the current snapshot', async () => {
    const { hub } = makeHub('alice', 'bob');
    const alice = new FakeConnection('alice');
    const bob = new FakeConnection('bob');
    hub.join(['c1'], alice);
    hub.join(['c1'], bob);

    await hub.handle(alice, { type: 'presence.query', conversation_id: 'c1' });

    // The latest snapshot Alice received names Bob.
    const last = snapshots(alice).at(-1);
    expect(last?.online).toEqual(['bob']);
  });
});

describe('gateway observability (B5)', () => {
  it('records deliveries, latency, replays and throttled typing frames', async () => {
    const store = new InMemoryStore();
    store.seed('c1', ['alice', 'bob']);
    const metrics = new InMemoryMetrics();
    const hub = new Hub(store, { metrics, typingThrottleMs: 1500, nowMs: () => 0 });
    const alice = new FakeConnection('alice');
    const bob = new FakeConnection('bob');
    hub.join(['c1'], alice);
    hub.join(['c1'], bob);

    await hub.handle(alice, sendFrame('k1', 'one'));
    await hub.handle(alice, sendFrame('k2', 'two'));
    // Two typing frames in the same instant: one relayed, one throttled.
    await hub.handle(alice, { type: 'typing.start', conversation_id: 'c1', user_id: 'alice' });
    await hub.handle(alice, { type: 'typing.start', conversation_id: 'c1', user_id: 'alice' });
    await hub.handle(bob, { type: 'resume', conversation_id: 'c1', last_seq: 0 });

    const snapshot = metrics.snapshot();
    expect(snapshot.messages_delivered).toBe(2);
    expect(snapshot.delivery_latency_ms.count).toBe(2);
    expect(snapshot.typing_throttled).toBe(1);
    expect(snapshot.deliveries_replayed).toBe(1);
    expect(snapshot.messages_replayed).toBe(2);
  });
});

describe('typing throttle (A4)', () => {
  function hubWithClock(participants: string[]): { hub: Hub; clock: { now: number } } {
    const store = new InMemoryStore();
    store.seed('c1', participants);
    const clock = { now: 1_000 };
    const hub = new Hub(store, {
      typingThrottleMs: 1500,
      nowMs: () => clock.now,
    });
    return { hub, clock };
  }

  function typingCount(bob: FakeConnection, type: 'typing.start' | 'typing.stop'): number {
    return bob.sent.filter((frame) => frame.type === type).length;
  }

  it('drops a flood of typing frames from one client', async () => {
    const { hub } = hubWithClock(['alice', 'bob']);
    const alice = new FakeConnection('alice');
    const bob = new FakeConnection('bob');
    hub.join(['c1'], alice);
    hub.join(['c1'], bob);

    for (let i = 0; i < 20; i++) {
      await hub.handle(alice, { type: 'typing.start', conversation_id: 'c1', user_id: 'alice' });
    }

    // 20 keystrokes → 1 relayed frame.
    expect(typingCount(bob, 'typing.start')).toBe(1);
  });

  it('relays again once the interval has passed', async () => {
    const { hub, clock } = hubWithClock(['alice', 'bob']);
    const alice = new FakeConnection('alice');
    const bob = new FakeConnection('bob');
    hub.join(['c1'], alice);
    hub.join(['c1'], bob);

    await hub.handle(alice, { type: 'typing.start', conversation_id: 'c1', user_id: 'alice' });
    clock.now += 1600;
    await hub.handle(alice, { type: 'typing.start', conversation_id: 'c1', user_id: 'alice' });

    expect(typingCount(bob, 'typing.start')).toBe(2);
  });

  it('a stop always clears a peer indicator even mid-throttle', async () => {
    const { hub } = hubWithClock(['alice', 'bob']);
    const alice = new FakeConnection('alice');
    const bob = new FakeConnection('bob');
    hub.join(['c1'], alice);
    hub.join(['c1'], bob);

    await hub.handle(alice, { type: 'typing.start', conversation_id: 'c1', user_id: 'alice' });
    await hub.handle(alice, { type: 'typing.stop', conversation_id: 'c1', user_id: 'alice' });

    expect(typingCount(bob, 'typing.start')).toBe(1);
    expect(typingCount(bob, 'typing.stop')).toBe(1);
  });

  it('throttles each user independently — a flood from one peer does not affect another', async () => {
    const { hub } = hubWithClock(['alice', 'bob', 'carol']);
    const alice = new FakeConnection('alice');
    const bob = new FakeConnection('bob');
    const carol = new FakeConnection('carol');
    hub.join(['c1'], alice);
    hub.join(['c1'], bob);
    hub.join(['c1'], carol);

    for (let i = 0; i < 10; i++) {
      await hub.handle(alice, { type: 'typing.start', conversation_id: 'c1', user_id: 'alice' });
    }
    await hub.handle(bob, { type: 'typing.start', conversation_id: 'c1', user_id: 'bob' });

    // Carol hears one from Alice (throttled) and one from Bob (own bucket).
    const starts = carol.sent.filter((frame) => frame.type === 'typing.start');
    expect(starts.map((f) => (f.type === 'typing.start' ? f.user_id : null)).sort()).toEqual([
      'alice',
      'bob',
    ]);
  });
});

describe('call signaling (C2)', () => {
  function callFrames(connection: FakeConnection) {
    return connection.sent.filter((frame) => frame.type.startsWith('call.'));
  }

  it('relays an offer to the peer and stamps the sender, which a client cannot spoof', async () => {
    const { hub } = makeHub('alice', 'bob');
    const alice = new FakeConnection('alice');
    const bob = new FakeConnection('bob');
    hub.join(['c1'], alice);
    hub.join(['c1'], bob);

    await hub.handle(alice, {
      type: 'call.offer',
      conversation_id: 'c1',
      call_id: 'call-1',
      payload: { sdp: 'v=0' },
      // A malicious client trying to impersonate Bob. The hub must overwrite this.
      from_user_id: 'bob',
    });

    const relayed = callFrames(bob)[0];
    expect(relayed?.type).toBe('call.offer');
    expect(relayed?.from_user_id).toBe('alice');
    expect((relayed as { payload: { sdp: string } }).payload).toEqual({ sdp: 'v=0' });
    // The sender never receives its own signal.
    expect(callFrames(alice)).toHaveLength(0);
  });

  it('relays answer, ice and hangup alike', async () => {
    const { hub } = makeHub('alice', 'bob');
    const alice = new FakeConnection('alice');
    const bob = new FakeConnection('bob');
    hub.join(['c1'], alice);
    hub.join(['c1'], bob);

    await hub.handle(bob, {
      type: 'call.answer',
      conversation_id: 'c1',
      call_id: 'call-1',
      payload: { sdp: 'v=0-answer' },
    });
    await hub.handle(bob, {
      type: 'call.ice',
      conversation_id: 'c1',
      call_id: 'call-1',
      payload: { candidate: 'candidate:1' },
    });
    await hub.handle(bob, {
      type: 'call.hangup',
      conversation_id: 'c1',
      call_id: 'call-1',
      payload: { reason: 'done' },
    });

    expect(callFrames(alice).map((f) => f.type)).toEqual([
      'call.answer',
      'call.ice',
      'call.hangup',
    ]);
  });

  it('refuses a call frame without a call id instead of relaying it', async () => {
    const { hub } = makeHub('alice', 'bob');
    const alice = new FakeConnection('alice');
    const bob = new FakeConnection('bob');
    hub.join(['c1'], alice);
    hub.join(['c1'], bob);

    await hub.handle(alice, {
      type: 'call.offer',
      conversation_id: 'c1',
      call_id: '',
      payload: { sdp: 'v=0' },
    });

    expect(callFrames(bob)).toHaveLength(0);
    expect(alice.sent.some((frame) => frame.type === 'error')).toBe(true);
  });

  it('refuses an oversized payload rather than fanning it out', async () => {
    const { hub } = makeHub('alice', 'bob');
    const alice = new FakeConnection('alice');
    const bob = new FakeConnection('bob');
    hub.join(['c1'], alice);
    hub.join(['c1'], bob);

    await hub.handle(alice, {
      type: 'call.ice',
      conversation_id: 'c1',
      call_id: 'call-1',
      payload: { candidate: 'x'.repeat(100_001) },
    });

    expect(callFrames(bob)).toHaveLength(0);
    expect(alice.sent.some((frame) => frame.type === 'error')).toBe(true);
  });
});
