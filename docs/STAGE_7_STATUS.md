# Stage 7 Status — Audio / Video + Notifications

> Verification report for the calls and notifications stage. Read alongside
> [`STAGE_6_STATUS.md`](STAGE_6_STATUS.md).

---

## Verdict

**Partial. The engineering paths are built and tested; the provider decisions are not made.**

`DELIVERY_PLAN.md` defines the gate as: *end-to-end video call completes, and the billed duration
matches server timestamps to the second under deliberate client tampering.*

The **metering half of that gate is met and asserted**: a call session now opens and closes on
server timestamps, and the deliberate-tamper test sends a client-reported hour and proves the
server bills its own seconds. The **end-to-end video half is not**, because no managed WebRTC
provider is selected — that is a vendor and legal decision, tracked as `[EXTERNAL]`.

| Deliverable | State |
|---|---|
| Call signaling over the realtime gateway (`call.offer` / `answer` / `ice` / `hangup`) | ✅ Built and tested (`services/realtime` — relay, sender-stamped, size-bounded) |
| Short-lived call tokens behind a provider interface | ✅ Built — `CallTokenProvider` + a signed, expiring local adapter. A managed-provider adapter is open |
| **Server-side metering** — client timer is display-only | ✅ A call session drives `consultations`; a tampered client value changes nothing (`CallFlowTest`) |
| Device-token registration + push-sender abstraction | ✅ Built — token-keyed registration, `PushSender` seam, a local adapter, and an enqueue→dispatch→status test with a fake sender |
| FCM + APNs adapters, notification templates | 🟡 Interface and local adapter exist; a real adapter needs credentials/DPA (`[EXTERNAL]`) |
| SMS / WhatsApp where lawful | ⬜ Not built |

---

## What exists

- **Schema.** `calls`, `device_tokens` (V11) and `notifications` (V1). A partial unique index
  (`calls_one_open_per_consultation_uidx`) makes "one open call per consultation" a database
  invariant rather than an application check. Only the **hash** of a call token is stored
  (`calls.token_hash`).
- **Signaling.** The gateway relays `call.*` frames to the other participants of a conversation. It
  terminates no media and parses no SDP. The sender is stamped server-side (`from_user_id`) and that
  field is never read from a client frame, so one party cannot impersonate the other in the
  handshake. Payloads are size-bounded (~100 KB) so one socket cannot fan out a flood.
- **Tokens.** `CallTokenProvider` mints a short-lived, signed credential scoped to one call and one
  user. `validate` is used by `POST /v1/calls/{id}/validate`, which checks the signature, the
  expiry, that the token names this call, and that its hash matches the stored one.
- **Metering.** `POST /v1/bookings/{id}/calls` opens a session with `started_at_server`;
  `POST /v1/calls/{id}/end` closes it with `ended_at_server` and writes
  `ConsultationMeter.meteredSeconds` onto the consultation. The end endpoint accepts
  `client_reported_seconds` for compatibility and does not read it.
- **Push.** `POST /v1/notifications/device-tokens` registers (token-keyed upsert, so a rotated token
  updates one row and a reassigned token moves to its new owner) and `/revoke` unregisters.
  `NotificationService` records the notification **before** sending, then fans out through
  `PushSender`; the row's status is `SENT`, `FAILED`, or left `PENDING` when no device is registered.

---

## Open items

| # | Item | Why it is open |
|---|---|---|
| 1 | **Managed WebRTC provider** | Provider selection is a vendor decision; no DPA, no residency decision. `MODEL_PROVIDER_SECURITY.md` §7 applies the same treatment as a model provider |
| 2 | **Real push adapters (FCM / APNs)** | Needs provider accounts, credentials and a DPA. The `PushSender` seam and a fake sender are in place, so the adapter is isolated |
| 3 | **Call provider adapter** | The token interface is in place; the adapter that talks to a chosen provider is not written until one is chosen |
| 4 | **Client call surfaces** | Web/mobile have no call UI yet. Signaling works over the socket; nothing renders an offer or joins a room |
| 5 | **SMS / WhatsApp** | Not built |

---

*Engineering is complete for the local path and constrained by two `[EXTERNAL]` vendor decisions: a
WebRTC provider and push credentials. Neither blocks the metering, signaling or token work, which is
why those were built first and are tested.*


## External Gates (Not Implementable by Code)
- [EXTERNAL] WebRTC provider selection + DPA (C1/C4 scope)
- [EXTERNAL] FCM/APNs credentials + DPAs (C1)
- [EXTERNAL] Provider contracts and penetration prep (C2/C4)

