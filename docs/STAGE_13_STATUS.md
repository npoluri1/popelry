# Stage 13 Status — Customer Decision Surfaces

> Verification report for the post-plan stage that turns a ranked list into a decision. Read
> alongside [`STAGE_3_STATUS.md`](STAGE_3_STATUS.md) (intake and matching),
> [`STAGE_10_STATUS.md`](STAGE_10_STATUS.md) (web surfaces) and [`UI_UX_SPEC.md`](UI_UX_SPEC.md).
>
> Stages 13–15 are **not** in `DELIVERY_PLAN.md` §3, which ends at Stage 12. They are the numbering
> the code already uses for work that landed after the 12-week plan: `apps/web/src/app/globals.css`
> carries section markers for Stage 13 (clarify, shortlist, profile, filters) and Stage 14 (cases,
> Demand Radar), and `lib/shortlist.ts` names Stage 15 as the decision that moves the shortlist to a
> server table. These three docs record what those stages are, so the citations resolve.

---

## Verdict

**Done on the client, deliberately incomplete on the server.** Every surface here is real, renders
from a backend response, and is tested. What does not exist yet is the server half of the two
endpoints these surfaces were written against — recorded per surface below, and the reason nothing
here pretends otherwise.

| Surface | State | Tests |
|---|---|---|
| Clarification loop (`clarifying_questions` answered, re-ranked) | ✅ | `clarify.test.ts` (22) |
| Shortlist & compare (max 3, server order preserved) | ✅ | `shortlist.test.ts` (15), `shortlist-store.test.ts` (11) |
| Expert profile + next available window | ✅ | `expert-profile.test.ts` (19) |
| Expert directory filters | ⚠️ build-time seed | `experts.test.ts` (11) |
| Market + money formatting (IN/SG, minor units) | ✅ | `market.test.ts` (6) |

---

## What was built

### The clarification loop — `lib/clarify.ts`, `components/clarify-panel.tsx`

`POST /v1/intake` already returns up to three `clarifying_questions` with types and, for choice
questions, option sets. The client used to render them and stop, which made the one interaction that
most improves match quality unanswerable.

The answers are **folded into the next `text`** rather than added as a new request field. That keeps
three things true at once: the API contract is unchanged, the safety pipeline still sees every word
the customer typed, and the model still does the interpretation. The last one is the safety
property — a clarification loop that let someone talk their way past emergency detection would be a
serious defect, and this design cannot produce one, because round two is an ordinary intake request
with a longer description.

### Shortlist & compare — `lib/shortlist.ts`, `shortlist-store.ts`, `components/shortlist-*.tsx`

The hard moment in a marketplace is not finding an expert, it is choosing one when five are
plausible. The ranked list answers *who can help*, which is necessary and not sufficient.

- **Three, and that is a product decision.** Two is a preference; three is a decision. Past three the
  table stops being readable on a phone and becomes a wishlist, and a wishlist is not something
  anyone pays for.
- **The server's order is the order.** `rank` and the ranking reasons are carried through, so the
  compare table is not re-sorted by the client and the reasons survive the render.
- **Not a server table yet.** There is no `shortlists` table; adding one before a customer has asked
  for it is building for a hypothesis. A shortlist is a *session* artifact. See
  [`STAGE_15_STATUS.md`](STAGE_15_STATUS.md).

### Expert profile and availability — `lib/expert-profile.ts`, `components/expert-profile-view.tsx`

`GET /v1/experts/{id}` and `GET /v1/experts/{id}/availability` are anonymous and were called by
nothing. They are the two endpoints that turn a card into a decision.

**A contract asymmetry, recorded rather than hidden:** `ExpertCard` (search row) and `Expert`
(profile) do not use the same field names — `expert_id`/`name` versus `id`/`display_name`. Both are
accepted. The search shape is the one with the consumer (ranked list, directory, shortlist all read
it) and the one the backend serves, so `Expert` is the odd one out; the honest fix is to align it in
`packages/contracts/openapi/openapi.yaml` and on the backend, not to keep a dual-name parser
forever.

### Expert directory filters — `lib/experts.ts`, `components/expert-filters.tsx`

Build-time seed data, labelled as such in the file. `GET /v1/experts?available_now=true` does not
exist yet, so the directory filters run against a seed whose every field has a column behind it.
When the endpoint lands this file is **deleted** and the cards render from the response — the two
rules are the same ones `categories.ts` follows.

### Market and money — `lib/market.ts`

India first, matching the FSD's primary launch market; a demo defaulting to Singapore puts the wrong
currency in front of the audience the product is aimed at. Money is integer minor units everywhere;
the division happens once, at display, and whole units are rendered by default because an expert
rate shown as ₹20.00 reads as a synthetic number and ₹20 reads as a price.

---

## The rule that shapes all of it

*Server decides, client requests.* No surface above computes a price, a duration, a booking state, or
a rank. A missing value renders as nothing, never as a plausible placeholder — the same rule the
watch client is held to in [`WATCH_CLIENT_PARITY.md`](WATCH_CLIENT_PARITY.md).

---

## React Native parity

Full parity for the portable logic: `lib/{clarify,shortlist,demand,threads}.ts` and their stores are
present in `apps/mobile-rn` with their own tests, because the two clients cannot be allowed to
disagree about what a shortlist or a case thread *is* — neither one decides it. Storage differs by
platform (`localStorage` on web, memory in RN) and nothing else does.

Not ported: the directory filters and the profile page. Both are web-shaped surfaces with no RN
screen behind them yet.

---

## Open items

| # | Item | Why it is open |
|---|---|---|
| 1 | `GET /v1/experts?available_now=true` | Directory filters run on seed data until it lands; `lib/experts.ts` is deleted when it does |
| 2 | Contract asymmetry `expert_id`/`name` vs `id`/`display_name` | Needs an `openapi.yaml` + backend change, not another parser |
| 3 | Profile availability source | Next-window labels are read from server slots; the endpoint is thin but the fallback path is untested against a live gap |
| 4 | RN profile page + directory filters | Not ported; the portable logic is already shared |
| 5 | Wave F5 expert/business funnels → these surfaces | Signup is built (`/[locale]/signup/expert`, `/signup/business`); the handoff into a shortlist is not |

---

*Verification: `apps/web` — lint, typecheck, **235 tests**, `next build` green (2026-10-05).
`apps/mobile-rn` — typecheck, **234 tests** green.*