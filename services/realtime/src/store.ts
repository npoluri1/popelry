/**
 * Durable conversation store for the realtime gateway — Stage 6, item B1.
 *
 * The gateway's delivery guarantees were tested against an in-memory store, which
 * meant a gateway restart lost every transcript and a `resume` could only replay
 * what the current process happened to have seen. This store makes the gateway
 * stateless: reads and writes go to the backend's `messages` table through
 * `/internal/chat/**`, so the socket and the REST chat surface read the same rows
 * and a reconnect after a deploy replays exactly what a REST replay would.
 *
 * Two properties carried over from the REST contract, because the gateway must
 * not invent its own:
 *
 * - **The database assigns identity.** `id`, `sequence_no` and `created_at` come
 *   back from the insert, not from a counter in this process. Two gateways, or
 *   one gateway and one REST sender, therefore produce one globally ordered
 *   sequence — the same one `GET /v1/bookings/{id}/messages?after_sequence=`
 *   replays.
 * - **Authorization stays server-side.** Participants are read from the backend;
 *   the append endpoint re-checks the sender against the consultation, so a
 *   gateway bug cannot write on behalf of a non-participant.
 *
 * Authentication to `/internal/**` is the shared service token in
 * `X-Internal-Call` (the same control the AI platform uses). A store with no
 * token refuses to be constructed rather than sending unauthenticated calls that
 * the backend answers with 403.
 */
import type { AppendMessage, AppendedMessage, ConversationStore } from './hub.ts';
import { InMemoryStore } from './hub.ts';
import type { MessageNewFrame } from './protocol.ts';

export interface HttpStoreConfig {
  /** Backend base URL, e.g. `http://localhost:8080`. No trailing slash required. */
  baseUrl: string;
  /** Shared service token sent as `X-Internal-Call`. */
  serviceToken: string;
  /** Injectable for tests. Defaults to the global `fetch`. */
  fetchImpl?: typeof fetch;
}

/** A row as `/internal/chat/bookings/{id}/messages` returns it. */
interface InternalMessage {
  id: string;
  sender_id: string;
  body: string | null;
  sequence_no: number;
  created_at: string;
}

export class HttpConversationStore implements ConversationStore {
  private readonly baseUrl: string;
  private readonly serviceToken: string;
  private readonly fetchImpl: typeof fetch;

  constructor(config: HttpStoreConfig) {
    if (!config.baseUrl || config.baseUrl.trim().length === 0) {
      throw new Error('HttpConversationStore requires a backend base URL');
    }
    if (!config.serviceToken || config.serviceToken.trim().length === 0) {
      throw new Error('HttpConversationStore requires a service token');
    }
    this.baseUrl = config.baseUrl.replace(/\/+$/, '');
    this.serviceToken = config.serviceToken;
    this.fetchImpl = config.fetchImpl ?? fetch;
  }

  async participants(conversationId: string): Promise<string[] | null> {
    const response = await this.request('GET', this.path(conversationId, '/participants'));
    if (response.status === 404) return null;
    if (!response.ok) throw await this.failure(response, 'read participants');
    const body = (await response.json()) as { participants: string[] };
    return body.participants;
  }

  async currentSeq(conversationId: string): Promise<number> {
    const response = await this.request('GET', this.path(conversationId, '/participants'));
    if (response.status === 404) return 0;
    if (!response.ok) throw await this.failure(response, 'read sequence');
    const body = (await response.json()) as { current_seq: number };
    return body.current_seq;
  }

  async append(conversationId: string, message: AppendMessage): Promise<AppendedMessage> {
    const response = await this.request('POST', this.path(conversationId, '/messages'), {
      sender_id: message.sender_id,
      body: message.body,
      client_id: message.client_id,
    });
    if (!response.ok) throw await this.failure(response, 'append message');
    const body = (await response.json()) as InternalMessage;
    return { id: body.id, seq: body.sequence_no, created_at: body.created_at };
  }

  async after(conversationId: string, afterSeq: number, limit: number): Promise<MessageNewFrame[]> {
    const query = `?after_sequence=${encodeURIComponent(afterSeq)}&limit=${encodeURIComponent(limit)}`;
    const response = await this.request('GET', this.path(conversationId, '/messages') + query);
    if (response.status === 404) return [];
    if (!response.ok) throw await this.failure(response, 'replay messages');
    const rows = (await response.json()) as InternalMessage[];
    return rows.map((row) => ({
      type: 'message.new',
      conversation_id: conversationId,
      id: row.id,
      // Replayed rows predate this process and carry no client id; a replayed
      // message is not a send attempt, so the field is empty rather than invented.
      client_id: '',
      sender_id: row.sender_id,
      body: row.body ?? '',
      seq: row.sequence_no,
      created_at: row.created_at,
    }));
  }

  private path(conversationId: string, suffix: string): string {
    return `${this.baseUrl}/internal/chat/bookings/${encodeURIComponent(conversationId)}${suffix}`;
  }

  private request(method: 'GET' | 'POST', url: string, body?: unknown): Promise<Response> {
    return this.fetchImpl(url, {
      method,
      headers: {
        'X-Internal-Call': this.serviceToken,
        ...(body === undefined ? {} : { 'content-type': 'application/json' }),
      },
      ...(body === undefined ? {} : { body: JSON.stringify(body) }),
    });
  }

  private async failure(response: Response, action: string): Promise<Error> {
    const text = await response.text().catch(() => '');
    return new Error(
      `backend refused to ${action} (${response.status})${text ? `: ${text.slice(0, 200)}` : ''}`,
    );
  }
}

export interface StoreEnv {
  backendBaseUrl?: string;
  serviceToken?: string;
}

/**
 * Chooses the store from configuration.
 *
 * A configured backend plus token selects the durable store; anything else falls
 * back to the in-memory store so a local `npm run dev` works with no backend,
 * and says so loudly. The gateway never quietly pretends to be durable: the log
 * line names the consequence.
 */
export function storeFromEnv(env: StoreEnv = process.env): ConversationStore {
  const baseUrl = env.backendBaseUrl?.trim();
  const token = env.serviceToken?.trim();
  if (baseUrl && token) {
    return new HttpConversationStore({ baseUrl, serviceToken: token });
  }
  console.warn(
    '[realtime] BACKEND_BASE_URL and INTERNAL_SERVICE_TOKEN are not both set — using the '
      + 'in-memory store. Messages will not survive a restart and replay covers only this process.',
  );
  return new InMemoryStore();
}

