import { describe, expect, it } from 'vitest';

import { ChatSocket, parseChatMessages, type ChatSocketOptions, type SocketLike } from './chat';

/**
 * B4 (mobile) — the RN transport. The same guarantees as the web client, asserted
 * once here so a divergence between the two copies is a failing test rather than a
 * bug discovered on a device.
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

function message(id: string, seq: number, body: string): unknown {
  return {
    type: 'message.new',
    conversation_id: 'c1',
    id,
    client_id: 'k',
    sender_id: 'expert',
    body,
    seq,
    created_at: 't',
  };
}

function connect(options: Partial<ChatSocketOptions> = {}) {
  const socket = new FakeSocket();
  const client = new ChatSocket({
    url: 'ws://localhost:8082/v1/ws?token=t',
    token: 't',
    conversationId: 'c1',
    socketFactory: () => socket,
    ...options,
  });
  client.connect();
  socket.open();
  return { socket, client };
}

describe('parseChatMessages (rn)', () => {
  it('parses rows and drops those without an id', () => {
    expect(parseChatMessages({ data: [{ id: 'a', sender_id: 'u', body: 'hi', sequence_no: 1 }] })).toHaveLength(1);
    expect(parseChatMessages({ data: [{ body: 'no id' }] })).toHaveLength(0);
  });
});

describe('ChatSocket (rn)', () => {
  it('resumes from last_seq on open', () => {
    const { socket } = connect();
    expect(socket.sent[0]).toMatchObject({ type: 'resume', last_seq: 0 });
  });

  it('orders by seq and de-duplicates', () => {
    const { socket, client } = connect();
    socket.deliver(message('b', 2, 'second'));
    socket.deliver(message('a', 1, 'first'));
    socket.deliver(message('a', 1, 'first'));
    expect(client.conversation.map((m) => m.body)).toEqual(['first', 'second']);
  });

  it('merges a resumed replay', () => {
    const { socket, client } = connect();
    socket.deliver({ type: 'resumed', conversation_id: 'c1', messages: [message('a', 1, 'one'), message('b', 2, 'two')] });
    expect(client.conversation).toHaveLength(2);
  });

  it('sends with a client id and refuses empty input or a closed socket', () => {
    const { socket, client } = connect();
    const id = client.send(' hello ');
    expect(id).not.toBeNull();
    expect(socket.sent.at(-1)).toMatchObject({ type: 'message.send', body: 'hello' });
    expect(client.send('   ')).toBeNull();
    socket.readyState = 3;
    expect(client.send('x')).toBeNull();
  });

  it('throttles typing locally', () => {
    let now = 1000;
    const { socket, client } = connect({ nowMs: () => now });
    client.setTyping(true);
    now += 100;
    client.setTyping(true);
    client.setTyping(false);
    expect(socket.sent.filter((f: any) => String(f.type).startsWith('typing.')).map((f: any) => f.type)).toEqual([
      'typing.start',
      'typing.stop',
    ]);
  });
});
