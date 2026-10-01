import { describe, expect, it, vi } from 'vitest';

import { ChatSocket, parseChatMessages, type ChatSocketOptions, type SocketLike } from './chat';

/**
 * B4 — the browser transport. A fake socket stands in for the WebSocket: what is
 * under test is the client's ordering, de-duplication and replay behaviour, which
 * is where a chat client actually breaks.
 */

class FakeSocket implements SocketLike {
  onopen: (() => void) | null = null;
  onmessage: ((event: { data: unknown }) => void) | null = null;
  onclose: (() => void) | null = null;
  onerror: (() => void) | null = null;
  readyState = 1;
  readonly sent: unknown[] = [];

  send(data: string): void {
    this.sent.push(JSON.parse(data));
  }

  close(): void {
    this.readyState = 3;
    this.onclose?.();
  }

  open(): void {
    this.onopen?.();
  }

  deliver(frame: unknown): void {
    this.onmessage?.({ data: JSON.stringify(frame) });
  }
}

function message(id: string, seq: number, body: string, senderId = 'expert'): unknown {
  return {
    type: 'message.new',
    conversation_id: 'c1',
    id,
    client_id: 'k-' + id,
    sender_id: senderId,
    body,
    seq,
    created_at: '2026-10-01T00:00:00Z',
  };
}

function connect(options: Partial<ChatSocketOptions> = {}) {
  const socket = new FakeSocket();
  const messages: unknown[] = [];
  const statuses: string[] = [];
  const client = new ChatSocket({
    url: 'ws://localhost:8082/v1/ws?token=t',
    token: 't',
    conversationId: 'c1',
    socketFactory: () => socket,
    onChange: (list) => messages.push(list.map((m) => m.body)),
    onStatus: (status) => statuses.push(status),
    ...options,
  });
  client.connect();
  socket.open();
  return { socket, client, messages, statuses };
}

describe('parseChatMessages', () => {
  it('parses the REST row shape and drops rows with no id', () => {
    const parsed = parseChatMessages({
      data: [
        { id: 'a', sender_id: 'u1', body: 'hi', sequence_no: 1, created_at: 't' },
        { sender_id: 'u2', body: 'no id' },
      ],
    });
    expect(parsed).toHaveLength(1);
    expect(parsed[0]).toMatchObject({ id: 'a', senderId: 'u1', body: 'hi', seq: 1 });
  });
});

describe('ChatSocket', () => {
  it('resumes from last_seq on open', () => {
    const { socket } = connect();
    expect(socket.sent[0]).toMatchObject({ type: 'resume', conversation_id: 'c1', last_seq: 0 });
  });

  it('orders by seq even when frames arrive out of order', () => {
    const { socket, client } = connect();
    socket.deliver(message('b', 2, 'second'));
    socket.deliver(message('a', 1, 'first'));

    expect(client.conversation.map((m) => m.body)).toEqual(['first', 'second']);
  });

  it('de-duplicates a message replayed after live delivery', () => {
    const { socket, client } = connect();
    socket.deliver(message('a', 1, 'once'));
    socket.deliver(message('a', 1, 'once'));

    expect(client.conversation).toHaveLength(1);
  });

  it('merges a replay without losing what was already rendered', () => {
    const { socket, client } = connect();
    socket.deliver(message('a', 1, 'one'));
    socket.deliver({
      type: 'resumed',
      conversation_id: 'c1',
      messages: [message('a', 1, 'one'), message('b', 2, 'two')],
    });

    expect(client.conversation.map((m) => [m.seq, m.body])).toEqual([
      [1, 'one'],
      [2, 'two'],
    ]);
  });

  it('resumes from the highest sequence it already holds after a drop', () => {
    const sockets: FakeSocket[] = [];
    const client = new ChatSocket({
      url: 'ws://x',
      token: 't',
      conversationId: 'c1',
      socketFactory: () => {
        const next = new FakeSocket();
        sockets.push(next);
        return next;
      },
    });

    client.connect();
    const first = sockets[0]!;
    first.open();
    first.deliver(message('a', 1, 'one'));
    first.deliver(message('b', 2, 'two'));
    first.close();

    // Reconnect: a fresh socket resumes from 2, not 0.
    client.connect();
    const second = sockets[1]!;
    second.open();

    expect(second.sent[0]).toMatchObject({ type: 'resume', conversation_id: 'c1', last_seq: 2 });
    expect(client.conversation.map((m) => m.body)).toEqual(['one', 'two']);
  });

  it('sends a message with a client id and trims it', () => {
    const { socket, client } = connect();
    const clientId = client.send('  hello  ');

    expect(clientId).not.toBeNull();
    expect(socket.sent.at(-1)).toMatchObject({
      type: 'message.send',
      conversation_id: 'c1',
      client_id: clientId,
      body: 'hello',
    });
  });

  it('refuses to send an empty message or on a closed socket', () => {
    const { socket, client } = connect();
    expect(client.send('   ')).toBeNull();
    socket.readyState = 3;
    expect(client.send('hello')).toBeNull();
  });

  it('throttles typing frames locally but always delivers a stop', () => {
    let now = 1000;
    const { socket, client } = connect({ nowMs: () => now });
    client.setTyping(true);
    now += 100;
    client.setTyping(true); // throttled
    now += 2000;
    client.setTyping(true); // allowed again
    client.setTyping(false); // stop always sent

    const typingFrames = socket.sent.filter((f: any) => String(f.type).startsWith('typing.'));
    expect(typingFrames.map((f: any) => f.type)).toEqual(['typing.start', 'typing.start', 'typing.stop']);
  });

  it('reports presence snapshots and typing to callbacks', () => {
    const onPresence = vi.fn();
    const onTyping = vi.fn();
    const { socket } = connect({ onPresence, onTyping });

    socket.deliver({ type: 'presence.snapshot', conversation_id: 'c1', online: ['expert'] });
    socket.deliver({ type: 'typing.start', conversation_id: 'c1', user_id: 'expert' });

    expect(onPresence).toHaveBeenCalledWith({ online: ['expert'] });
    expect(onTyping).toHaveBeenCalledWith('expert', true);
  });

  it('surfaces server errors', () => {
    const onError = vi.fn();
    const { socket } = connect({ onError });
    socket.deliver({ type: 'error', code: 'FORBIDDEN', message: 'Not a participant' });
    expect(onError).toHaveBeenCalledWith('FORBIDDEN', 'Not a participant');
  });

  it('ignores an unparseable frame without throwing', () => {
    const { socket, client } = connect();
    expect(() => socket.onmessage?.({ data: 'not json' })).not.toThrow();
    expect(client.conversation).toHaveLength(0);
  });
});
