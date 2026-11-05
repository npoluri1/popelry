# Stage 14 Status — Continuity (Cases) & the Demand Radar

> Verification report for the post-plan stage that gives the marketplace a memory and turns an
> unanswered request into a signal. Read alongside [`STAGE_13_STATUS.md`](STAGE_13_STATUS.md) (the
> decision surfaces a case starts from), [`STAGE_3_STATUS.md`](STAGE_3_STATUS.md) (intake and
> matching) and [`STAGE_15_STATUS.md`](STAGE_15_STATUS.md) (the server tables this stage waits on).
>
> Stage 14 is the number `apps/web/src/app/globals.css` gives the "Cases (continuity) and Demand
> Radar" section, and `apps/web/src/lib/demand.ts` cites this file as the home of the recruitment
> shortlist.

---

## Verdict

**Built and tested on both clients. The loop it exists to close cannot close yet** — because both
halves of the evidence live in browser storage. A single device cannot tell you which three experts
to recruit, and it cannot tell you whether a customer came back.

| Deliverable | State | Tests |
|---|---|---|
| Case threads: titled, ordered, resumable | ✅ | `threads.test.ts` (31) |
| Demand capture on an empty match | ✅ | `demand.test.ts` (28), `demand-store.test.ts` (9) |
| Demand Radar aggregation | ✅ | `demand.test.ts` (28) |
| React Native parity (logic + stores + components) | ✅ | RN `lib/{threads,demand,threads-store,demand-store}` |
| Recruitment shortlist fed by the radar | ⛔ Needs Stage 15 | — |
| Repeat rate measurable across devices | ⛔ Needs Stage 15 | — |

---

## What was built

### Continuity — the case thread (`lib/threads.ts`, `components/case-list.tsx`, route `/[locale]/cases`)

`DELIVERY_PLAN.md` §6 sets the north star as the 30-day repeat rate. The product as built had no
memory: a customer describes a problem, gets a ranked list, and the next visit starts from nothing.
"My AC still isn't cooling" is a sentence with no referent, because the previous conversation is
gone. A marketplace that forgets you makes the customer re-brief the platform every time, and
re-briefing is exactly the effort that stops people coming back.

So a request becomes a **thread**: a titled, ordered record of what was asked, what was answered and
who was matched. Resuming a thread re-sends the accumulated context through the *same* intake
endpoint, so the AI has the history and the ranking reflects the whole case rather than the last
sentence.

Two details that are load-bearing:

- **The id is derived from the original text**, so a follow-up *updates* the thread it belongs to
  instead of forking a new one. `upsert` is the only mutator; there is no "add", because a thread is
  either already here or is not.
- **It is not a chat history.** Nothing here stores anything about the conversation *with an
  expert* — that is Stage 6, and it belongs on the server. A thread holds what the customer typed
  and what the platform classified.

### The Demand Radar (`lib/demand.ts`, `components/demand-radar.tsx`)

Wave discipline — do not acquire customers for categories you cannot supply — only works if you can
see where the demand is. Today an unmatched request is a dead end: the customer gets an honest empty
state and the platform loses the signal. The customer's words, the category the classifier chose,
the skills it extracted and the city they are in are precisely the evidence needed to recruit the
three experts who could have answered, and they were thrown away with the response.

So an empty match is captured, and captures aggregate into a radar. The rules, each of which is a
product decision rather than an implementation detail:

- **Distinct customers, not captures.** The customer key is `country:city`, falling back to country
  alone. A radar that counts captures rewards whoever complains loudest, and the recruitment decision
  it feeds would then be made by the noisiest request in the queue rather than by the widest unmet
  need. Two people asking for the same skill is a signal; one person asking twice is a repeat.
- **Skills outrank categories.** "Electrical" is actionable; "Home Services" is a filing cabinet. A
  category bar appears only where no skill bar exists for the same traffic, so one unclassified
  request does not put a category on the chart *and* a skill on it.
- **A request the classifier could not place is often the most interesting signal** — it is the edge
  of what the platform can do, which is exactly where the next expert should come from. So a capture
  needs the customer's words and a country code, and does *not* need a skill or a category.
- **Weak signals are labelled, not hidden.** Below `DEMAND_MIN_SIGNAL` (2) the UI says so rather than
  presenting every bar as equally real.
- **Capped.** 20 captures kept, 8 bars shown. A radar is a trend, not an archive.

### What this deliberately is not

It is **not a waitlist and not marketing**. Nothing promises anyone a notification, because no queue
exists to send one; the UI says the request is saved on this device. A "notify me" button that never
notifies is the most common way a marketplace loses a customer's trust, and it is worse than not
offering the button.

---

## The honest limitation

`aggregateDemand` counts distinct customers, and on one device there is only one customer. So the
on-device radar is a *per-customer* demand shape — "which skills, in which cities, at what urgency did
**you** ask" — and most bars will read as weak signals, correctly.

That counting rule is written for the merged, cross-customer view. It becomes the recruitment
shortlist the moment captures live on the server, and it is not a market-sizing model until then:
`country:city` is deliberately coarse, because over-precision here would be read as more confidence
than the data carries.

**So: the recruitment shortlist this stage exists to feed cannot be produced from what is built
today.** Closing it is Stage 15, plus a human deciding who to recruit. Nothing else about the stage
is waiting.

---

## Open items

| # | Item | Why it is open |
|---|---|---|
| 1 | Server-side capture + thread tables | Stage 15 — no `demand`/`thread` table exists in `V1`–`V17` |
| 2 | Merge-on-sign-in | A customer who shortlists, then signs in, must not lose the shortlist; and a signed-in customer on a second device must see the same thread |
| 3 | Recruitment shortlist view | Needs 1; then it is an ops screen, not a customer feature |
| 4 | Retention + DSAR coverage | Captures contain verbatim customer text. `COMPLIANCE_MATRIX.md` §4 applies to a server-stored capture and does not apply to a device-held one — which is the current state |
| 5 | Category roll-up for unclassified demand | Unclassified requests are captured with `category_key: null`; the roll-up that would tell us *which* edge to recruit into does not exist |

---

*Verification: `apps/web` — lint, typecheck, **235 tests**, `next build` green; `apps/mobile-rn` —
typecheck, **234 tests** green (2026-10-05). Both clients share the same pure modules, so neither can
disagree about what a capture or a thread is.*