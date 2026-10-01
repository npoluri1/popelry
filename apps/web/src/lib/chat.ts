/**
 * Chat transport for the browser — Stage 6, item B4.
 *
 * The client half of the realtime contract in `services/realtime/src/protocol.ts`.
 * It is deliberately transport-shaped and framework-free: it owns the socket, the
 * replay cursor and the ordering rules, and knows nothing about React. That is
 * what makes it testable without a browser, and it is why the same rules can be
 * mirrored in the React Native client without a second implementation of the hard
 * part.
 *
 * Three rules it must not get wrong, because each is a user-visible bug:
 *
 * 1. **Order by `seq`, not arrival.** A reconnect can deliver a replayed message
 *    after a live one. Rendering in arrival order shows the conversation scrambled.
 * 2. **De-duplicate by id.** Delivery is at-least-once; replay overlaps live
 *    delivery on a racy reconnect. The same message must not appear twice.
 * 3. **Resume from the last sequence, not from the start.** The server replays
 *    everything after `last_seq`; sending 0 every time re-downloads the whole
 *    conversation on every network blip.
 */

export type ChatMessage = {
  id: string;
  clientId: string;
  senderId: string;
  body: string;
  seq: number;
  createdAt: string;
};

export type ChatStatus = 'idle' | 'connecting' | 'open' | 'closed' | 'error';

export type PresenceEvent = {
  online: string[];
};

/** The subset of the DOM `WebSocket` this module uses, so a test can supply its own. */
export interface SocketLike {
  onopen: (() => void) | null;
  onmessage: ((event: { data: unknown }) => void) | null;
  onclose: (() => void) | null;
  onerror: (() => void) | null;
  send(data: string): void;
  close(): void;
  readyState: number;
}

export interface ChatSocketOptions {
  url: string;
  token: string;
  conversationId: string;
  socketFactory?: (url: string) => SocketLike;
  onChange?: (messages: readonly ChatMessage[]) => void;
  onStatus?: (status: ChatStatus) => void;
  onPresence?: (event: PresenceEvent) => void;
  onTyping?: (userId: string, typing: boolean) => void;
  onError?: (code: string, message: string) => void;
  /** Injectable clock for deterministic typing-throttle tests. */
  nowMs?: () => number;
}

const asRecord = (value: unknown): Record<string, unknown> =>
  typeof value === 'object' && value !== null ? (value as Record<string, unknown>) : {};

const asString = (value: unknown, fallback = ''): string =>
  typeof value === 'string' ? value : fallback;

const asNumber = (value: unknown, fallback = 0): number =>
  typeof value === 'number' && Number.isFinite(value) ? value : fallback;

/** Parses the REST list (`{ id, sender_id, body, sequence_no, created_at }`) into messages. */
export function parseChatMessages(payload: unknown): ChatMessage[] {
  const rows = Array.isArray(payload)
    ? payload
    : Array.isArray(asRecord(payload)['data'])
      ? (asRecord(payload)['data'] as unknown[])
      : [];

  return rows.flatMap((entry) => {
    const row = asRecord(entry);
    const id = asString(row['id']);
    // A message with no id cannot be de-duplicated or keyed; drop it rather than
    // render a row that will duplicate on the next replay.
    if (id.length === 0) return [];
    return [
      {
        id,
        clientId: asString(row['client_id']),
        senderId: asString(row['sender_id']),
        body: asString(row['body']),
        seq: asNumber(row['sequence_no']),
        createdAt: asString(row['created_at']),
      },
    ];
  });
}

/** Ordered by sequence, newest last — the only order worth rendering. */
function order(messages: Iterable<ChatMessage>): ChatMessage[] {
  const byId = new Map<string, ChatMessage>();
  for (const message of messages) byId.set(message.id, message);
  return [...byId.values()].sort((a, b) => a.seq - b.seq);
}

export class ChatSocket {
  private socket: SocketLike | null = null;
  private readonly messages = new Map<string, ChatMessage>();
  private lastTypingSentAt = Number.NEGATIVE_INFINITY;
  private readonly typingThrottleMs: number;

  constructor(private readonly options: ChatSocketOptions) {
    this.typingThrottleMs = 1000;
  }

  /** The conversation so far, ordered. */
  get conversation(): ChatMessage[] {
    return order(this.messages.values());
  }

  connect(): void {
    this.options.onStatus?.('connecting');
    const factory = this.options.socketFactory ?? defaultSocketFactory;
    const socket = factory(this.options.url);
    this.socket = socket;

    socket.onopen = () => {
      this.options.onStatus?.('open');
      // Resume from the newest message we already hold, so a reconnect costs one
      // round trip of the gap rather than the whole conversation.
      this.sendFrame({ type: 'resume', conversation_id: this.options.conversationId, last_seq: this.highestSeq() });
    };

    socket.onmessage = (event) => this.handleRaw(event.data);
    socket.onclose = () => this.options.onStatus?.('closed');
    socket.onerror = () => this.options.onStatus?.('error');
  }

  /**
   * Sends a message. Returns the client id so the caller can reconcile an
   * optimistic row; the server echoes the same `client_id` on `message.new`.
   */
  send(body: string): string | null {
    const trimmed = body.trim();
    if (trimmed.length === 0 || this.socket === null || this.socket.readyState !== OPEN) return null;
    const clientId = randomId();
    this.sendFrame({
      type: 'message.send',
      conversation_id: this.options.conversationId,
      client_id: clientId,
      body: trimmed,
    });
    return clientId;
  }

  /**
   * Throttled client-side as well as server-side. The server drops the excess, but
   * sending a frame per keystroke is still a frame per keystroke on the customer's
   * data plan; the local throttle is the courtesy, the server's is the guarantee.
   */
  setTyping(typing: boolean): void {
    const now = this.options.nowMs?.() ?? Date.now();
    if (typing && now - this.lastTypingSentAt < this.typingThrottleMs) return;
    this.lastTypingSentAt = now;
    this.sendFrame({
      type: typing ? 'typing.start' : 'typing.stop',
      conversation_id: this.options.conversationId,
      user_id: '',
    });
  }

  disconnect(): void {
    this.socket?.close();
    this.socket = null;
    this.options.onStatus?.('closed');
  }

  // ------------------------------------------------------------------ internals

  private sendFrame(frame: unknown): void {
    if (this.socket === null || this.socket.readyState !== OPEN) return;
    this.socket.send(JSON.stringify(frame));
  }

  private highestSeq(): number {
    let highest = 0;
    for (const message of this.messages.values()) {
      if (message.seq > highest) highest = message.seq;
    }
    return highest;
  }

  private handleRaw(data: unknown): void {
    let parsed: unknown;
    try {
      parsed = typeof data === 'string' ? JSON.parse(data) : JSON.parse(String(data));
    } catch {
      return;
    }
    const frame = asRecord(parsed);

    switch (frame['type']) {
      case 'message.new': {
        this.absorb(frame);
        break;
      }
      case 'resumed': {
        const replayed = frame['messages'];
        if (Array.isArray(replayed)) for (const row of replayed) this.absorb(asRecord(row));
        break;
      }
      case 'presence.snapshot': {
        const online = Array.isArray(frame['online']) ? frame['online'].filter((x): x is string => typeof x === 'string') : [];
        this.options.onPresence?.({ online });
        break;
      }
      case 'presence.update': {
        const userId = asString(frame['user_id']);
        const status = asString(frame['status']);
        // A single update is a one-person delta; the caller merges it.
        this.options.onPresence?.({ online: status === 'online' ? [userId] : [] });
        break;
      }
      case 'typing.start':
        this.options.onTyping?.(asString(frame['user_id']), true);
        break;
      case 'typing.stop':
        this.options.onTyping?.(asString(frame['user_id']), false);
        break;
      case 'error':
        this.options.onError?.(asString(frame['code'], 'INTERNAL_ERROR'), asString(frame['message']));
        break;
      default:
        break;
    }
  }

  /** Normalises a wire frame into a `ChatMessage` and merges it. */
  private absorb(frame: Record<string, unknown>): void {
    const id = asString(frame['id']);
    if (id.length === 0) return;
    this.messages.set(id, {
      id,
      clientId: asString(frame['client_id']),
      senderId: asString(frame['sender_id']),
      body: asString(frame['body']),
      seq: asNumber(frame['seq']),
      createdAt: asString(frame['created_at']),
    });
    this.options.onChange?.(this.conversation);
  }
}

const OPEN = 1;

function defaultSocketFactory(url: string): SocketLike {
  return new WebSocket(url) as unknown as SocketLike;
}

function randomId(): string {
  const cryptoObj = globalThis.crypto;
  if (cryptoObj && typeof cryptoObj.randomUUID === 'function') return cryptoObj.randomUUID();
  return `c-${Math.random().toString(36).slice(2)}-${Date.now()}`;
}
