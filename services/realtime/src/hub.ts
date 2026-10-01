/**
 * The hub: per-conversation delivery, presence, and the replay buffer.
 *
 * Three properties the exit gate tests, each enforced here rather than hoped
 * for in a client:
 *
 * 1. **Ordered per conversation.** Every message gets a monotonically
 *    increasing `seq` from its conversation's counter. Delivery order is the
 *    counter order, not socket arrival order.
 * 2. **Reconnect without loss.** The hub keeps the last `REPLAY_WINDOW`
 *    messages per conversation. A `resume { last_seq }` replays everything
 *    after that sequence, oldest first.
 * 3. **At-least-once, client de-duplicates.** Replay can overlap live delivery
 *    on a racy reconnect; the server therefore also de-duplicates by
 *    `client_id`, so a retried send never becomes two messages.
 *
 * The hub is storage-backed through `ConversationStore`, an interface — the
 * HTTP backend owns the database, and the first production backing store is a
 * thin HTTP reader over `messages`/`consultations` (sequence numbers already
 * live there). The in-memory store exists for tests and for the local run
 * where no backend is reachable.
 */
import type { GatewayMetrics } from './metrics.ts';
import type {
  CallFrame,
  MessageNewFrame,
  MessageSendFrame,
  PresenceQueryFrame,
  ResumeFrame,
  ServerFrame,
  TypingFrame,
} from './protocol.ts';

/**
 * Largest call-signaling payload the gateway will relay, in serialized characters.
 * An SDP offer on a many-codec client is a few kilobytes; 100 KB is generous and
 * still bounds what one socket can make the gateway fan out to its peers.
 */
const MAX_CALL_PAYLOAD_CHARS = 100_000;

/** What the hub asks a store to persist. The store, not the socket, assigns identity. */
export interface AppendMessage {
  /** Client-generated id, carried through for the client's own de-duplication. */
  client_id: string;
  sender_id: string;
  body: string;
}

/** The identity a store assigns to a persisted message. */
export interface AppendedMessage {
  id: string;
  seq: number;
  created_at: string;
}

export interface ConversationStore {
  /** Participants of a conversation, or null when it does not exist. */
  participants(conversationId: string): Promise<string[] | null>;
  /** Highest sequence number already persisted, 0 when none. */
  currentSeq(conversationId: string): Promise<number>;
  /**
   * Persist one message and return its server-assigned identity. The store owns
   * `id`, `seq` and `created_at` — a durable backend assigns them from its own
   * sequence column, and the hub must not invent an identity the database will
   * disagree with on replay.
   */
  append(conversationId: string, message: AppendMessage): Promise<AppendedMessage>;
  /** Messages strictly after `afterSeq`, oldest first. */
  after(conversationId: string, afterSeq: number, limit: number): Promise<MessageNewFrame[]>;
}

export class InMemoryStore implements ConversationStore {
  private readonly members = new Map<string, string[]>();
  private readonly rows = new Map<string, MessageNewFrame[]>();
  private nextSeq = 0;
  private nextId = 0;

  constructor(private readonly now: () => string = () => new Date().toISOString()) {}

  seed(conversationId: string, participants: string[]): void {
    this.members.set(conversationId, [...participants]);
  }

  async participants(conversationId: string): Promise<string[] | null> {
    return this.members.get(conversationId) ?? null;
  }

  async currentSeq(conversationId: string): Promise<number> {
    const rows = this.rows.get(conversationId);
    return rows && rows.length > 0 ? rows[rows.length - 1]!.seq : 0;
  }

  async append(conversationId: string, message: AppendMessage): Promise<AppendedMessage> {
    // A shared counter, like `messages.sequence_no` — globally increasing, not
    // per-conversation dense. The realtime tests rely on the same property the
    // backend's BIGSERIAL gives them.
    const seq = ++this.nextSeq;
    const id = `m${++this.nextId}`;
    const created_at = this.now();
    const rows = this.rows.get(conversationId) ?? [];
    const frame: MessageNewFrame = {
      type: 'message.new',
      conversation_id: conversationId,
      id,
      client_id: message.client_id,
      sender_id: message.sender_id,
      body: message.body,
      seq,
      created_at,
    };
    rows.push(frame);
    this.rows.set(conversationId, rows);
    return { id, seq, created_at };
  }

  async after(conversationId: string, afterSeq: number, limit: number): Promise<MessageNewFrame[]> {
    const rows = this.rows.get(conversationId) ?? [];
    return rows.filter((row) => row.seq > afterSeq).slice(0, limit);
  }
}

interface Connection {
  /** User id from the (already verified) JWT the handshake carried. */
  userId: string;
  send(frame: ServerFrame): void;
}

export interface HubOptions {
  /**
   * Minimum gap between relayed typing frames for one (conversation, user).
   * A client that sends typing on every keystroke is throttled to at most one
   * frame per interval; peers are never told more often than this. Defaults to
   * 1500 ms, which matches the client-side debounce the UI already uses.
   */
  typingThrottleMs?: number;
  /** Monotonic-ish clock in ms, injectable so the throttle is deterministic in tests. */
  nowMs?: () => number;
  /** Delivery/replay/typing counters. Omitted means no recording. */
  metrics?: GatewayMetrics;
}

export class Hub {
  /** conversation id → open connections of its participants. */
  private readonly connections = new Map<string, Set<Connection>>();
  /** client_id → message id, so a retried send resolves to one delivery. */
  private readonly seenClientIds = new Map<string, string>();
  /** `${conversation_id}:${user_id}` → last relayed typing frame, for the throttle. */
  private readonly lastTyping = new Map<string, { at: number; type: 'typing.start' | 'typing.stop' }>();
  private readonly typingThrottleMs: number;
  private readonly nowMs: () => number;
  private readonly metrics: GatewayMetrics | undefined;

  constructor(
    private readonly store: ConversationStore,
    options: HubOptions = {},
  ) {
    this.typingThrottleMs = options.typingThrottleMs ?? 1500;
    this.nowMs = options.nowMs ?? (() => Date.now());
    this.metrics = options.metrics;
  }

  /**
   * Registers an open connection. The caller has already authenticated the
   * socket (short-lived JWT in the handshake) — the hub only routes.
   */
  join(conversationIds: string[], connection: Connection): void {
    for (const id of conversationIds) {
      let set = this.connections.get(id);
      if (!set) {
        set = new Set();
        this.connections.set(id, set);
      }
      // Idempotent: a client that resumes and then sends must not broadcast
      // presence twice, and `ensureJoined` on every frame must be free.
      if (set.has(connection)) continue;
      set.add(connection);
      this.broadcastPresence(id, connection.userId, 'online');
      // Tell the joiner who is already here. Live `presence.update` only covers
      // people who arrive after you; without this snapshot a client that joins
      // second believes it is alone in the room.
      this.sendPresenceSnapshot(id, connection);
    }
  }

  /**
   * Subscribes a connection to a conversation only if it is a participant.
   *
   * This is the join path the server uses, rather than the raw `join`: a socket
   * carries an identity, not a capability list, so every conversation it wants
   * to hear must be authorized against the store first. Returns false when the
   * conversation is unknown or the user is not in it — the caller decides
   * whether to answer an error or stay silent.
   */
  async ensureJoined(conversationId: string, connection: Connection): Promise<boolean> {
    const participants = await this.store.participants(conversationId);
    if (participants === null || !participants.includes(connection.userId)) return false;
    this.join([conversationId], connection);
    return true;
  }

  leave(conversationIds: string[], connection: Connection): void {
    for (const id of conversationIds) {
      const set = this.connections.get(id);
      // Only a connection that was actually subscribed can go offline; a
      // session that never joined must not be announced as leaving.
      if (!set || !set.delete(connection)) continue;
      if (set.size === 0) this.connections.delete(id);
      this.broadcastPresence(id, connection.userId, 'offline');
    }
  }

  /**
   * Handles one client frame. Returns nothing; everything reaches the client
   * as delivered frames, including errors.
   */
  async handle(
    connection: Connection,
    frame: MessageSendFrame | TypingFrame | CallFrame | ResumeFrame | PresenceQueryFrame,
  ): Promise<void> {
    if (frame.type === 'message.send') {
      await this.deliverSend(connection, frame);
      return;
    }
    if (frame.type === 'presence.query') {
      this.sendPresenceSnapshot(frame.conversation_id, connection);
      return;
    }
    if (
      frame.type === 'call.offer' ||
      frame.type === 'call.answer' ||
      frame.type === 'call.ice' ||
      frame.type === 'call.hangup'
    ) {
      this.relayCall(connection, frame);
      return;
    }
    if (frame.type === 'typing.start' || frame.type === 'typing.stop') {
      // Throttle before relaying: a client typing at speed must not translate
      // its keystrokes into a frame flood for every peer. Dropped frames are
      // silently dropped — typing is best-effort by design and an error per
      // keystroke would be the flood, moved.
      if (!this.allowTyping(frame.conversation_id, connection.userId, frame.type)) {
        this.metrics?.typingThrottled();
        return;
      }
      const typing: TypingFrame = {
        type: frame.type,
        conversation_id: frame.conversation_id,
        user_id: connection.userId,
      };
      this.forEachSubscriber(frame.conversation_id, connection.userId, (peer) => peer.send(typing));
      return;
    }
    // ResumeFrame: a positive guard, because TypingFrame's discriminant is
    // itself a union and TS cannot exclude it by elimination alone.
    if (frame.type === 'resume') {
      await this.replay(connection, frame);
    }
  }

  /**
   * Relays one call-signaling frame to the other participants of the conversation.
   *
   * The sender is excluded, exactly as for typing: an offer is for the peer, and
   * echoing it back would make the client handle its own SDP as a remote one. The
   * frame is validated before relay — a call frame with no id, or a payload large
   * enough to be a denial-of-service vector, is refused rather than forwarded.
   */
  private relayCall(connection: Connection, frame: CallFrame): void {
    if (!frame.call_id || frame.call_id.length > 120) {
      connection.send({
        type: 'error',
        code: 'BAD_FRAME',
        message: 'call frames require a call_id',
      });
      return;
    }
    let serialised: string;
    try {
      serialised = JSON.stringify(frame.payload ?? null);
    } catch {
      connection.send({ type: 'error', code: 'BAD_FRAME', message: 'payload is not serialisable' });
      return;
    }
    if (serialised.length > MAX_CALL_PAYLOAD_CHARS) {
      connection.send({ type: 'error', code: 'BAD_FRAME', message: 'call payload too large' });
      return;
    }
    const relayed: CallFrame = {
      type: frame.type,
      conversation_id: frame.conversation_id,
      call_id: frame.call_id,
      payload: frame.payload ?? null,
      // Stamped here, never taken from the client frame.
      from_user_id: connection.userId,
    };
    this.forEachSubscriber(frame.conversation_id, connection.userId, (peer) =>
      peer.send(relayed),
    );
  }

  /**
   * The typing throttle: at most one relayed typing frame per
   * (conversation, user) per `typingThrottleMs`. A `typing.stop` always passes
   * when the last relayed frame was a `typing.start`, so a burst that gets
   * dropped cannot leave a peer's indicator stuck on.
   */
  private allowTyping(
    conversationId: string,
    userId: string,
    type: 'typing.start' | 'typing.stop',
  ): boolean {
    const key = `${conversationId}:${userId}`;
    const now = this.nowMs();
    const last = this.lastTyping.get(key);
    if (last !== undefined && now - last.at < this.typingThrottleMs) {
      if (type === 'typing.stop' && last.type === 'typing.start') {
        this.lastTyping.set(key, { at: now, type });
        return true;
      }
      return false;
    }
    this.lastTyping.set(key, { at: now, type });
    return true;
  }

  private async deliverSend(connection: Connection, frame: MessageSendFrame): Promise<void> {
    // De-duplicate a retried send by client_id. The reservation happens
    // synchronously, before the first `await`, because the two attempts arrive
    // as two events on the same socket and would otherwise both pass the check
    // while the first is still awaiting the store — a real race, not a
    // theoretical one. A reservation that does not commit is released so the
    // retry can proceed.
    const dedupeKey = `${frame.conversation_id}:${frame.client_id}`;
    if (this.seenClientIds.has(dedupeKey)) return;
    this.seenClientIds.set(dedupeKey, 'PENDING');

    const startedAt = this.nowMs();
    let committed = false;
    try {
      const participants = await this.store.participants(frame.conversation_id);
      if (participants === null) {
        connection.send({ type: 'error', code: 'NOT_FOUND', message: 'No such conversation' });
        return;
      }
      if (!participants.includes(connection.userId)) {
        connection.send({ type: 'error', code: 'FORBIDDEN', message: 'Not a participant' });
        return;
      }

      const appended = await this.store.append(frame.conversation_id, {
        client_id: frame.client_id,
        sender_id: connection.userId,
        body: frame.body,
      });
      this.seenClientIds.set(dedupeKey, appended.id);
      committed = true;

      const delivered: MessageNewFrame = {
        type: 'message.new',
        conversation_id: frame.conversation_id,
        id: appended.id,
        client_id: frame.client_id,
        sender_id: connection.userId,
        body: frame.body,
        seq: appended.seq,
        created_at: appended.created_at,
      };
      // Everyone subscribed to the conversation, including the sender's other
      // devices. Delivery is fan-out; ordering is seq.
      this.forEachSubscriber(frame.conversation_id, null, (peer) => peer.send(delivered));
      this.metrics?.messageDelivered(this.nowMs() - startedAt);
    } finally {
      if (!committed) this.seenClientIds.delete(dedupeKey);
    }
  }

  private async replay(connection: Connection, frame: ResumeFrame): Promise<void> {
    const participants = await this.store.participants(frame.conversation_id);
    if (participants === null || !participants.includes(connection.userId)) {
      connection.send({ type: 'error', code: 'FORBIDDEN', message: 'Not a participant' });
      return;
    }
    const messages = await this.store.after(frame.conversation_id, frame.last_seq, 200);
    connection.send({ type: 'resumed', conversation_id: frame.conversation_id, messages });
    this.metrics?.replayServed(messages.length);
  }

  /** Sends the recipient the user ids already subscribed to the conversation, excluding itself. */
  private sendPresenceSnapshot(conversationId: string, recipient: Connection): void {
    const online = new Set<string>();
    for (const connection of this.connections.get(conversationId) ?? []) {
      if (connection !== recipient) online.add(connection.userId);
    }
    recipient.send({
      type: 'presence.snapshot',
      conversation_id: conversationId,
      online: [...online],
    });
  }

  private forEachSubscriber(
    conversationId: string,
    excludeUserId: string | null,
    fn: (connection: Connection) => void,
  ): void {
    for (const connection of this.connections.get(conversationId) ?? []) {
      if (excludeUserId !== null && connection.userId === excludeUserId) continue;
      fn(connection);
    }
  }

  private broadcastPresence(conversationId: string, userId: string, status: 'online' | 'offline'): void {
    this.forEachSubscriber(conversationId, userId, (peer) =>
      peer.send({ type: 'presence.update', user_id: userId, status }),
    );
  }
}
