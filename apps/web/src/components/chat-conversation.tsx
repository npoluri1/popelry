'use client';

import { useCallback, useEffect, useMemo, useRef, useState } from 'react';

import { ChatSocket, type ChatMessage, type ChatStatus } from '@/lib/chat';

/**
 * The conversation surface — Stage 6, item B4.
 *
 * A client island because a conversation is the one screen that must update
 * without a navigation. It uses the socket for live delivery and the REST routes
 * underneath for the durable read, the durable write and the reconnect: the socket
 * is an accelerator, never the only path. If the gateway is not configured the
 * component degrades to REST and says so, rather than showing a dead thread.
 *
 * Copy is intentionally English-only for now. It is the one surface here whose
 * strings have not been through the localization pipeline, and inventing keys in
 * ten locales before the design is settled would freeze copy that is still moving.
 */
export function ChatConversation({
  bookingId,
  initialMessages,
  socketUrl,
}: {
  bookingId: string;
  initialMessages: readonly ChatMessage[];
  socketUrl: string | null;
}) {
  const [messages, setMessages] = useState<ChatMessage[]>([...initialMessages]);
  const [status, setStatus] = useState<ChatStatus>('idle');
  const [online, setOnline] = useState<string[]>([]);
  const [typing, setTyping] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [draft, setDraft] = useState('');
  const [sending, setSending] = useState(false);
  const socketRef = useRef<ChatSocket | null>(null);
  const bottomRef = useRef<HTMLDivElement | null>(null);

  // Live path: ask the server for a short-lived token, then open the socket.
  useEffect(() => {
    if (socketUrl === null) return;
    let cancelled = false;

    void (async () => {
      try {
        const response = await fetch(`/api/chat/${encodeURIComponent(bookingId)}/token`);
        if (!response.ok) return;
        const payload = (await response.json()) as { token?: string; ws_url?: string };
        if (cancelled || typeof payload.token !== 'string' || typeof payload.ws_url !== 'string') {
          return;
        }
        const socket = new ChatSocket({
          url: `${payload.ws_url}?token=${encodeURIComponent(payload.token)}`,
          token: payload.token,
          conversationId: bookingId,
          onChange: (next) => setMessages([...next]),
          onStatus: setStatus,
          onPresence: (event) => setOnline(event.online),
          onTyping: (userId, isTyping) => setTyping(isTyping ? userId : null),
          onError: (code) => setError(code),
        });
        socketRef.current = socket;
        socket.connect();
      } catch {
        // A missing socket is a degradation, not a failure: the send form still works.
      }
    })();

    return () => {
      cancelled = true;
      socketRef.current?.disconnect();
      socketRef.current = null;
    };
  }, [bookingId, socketUrl]);

  useEffect(() => {
    bottomRef.current?.scrollIntoView({ block: 'end' });
  }, [messages.length]);

  const reload = useCallback(async () => {
    try {
      const response = await fetch(`/api/chat/${encodeURIComponent(bookingId)}`);
      if (!response.ok) return;
      const payload = (await response.json()) as { messages?: ChatMessage[] };
      if (Array.isArray(payload.messages)) setMessages(payload.messages);
    } catch {
      setError('Could not refresh the conversation.');
    }
  }, [bookingId]);

  const send = useCallback(async () => {
    const body = draft.trim();
    if (body.length === 0) return;
    setSending(true);
    setError(null);
    try {
      const response = await fetch(`/api/chat/${encodeURIComponent(bookingId)}`, {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ body }),
      });
      if (!response.ok) {
        setError('The message could not be sent.');
        return;
      }
      setDraft('');
      // The socket will echo the stored message; without a socket, re-read so the
      // transcript stays the server's, not an optimistic local guess.
      if (socketRef.current === null) await reload();
    } catch {
      setError('The message could not be sent.');
    } finally {
      setSending(false);
    }
  }, [bookingId, draft, reload]);

  const connectedClass = useMemo(() => `chat__status chat__status--${status}`, [status]);

  return (
    <div className="chat">
      <p className={connectedClass} role="status">
        {socketUrl === null
          ? 'Live updates are off — messages update when you send or refresh.'
          : status === 'open'
            ? `Live${online.length > 0 ? ` · ${online.length} online` : ''}`
            : 'Connecting…'}
        {typing !== null ? ' · typing…' : ''}
      </p>

      {error !== null ? (
        <p className="booking-panel__error" role="alert">
          {error}
        </p>
      ) : null}

      <ol className="chat__messages">
        {messages.length === 0 ? <li className="muted">No messages yet.</li> : null}
        {messages.map((message) => (
          <li key={message.id} className="chat__message">
            <span className="chat__sender">{message.senderId.slice(0, 8)}</span>
            <p>{message.body}</p>
          </li>
        ))}
      </ol>
      <div ref={bottomRef} />

      <form
        className="chat__compose"
        onSubmit={(event) => {
          event.preventDefault();
          void send();
        }}
      >
        <label className="visually-hidden" htmlFor="chat-body">
          Message
        </label>
        <input
          id="chat-body"
          value={draft}
          maxLength={4000}
          placeholder="Write a message…"
          onChange={(event) => {
            setDraft(event.target.value);
            socketRef.current?.setTyping(event.target.value.length > 0);
          }}
        />
        <button className="btn btn--primary" type="submit" disabled={sending || draft.trim().length === 0}>
          {sending ? 'Sending…' : 'Send'}
        </button>
      </form>
    </div>
  );
}
