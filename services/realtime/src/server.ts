/**
 * Realtime gateway entrypoint — Stage 6.
 *
 *   npm run dev            # ws://localhost:8082/v1/ws?token=<access JWT>
 *
 * Handshake auth: the client connects with `?token=<short-lived RS256 access
 * token>` minted by the backend. `TokenVerifier` checks the signature against the
 * backend's JWKS (`/.well-known/jwks.json`), the issuer and the audience, and the
 * socket closes with 4401 when verification fails. There is no structural
 * fallback: an unconfigured verifier refuses every connection rather than
 * accepting unverified ones.
 *
 * Delivery note: message history also stays available over REST
 * (`GET /v1/bookings/{id}/messages?after_sequence=`), and this gateway's `resume`
 * frame matches that contract — both replay after a sequence number, oldest
 * first. Either transport recovers a dropped connection; the socket is for live
 * delivery, REST is the durable fallback.
 *
 * Subscriptions: a socket is not a member of every conversation. It joins one
 * through `resume` (or its first `message.send`), which the hub authorizes
 * against the store before subscribing, and it leaves every joined conversation
 * on close so presence is honest.
 */
import { createServer } from 'node:http';

import { WebSocketServer, WebSocket } from 'ws';

import { tokenFromUrl, verifierFromEnv, type TokenVerifier } from './auth.ts';
import { Hub, type ConversationStore } from './hub.ts';
import { InMemoryMetrics, type GatewayMetrics } from './metrics.ts';
import { isClientFrame, type ServerFrame } from './protocol.ts';
import { storeFromEnv } from './store.ts';

const PORT = Number(process.env.PORT ?? 8082);

export interface GatewayDeps {
  verifier: TokenVerifier;
  store: ConversationStore;
  /** Delivery/replay/typing counters. Defaults to a fresh in-process recorder. */
  metrics?: GatewayMetrics;
}

/**
 * Builds the HTTP + WebSocket server without starting it, so a test can drive the
 * real handshake and frame path over a real socket on an ephemeral port.
 */
export function createRealtimeGateway(deps: GatewayDeps) {
  const metrics = deps.metrics ?? new InMemoryMetrics();
  const hub = new Hub(deps.store, { metrics });

  const httpServer = createServer((request, response) => {
    if (request.url === '/metrics') {
      response.writeHead(200, { 'content-type': 'application/json' });
      response.end(JSON.stringify(metrics.snapshot()));
      return;
    }
    // Health probe for compose and the smoke script.
    response.writeHead(200, { 'content-type': 'application/json' });
    response.end(JSON.stringify({ status: 'ok', service: 'realtime' }));
  });

  const wss = new WebSocketServer({ server: httpServer, path: '/v1/ws' });

  wss.on('connection', (socket: WebSocket, request) => {
    void (async () => {
      const token = tokenFromUrl(request.url);
      const identity = await deps.verifier.verify(token);
      if (identity === null) {
        socket.close(4401, 'unauthorized');
        return;
      }

      const send = (frame: ServerFrame): void => {
        if (socket.readyState === WebSocket.OPEN) socket.send(JSON.stringify(frame));
      };
      const connection = { userId: identity.userId, send };
      const joined = new Set<string>();

      socket.on('message', (raw) => {
        void (async () => {
          let parsed: unknown;
          try {
            parsed = JSON.parse(String(raw));
          } catch {
            send({ type: 'error', code: 'BAD_FRAME', message: 'Not JSON' });
            return;
          }
          if (!isClientFrame(parsed)) {
            send({ type: 'error', code: 'BAD_FRAME', message: 'Unknown frame type' });
            return;
          }

          // Subscribe before routing. `ensureJoined` authorizes against the
          // store, so a stranger is refused here and the matching error is
          // produced by `hub.handle` rather than trusted from the client.
          if (
            parsed.type === 'resume' ||
            parsed.type === 'message.send' ||
            parsed.type === 'presence.query' ||
            parsed.type === 'call.offer' ||
            parsed.type === 'call.answer' ||
            parsed.type === 'call.ice' ||
            parsed.type === 'call.hangup'
          ) {
            if (await hub.ensureJoined(parsed.conversation_id, connection)) {
              joined.add(parsed.conversation_id);
            }
          }

          await hub.handle(connection, parsed);
        })().catch(() => {
          send({ type: 'error', code: 'INTERNAL_ERROR', message: 'Delivery failed' });
        });
      });

      socket.on('close', () => {
        hub.leave([...joined], connection);
      });
    })();
  });

  return {
    httpServer,
    wss,
    hub,
    listen: (port: number = PORT) =>
      new Promise<number>((resolve) => {
        httpServer.listen(port, () => {
          const address = httpServer.address();
          resolve(typeof address === 'object' && address !== null ? address.port : port);
        });
      }),
    close: () =>
      new Promise<void>((resolve) => {
        for (const client of wss.clients) client.terminate();
        wss.close(() => httpServer.close(() => resolve()));
      }),
  };
}

// Auto-start only when this module is the process entrypoint, so importing it in
// a test starts nothing.
const isEntrypoint = process.argv[1]?.replace(/\\/g, '/').endsWith('/server.ts') ?? false;
if (isEntrypoint) {
  const gateway = createRealtimeGateway({
    verifier: verifierFromEnv(),
    // Durable when BACKEND_BASE_URL and INTERNAL_SERVICE_TOKEN are set; the
    // in-memory fallback otherwise, with a warning from `storeFromEnv`.
    store: storeFromEnv({
      backendBaseUrl: process.env['BACKEND_BASE_URL'],
      serviceToken: process.env['INTERNAL_SERVICE_TOKEN'],
    }),
  });
  void gateway.listen(PORT).then((port) => {
    console.log(`realtime gateway listening on ws://localhost:${port}/v1/ws`);
  });
}
