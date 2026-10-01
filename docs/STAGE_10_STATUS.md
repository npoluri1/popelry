# Stage 10 Status — Web, SEO & Growth

> Verification report for the web, SEO and growth stage. Read alongside
> [`STAGE_6_STATUS.md`](STAGE_6_STATUS.md).

---

## Verdict

**Partial — the public site is real and builds green; the SEO and funnel halves that justify Next.js
are not built.**

`DELIVERY_PLAN.md` defines the gate as: *localized pages indexed with genuinely useful content. No
auto-generated thin pages.*

| Deliverable | State |
|---|---|
| Public site: home, categories, experts, how-it-works, pricing | ⚠️ Home, category pages, expert directory and profiles, and Ask AI exist; how-it-works / pricing pages are not complete |
| Country + language landing pages | ⚠️ Locale routing exists (`/en`, `/hi`, …); country landing pages do not |
| Localized SEO pages ("AI Experts in Singapore") | ❌ Not built |
| Expert signup + business signup funnels | ❌ Not built (expert onboarding is API-only) |
| Referral programme | ❌ Not built |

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
| 1 | **Localized SEO pages at scale** | The gate's whole point; none exist. Must be genuinely useful, not thin |
| 2 | **Country landing pages** | Depends on per-country content, not just a route |
| 3 | **Expert + business signup funnels** | Onboarding is API-only; no guided funnel |
| 4 | **Referral programme** | Attribution and abuse controls are design work first |
| 5 | **Admin portal** | `apps/admin` is a skeleton; the operational views in `API_SPEC.md` §13 are not there |
| 6 | **Pricing / how-it-works content** | Not written; the strings that mention them are placeholders |
| 7 | **Localized error copy** | `API_SPEC.md` §15: error `message` is English; a `message_key` is not yet emitted |

---

*Web build: `cd apps/web && npm run build`; tests: `npm run test`. SEO pages are the gate and are
absent, so this stage is not closeable as written.*
