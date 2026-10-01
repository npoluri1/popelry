# Stage 6 Status — Chat

> Verification report for the conversation stage. Read alongside
> [`STAGE_5_STATUS.md`](STAGE_5_STATUS.md). The REST half of chat, the realtime gateway's delivery
> guarantees, the durable backend-backed store, attachments and the web chat surface are complete
> and tested; the only remaining client gap is a running React Native screen, which waits on mobile
> sign-in.

---

## Verdict

**The delivery guarantees are implemented and tested end to end over a real socket; the gateway now
reads and writes through durable backend storage, attachments flow presign → moderate → attach, and
`apps/web` renders a conversation and opens the socket.**

`DELIVERY_PLAN.md` defines the gate as: *real-time delivery holds through a network drop. Kill the
app mid-conversation and reconnect without message loss.*

| Half of the gate | State |
|---|---|
| Real-time delivery holds through a network drop | ✅ `services/realtime/src/gateway.test.ts` drives a real WebSocket: a peer's socket is terminated mid-conversation and a reconnect replays everything after the last sequence |
| Reconnect with replay from the last sequence | ✅ Gateway `resume` frame and the REST `?after_sequence=` contract replay identically, oldest first |
| At-least-once delivery with client de-duplication | ✅ A retried `client_id` delivers once; the reservation is now synchronous (see the defect note) |
| Off-platform contact detection + warning | ✅ `ChatService.offPlatformWarnings` — warns, never blocks |
| Attachments via S3 presigned URLs + moderation | ✅ `/v1/bookings/{id}/attachments/{presign,complete,attach}`. Real S3 presigner; `PENDING → APPROVED/REJECTED` asserted |
| Durable store behind the gateway | ✅ `HttpConversationStore` over `/internal/chat/**`. A gateway restart replays the stored transcript (asserted) |
| Web / mobile chat surfaces | 🟡 `apps/web` renders a conversation and opens the socket. `apps/mobile-rn` has the tested transport and a `ChatPanel`, but the socket is not opened in the running app because mobile has no session yet |

---

## Verification

| Suite | Command | Result |
|---|---|---|
| Realtime gateway | `npm test` in `services/realtime` | ✅ **42 passed** — 15 hub (delivery, presence, typing throttle, metrics), 9 store, 2 durable-gateway, 12 verifier, 4 real-socket gateway |
| Realtime types | `npm run typecheck` in `services/realtime` | ✅ clean |
| Backend chat | `bash scripts/test-backend.sh` | ✅ `ChatReviewConsentFlowTest.stage6and8and9` — send, full read, sequence replay, stranger refused |

---

## What was built

**REST messaging (`consultation/`)** — the durable half.

- `POST /v1/bookings/{id}/messages` and `GET /v1/bookings/{id}/messages?after_sequence=` are live.
  `messages.sequence_no` is a `BIGSERIAL` shared across consultations, so replay orders and filters
  by sequence rather than assuming a dense `1..N` per room — a subtlety that would otherwise drop a
  message the first time two conversations interleave.
- `ChatService` refuses a non-participant (403) for both read and write, and appends an off-platform
  warning — `PHONE_NUMBER_DETECTED`, `EMAIL_DETECTED`, `EXTERNAL_LINK_DETECTED` — naming the *kind*
  of contact attempt and never the detected value. It is a warning, not a block (FSD §8.9).

**Realtime gateway (`services/realtime/`)** — delivery, presence, typing.

- `protocol.ts` — the wire frames from API_SPEC §11. Every delivered message carries a per-server
  `seq`; the client stores the last one it rendered and sends it back as `last_seq`.
- `hub.ts` — fan-out to every subscriber (including the sender's other devices), presence, typing,
  and replay of the last window on `resume`. `ensureJoined` authorizes a subscription against the
  store, so a socket proves nothing by asking.
- `auth.ts` — **new.** Real RS256 verification via `jose`: the backend's JWKS
  (`/.well-known/jwks.json`), issuer and audience are all checked, with the algorithm pinned to
  `RS256`. The scaffold this replaces accepted any string longer than eight characters and sliced a
  user id out of it, which is a socket that opens for anyone who can type. An unconfigured verifier
  now refuses **every** connection rather than accepting unverified ones.
- `server.ts` — **rewritten.** Verifies the handshake token, subscribes on `resume` and the first
  `message.send`, and leaves every joined conversation on close so presence is honest. Exposes
  `createRealtimeGateway` so the tests drive it on an ephemeral port.

**Durable store, attachments, presence snapshot and metrics (2026-10-01, Wave B).**

- **B1 — durable store.** `services/realtime/src/store.ts` implements `ConversationStore` over the backend's
  `/internal/chat/bookings/{id}/participants` and `/messages`. The backend assigns identity (`RETURNING
  sequence_no`), so the socket and REST replay the same ordering; `ChatInternalControllerTest` (inside the
  flow test) asserts a non-participant append is refused. The gateway falls back to `InMemoryStore` only
  when `BACKEND_BASE_URL` and `INTERNAL_SERVICE_TOKEN` are both unset, and logs the consequence.
- **B2 — attachments.** `attachments/{api,service,repository,storage,moderation}`. Presign mints a real S3
  PUT URL with the content type bound into the signature; completion moderates; attaching an unapproved
  attachment is a `422 CONTENT_MODERATION_FAILED`. Content scanning is explicitly *not* claimed.
- **B3 — presence snapshot.** `join` sends the joiner who is already online, and `presence.query` refreshes it.
- **B5 — observability.** `metrics.ts` counts deliveries, latency, replays and throttled typing; `GET /metrics`
  returns the snapshot. `hub.test.ts` asserts the counters after a send, a throttle and a replay.

**Defect fixed — de-duplication was not atomic.** `deliverSend` checked `seenClientIds`, then
`await`ed the store, then wrote the key. Two frames for the same `client_id` arriving as two events
on one socket both passed the check while the first was suspended, producing two messages. The
real-socket test caught it; the key is now reserved synchronously before the first `await`, and
released if the send does not commit. The hub unit tests, which `await`ed each `handle` in turn,
could not have found it.

---

## Open items

| # | Item | Why it is still open |
|---|---|---|
| 1 | **Durable `ConversationStore`** | ✅ Closed 2026-10-01 (B1) — `services/realtime/src/store.ts` reads/writes `/internal/chat/bookings/{id}/**`; the backend controller is `ChatInternalController`. `durable.test.ts` tears the gateway down and replays from a fresh process |
| 2 | **Attachments** | ✅ Closed 2026-10-01 (B2) — `AttachmentController` + `AttachmentService`; real S3 presigner bound to the configured bucket. The moderation step is a policy gate (type + size), not content scanning — content moderation is still a provider integration |
| 3 | **Web / mobile chat surfaces** | 🟡 Web closed 2026-10-01 (B4) — `[locale]/bookings/[bookingId]/chat` + `ChatConversation`. React Native: transport (`src/chat.ts`, tested) and `ChatPanel` exist, but the socket is not opened in the app because the mobile client has no session yet |
| 4 | **Presence snapshot** | ✅ Closed 2026-10-01 (B3) — `presence.snapshot` frame sent on join, plus an explicit `presence.query` |
| 5 | **Rate limiting on send** | ✅ Closed 2026-10-01 — `RateLimitService.enforceChatSend` runs before the send is persisted, per user across all conversations. Same Redis fixed-window as intake and booking |
| 6 | **Typing ttl / abuse** | ✅ Closed 2026-10-01 (A4) — the hub throttles typing per (conversation, user); `typing.stop` always passes so a dropped burst cannot strand an indicator |
| 7 | **Gateway observability** | ✅ Closed 2026-10-01 (B5) — delivery latency, delivery count, replay count and throttled-typing count, exposed at `GET /metrics` on the gateway |

---

*Realtime tests: `npm test` in `services/realtime`. Backend chat: `bash scripts/test-backend.sh`.
The gateway must be configured with `BACKEND_BASE_URL` (or `JWKS_URL`) to verify tokens; with
neither set it refuses every connection.*
