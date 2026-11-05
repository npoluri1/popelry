# Stage 10 Status — Web, SEO & Growth

> Verification report for the web, SEO and growth stage. Read alongside
> [`STAGE_6_STATUS.md`](STAGE_6_STATUS.md).

---

## Verdict

**Partial — the public site is real and builds green, and the growth surfaces exist. The gate's own
word, *at scale*, is not met, and the referral programme is not built.**

`DELIVERY_PLAN.md` defines the gate as: *localized pages indexed with genuinely useful content. No
auto-generated thin pages.* Two country landing pages exist (`/markets/india`, `/markets/singapore`)
and localized SEO copy is integrated into the category and expert pages. That is a start at the gate,
not the gate: the second clause forbids solving it by generating 196 thin pages, which is exactly why
this one stays open rather than being "completed" by a script.

| Deliverable | State |
|---|---|
| Public site: home, categories, experts, how-it-works, pricing | ✅ Home, category pages, expert directory and profiles, and Ask AI exist; how-it-works is a real section on the home page and `/pricing` carries real copy |
| Country + language landing pages | 🟡 Locale routing for ten locales; **two** country landing pages (IN, SG). Per-country content is hand-written, which is the right way and does not scale |
| Localized SEO pages ("AI Experts in Singapore") | 🟡 Copy is localized and integrated into category/expert pages, and indexed per locale — but only for the two markets that exist |
| Expert signup + business signup funnels | ✅ `/signup`, `/signup/expert`, `/signup/business` are guided funnels, not API-only forms |
| Referral programme | 🟡 The wallet shows a `referralReward` row type (F6). Attribution, invite links and abuse controls are **not** built |
| Admin portal | ✅ `apps/admin` is built and signed in: analytics overview, support queues (F7) |
| Localized error copy | ✅ The backend emits `message_key` (`ApiErrorResponse`), web proxies it, and clients resolve it from their own catalogue |

---

## What was built

- **Next.js public site (`apps/web`)** — locale routing for ten locales served from generated
  catalogues in `packages/i18n/locales/`; category browse and expert directory read the Stage 2
  API, and the Ask AI box drives the Stage 3 intake. The production build is green and the i18n
  suite covers 200 assertions.
- **Shortlist / compare (`lib/shortlist.ts`, `web-store.ts`)** — the "choose between three plausible
  experts" decision aid, deliberately a session artifact with identical semantics on web and React
  Native, not a server table.- **Anonymous AI front door** — a visitor describes a problem before registering, with per-IP rate limiting enforced in the **backend**, not the AI platform. (This bullet previously claimed the AI platform enforced it; it does not — there is no limiter in `services/ai-platform`. Corrected 2026-10-01.)

---

## Open items

| # | Item | Why it is open |
|---|---|---|
| 1 | **Localized SEO pages at scale** | The gate's whole point. Two hand-written country pages exist; a generator would violate the gate's second clause, so the remaining 194 markets need real per-country content and an indexing check — `[HUMAN]` content work, not a template |
| 2 | **Referral programme** | Only the wallet-visible reward row (`REFERRAL_REWARD`) exists. Invite links, attribution and abuse controls are design work first |
| 3 | **Indexing proof** | "Indexed" is a claim about search engines, not about code. Nobody has checked that the localized pages are actually indexed, which is what the gate asks for |
| 4 | **Unit economics behind the funnels** | The funnels exist; whether converting them is profitable is the outstanding Finance gap (`docs/README.md`) |

---

*Web build: `cd apps/web && npm run build` (green); tests: `npm run test` — 235 passing. The stage is
not closeable as written, but not because the site is missing: it is because the gate asks for
indexed pages in every market and forbids generating thin ones, which is content and distribution
work with no shortcut in code.*
