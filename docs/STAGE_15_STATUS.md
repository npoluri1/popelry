# Stage 15 Status — Client Stores → Server Tables

> Verification report for the post-plan stage that has **not been built**. Read alongside
> [`STAGE_13_STATUS.md`](STAGE_13_STATUS.md), [`STAGE_14_STATUS.md`](STAGE_14_STATUS.md) and
> [`STAGE_9_STATUS.md`](STAGE_9_STATUS.md) (retention and DSAR).
>
> Stage 15 is the stage `apps/web/src/lib/shortlist.ts` names when it says the shortlist becoming a
> server table "is a Stage 15 decision with a migration behind it, not a `localStorage` key
> pretending to be one", and `lib/web-store.ts` names when it says the stored shape can change in
> Stage 15.

---

## Verdict

**Not started. This is a design and migration decision, not a refactor.**

Nothing is broken by it. Everything in Stages 13 and 14 works today on one device, which is what it
was built for. Stage 15 is what makes those features survive a sign-in, a second device, and a
compliance review.

| Decision | State |
|---|---|
| Shortlist as a server table | ⛔ Not started |
| Case threads as a server table | ⛔ Not started |
| Demand captures as a server table | ⛔ Not started |
| Report history as a server table | ⛔ Not started |
| Merge-on-sign-in | ⛔ Not started |
| Retention + DSAR coverage for the above | ⛔ Not started |
| Migration | ⛔ None — `V1`–`V17` contain no `shortlist`, `thread`, `case` or `demand` table |

---

## Why it is not simply "add four tables"

The hard part is not the write path. It is deciding what a device-held artifact *is* once the
customer can sign in.

1. **Ownership.** A shortlist created before sign-in has no customer id. Either it is adopted on
   first sign-in, or it is discarded at sign-out. Adopting is better product and worse privacy: the
   capture holds the customer's **verbatim words**, so adoption is a data transfer that has to be
   disclosed, not a silent merge.
2. **Identity across devices.** The same customer on a laptop and a phone must see one shortlist.
   That makes the server authoritative and the local copy a cache, which inverts the current model
   where the device is authoritative and there is nothing to reconcile.
3. **Erasure.** `COMPLIANCE_MATRIX.md` §4 retention and Stage 9 DSAR apply to a server-stored
   capture. They do not apply to a device-held one — which is why the radar in Stage 14 is honest
   about being per-customer. Moving captures server-side makes erasure a real obligation, including
   the verbatim text.
4. **Contention.** A compare table edited in two tabs needs a merge rule. The alternative — last
   write wins — silently drops an expert the customer added on the other tab, and a shortlist that
   loses entries is worse than no shortlist.
5. **Degradation.** Today a private-mode browser degrades to in-memory and nobody notices. With a
   server copy, "storage unavailable" becomes a sync failure, and the UI must say so rather than
   pretending the write landed.

## What is already in place, to make this cheaper

- **The arithmetic is pure and shared.** `lib/{shortlist,demand,threads}.ts` hold no storage
  concerns; the stores are the only mutable copy, subscribed through `useSyncExternalStore`. A
  server read replaces the read half of a store and leaves every test intact.
- **Both clients already agree.** `apps/mobile-rn` carries the same modules and the same stores, so
  there is one contract to implement on the server rather than two.
- **Storage access is already defensive.** `lib/web-store.ts` never throws, never reads at module
  scope, and treats private browsing as degraded rather than broken. Those rules are the ones the
  server path must not lose.

## Suggested order, if this is picked up

1. `thread` + `shortlist` first — they are the ones a customer notices losing, and they carry no
   verbatim-text retention question beyond what a booking already carries.
2. Merge-on-sign-in with an explicit, disclosed adoption step.
3. `demand` capture last: it is the one with the retention and consent surface, and the one whose
   value depends on volume no single device can produce.
4. Report history last of all; it is a rendering convenience, not a decision input.

---

## External gates

- [EXTERNAL] Consent and disclosure wording for adopting pre-sign-in captures into an account
  (product + legal)
- [EXTERNAL] Retention period for verbatim demand text, to be written into `COMPLIANCE_MATRIX.md` §4

---

*Verification of the current state: `apps/web` **235 tests** and `apps/mobile-rn` **234 tests** green,
both covering the client-local behaviour this stage would replace (2026-10-05). The backend has no
migration for these tables; the highest is `V17__referral_programme.sql`.*