/**
 * The wire protocol, from API_SPEC §11.
 *
 * Every event is an object with a `type` and a payload. The server tags each
 * delivered message with `seq` — the per-conversation sequence number the
 * client stores and sends back on reconnect as `last_seq`. That one field is
 * the whole replay contract: ordered per conversation, at-least-once delivery,
 * client de-duplicates by id.
 *
 * The client never computes state. `booking.updated` carries the new state and
 * the client renders it — the same server-decides rule the REST API follows.
 */

export interface MessageSendFrame {
  type: 'message.send';
  conversation_id: string;
  /** Client-generated id (uuid). Two sends with one id deliver once. */
  client_id: string;
  body: string;
  reply_to_id?: string;
}

export interface MessageNewFrame {
  type: 'message.new';
  conversation_id: string;
  id: string;
  client_id: string;
  sender_id: string;
  body: string;
  seq: number;
  created_at: string;
}

export interface TypingFrame {
  type: 'typing.start' | 'typing.stop';
  conversation_id: string;
  user_id: string;
}

export interface PresenceFrame {
  type: 'presence.update';
  user_id: string;
  status: 'online' | 'offline';
}

export interface PresenceSnapshotFrame {
  type: 'presence.snapshot';
  conversation_id: string;
  /** User ids already subscribed to the conversation, excluding the recipient. */
  online: string[];
}

export interface PresenceQueryFrame {
  type: 'presence.query';
  conversation_id: string;
}

export interface BookingUpdatedFrame {
  type: 'booking.updated';
  booking_id: string;
  state: string;
}

/**
 * Call signaling — Stage 7, item C2.
 *
 * The gateway does not terminate media. It relays the four WebRTC handshake frames
 * between the participants of a conversation so the clients can negotiate a peer
 * connection directly (or through a managed SFU). `payload` — an SDP offer/answer, an
 * ICE candidate, or a hangup reason — is opaque here and relayed untouched: parsing
 * SDP in the signaling layer would couple it to a codec and buy nothing.
 *
 * `from_user_id` is stamped by the server on relay and is never read from a client
 * frame. A client that could set it could impersonate the other party in the
 * handshake.
 */
export interface CallFrame {
  type: 'call.offer' | 'call.answer' | 'call.ice' | 'call.hangup';
  conversation_id: string;
  call_id: string;
  payload: unknown;
  /** Set by the server only. */
  from_user_id?: string;
}

export interface ResumeFrame {
  type: 'resume';
  conversation_id: string;
  /** The last sequence the client rendered. Everything after it is replayed. */
  last_seq: number;
}

export interface ResumedFrame {
  type: 'resumed';
  conversation_id: string;
  /** Replayed messages, oldest first. */
  messages: MessageNewFrame[];
}

export interface ErrorFrame {
  type: 'error';
  code: string;
  message: string;
}

/** Server → client. */
export type ServerFrame =
  | MessageNewFrame
  | TypingFrame
  | PresenceFrame
  | PresenceSnapshotFrame
  | BookingUpdatedFrame
  | CallFrame
  | ResumedFrame
  | ErrorFrame;

/** Client → server. */
export type ClientFrame =
  | MessageSendFrame
  | TypingFrame
  | CallFrame
  | ResumeFrame
  | PresenceQueryFrame;

export function isClientFrame(value: unknown): value is ClientFrame {
  if (typeof value !== 'object' || value === null) return false;
  const type = (value as Record<string, unknown>)['type'];
  return (
    type === 'message.send' ||
    type === 'typing.start' ||
    type === 'typing.stop' ||
    type === 'call.offer' ||
    type === 'call.answer' ||
    type === 'call.ice' ||
    type === 'call.hangup' ||
    type === 'resume' ||
    type === 'presence.query'
  );
}
