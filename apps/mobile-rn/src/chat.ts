/**
 * Chat transport for the React Native client — Stage 6, item B4.
 *
 * A deliberate mirror of `apps/web/src/lib/chat.ts`. The two apps do not share a
 * package yet, and the alternative — one implementation noisily imported across
 * app roots — is a build-tooling problem larger than the duplication. The rules
 * are identical because the contract is identical: order by `seq`, de-duplicate by
 * id, resume from the last sequence, throttle typing locally as well as at the
 * server. If the two copies ever disagree, the server's behaviour is authoritative.
 *
 * React Native provides the same `WebSocket` global as the browser, so the socket
 * factory is the one piece that is genuinely portable.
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
  onPresence?: (online: string[]) => void;
  onTyping?: (userId: string, typing: boolean) => void;
  onError?: (code: string, message: string) => void;
  nowMs?: () => number;
}

const OPEN = 1;
const TYPING_THROTTLE_MS = 1000;

const asRecord = (value: unknown): Record<string, unknown> =>
  typeof value === 'object' && value !== null ? (value as Record<string, unknown>) : {};

const asString = (value: unknown, fallback = ''): string =>
  typeof value === 'string' ? value : fallback;

const asNumber = (value: unknown, fallback = 0): number =>
  typeof value === 'number' && Number.isFinite(value) ? value : fallback;

/** Parses the REST list (`{ id, sender_id, body, sequence_no, created_at }`). */
export function parseChatMessages(payload: unknown): ChatMessage[] {
  const rows = Array.isArray(payload)
    ? payload
    : Array.isArray(asRecord(payload)['data'])
      ? (asRecord(payload)['data'] as unknown[])
      : [];

  return rows.flatMap((entry) => {
    const row = asRecord(entry);
    const id = asString(row['id']);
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

function order(messages: Iterable<ChatMessage>): ChatMessage[] {
  const byId = new Map<string, ChatMessage>();
  for (const message of messages) byId.set(message.id, message);
  return [...byId.values()].sort((a, b) => a.seq - b.seq);
}

export class ChatSocket {
  private socket: SocketLike | null = null;
  private readonly messages = new Map<string, ChatMessage>();
  private lastTypingSentAt = Number.NEGATIVE_INFINITY;

  constructor(private readonly options: ChatSocketOptions) {}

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
      this.sendFrame({ type: 'resume', conversation_id: this.options.conversationId, last_seq: this.highestSeq() });
    };
    socket.onmessage = (event) => this.handleRaw(event.data);
    socket.onclose = () => this.options.onStatus?.('closed');
    socket.onerror = () => this.options.onStatus?.('error');
  }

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

  setTyping(typing: boolean): void {
    const now = this.options.nowMs?.() ?? Date.now();
    if (typing && now - this.lastTypingSentAt < TYPING_THROTTLE_MS) return;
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
      case 'message.new':
        this.absorb(frame);
        break;
      case 'resumed': {
        const replayed = frame['messages'];
        if (Array.isArray(replayed)) for (const row of replayed) this.absorb(asRecord(row));
        break;
      }
      case 'presence.snapshot':
        this.options.onPresence?.(
          Array.isArray(frame['online']) ? frame['online'].filter((x): x is string => typeof x === 'string') : [],
        );
        break;
      case 'presence.update': {
        const status = asString(frame['status']);
        this.options.onPresence?.(status === 'online' ? [asString(frame['user_id'])] : []);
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

function defaultSocketFactory(url: string): SocketLike {
  return new WebSocket(url) as unknown as SocketLike;
}

function randomId(): string {
  const cryptoObj = globalThis.crypto;
  if (cryptoObj && typeof cryptoObj.randomUUID === 'function') return cryptoObj.randomUUID();
  return `c-${Math.random().toString(36).slice(2)}-${Date.now()}`;
}
