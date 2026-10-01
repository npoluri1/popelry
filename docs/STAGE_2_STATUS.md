# Stage 2 Status — Catalog & Expert Supply

> Verification report. The test counts below come from running the suites, not from reading them.

---

## Verdict

**Stage 2 is complete and verified against its exit gate.**

`DELIVERY_PLAN.md` defines the gate as: *a verified expert publishes a complete
profile with skills, languages, prices and slots — and a category is added via
admin with no code change.*

| Half of the gate | State |
|---|---|
| Verified expert publishes a complete profile | ✅ `ExpertProfileService.publish` refuses an incomplete profile; `ExpertSupplyTest` drives apply → skills → languages → documents → verification decision → publish → public search |
| Category added via admin with no code change | ✅ `POST /v1/admin/catalog/*` writes rows; the web app renders them because it reads the catalogue from the API (`apps/web/src/lib/catalog.ts`) rather than from a bundled list |

Both halves were confirmed over real HTTP against a seeded database, and the
browse surfaces were confirmed against the built web app (see *Live
verification*).

---

## Verification

| Suite | Command | Result |
|---|---|---|
| Backend (all) | `bash scripts/test-backend.sh` | ✅ **82 passed**, 0 failed, BUILD SUCCESS |
| Catalogue + translation | `-Dtest=CatalogApiTest,TranslationServiceTest` | ✅ 9 passed |
| Expert supply | `-Dtest=ExpertSupplyTest` | ✅ 3 passed |
| Trust score | `-Dtest=TrustScoreServiceTest` | ✅ 6 passed |
| Web | `npx vitest run` in `apps/web` | ✅ 46 passed |
| Web build | `npx next build` in `apps/web` | ✅ 63 static pages generated |

---

## What was built

**Catalogue (`catalog/`)**

- `CatalogService` + `CatalogController` — public reads at `/v1/catalog/*`:
  categories with their subcategory and service tree, and countries.
- `CatalogAdminService` + `AdminCatalogController` — writes at
  `/v1/admin/catalog/*` behind `catalog:write`. Creating a category, a
  subcategory, a service or a translation is a row, not a deployment. That is the
  whole point of the first half of the exit gate.
- `TranslationService` — one resolution order, `locale → en → humanised key`.
  The final step is what keeps an untranslated string from rendering as an empty
  label: `CAR_SERVICE` becomes "Car service" rather than blank.

**Supply (`expert/`)**

- `ExpertProfileService` — the owner-facing profile (headline, bio, skills,
  languages, pricing, experience) and its publication rules.
- `ExpertVerificationService` — document submission, the admin claim/decide
  workflow, and the derivation of `verification_status = VERIFIED` from approved
  claims. An expert cannot mark themselves verified.
- `ExpertAvailabilityService` — recurring weekly slots plus a self-expiring
  presence window (15–240 minutes). Presence expires on its own, so an expert who
  closes the app is not "available now" forever.
- `TrustScoreService` — the showcase score out of 100, from six weighted
  components; `SCORE_VERSION` identifies the formula that produced a stored row.
- `ExpertRepository`, `ExpertController` (`/v1/experts` public search and detail,
  `/v1/experts/me/*` owner endpoints, `/v1/experts/apply`) and
  `AdminExpertController` (`/v1/admin/experts/pending-verification`).

**Migrations**

- `V5__stage2_reference_data.sql` — subcategories, skills, services, and
  translations for `hi` and `te`.
- `V6__expert_supply.sql` — `profile_published_at`, `available_until`,
  `expert_trust_scores`, and the verification claim columns.
- `V7__demo_supply.sql` — **14 verified, published demo experts** (12 IN, 2 SG)
  with skills, proficiency derived from experience, languages, approved
  verifications, two recurring slots each, ratings and response/repeat/cancel
  counters. Idempotent. Passwords are `NULL`: these are fixtures with profiles,
  not login accounts.

---

## Defects found and fixed in this pass

| # | Defect | Why it mattered |
|---|---|---|
| 1 | **`JsonNode.at()` used for non-pointer access.** Tests called `at("name")`, which throws `Invalid input: JSON Pointer expression must start with '/'`. | Every catalogue and supply assertion was invalid, and the failure looked like a contract break rather than a test bug. Replaced with `.path(...)`. |
| 2 | **The web app rendered a bundled catalogue, not the database one.** `lib/categories.ts` was the source for the home rail and the category page. | The exit gate says an admin-added category appears with no code change, and a hard-coded list makes that false — an admin would add a row and see nothing. `lib/catalog.ts` now fetches `/v1/catalog/categories` with a 60-second revalidate and falls back to the seed **visibly**, stating which source rendered. |
| 3 | **`response_rate` and `repeat_customer_rate` are percentages (0–100), the card treats them as fractions.** | The expert card prints `rate × 100`. Rendering 96 as 9600% reads as a design failure and is a missing division. Normalised in `apps/web/src/lib/experts-api.ts` and `apps/mobile-rn/src/api.ts`, with a test in each. |

---

## Notable design decisions

- **The trust score stores its components, not just the total.** A score of 62
  that cannot be explained is a support ticket, and "the algorithm says so" is not
  an answer. Support can read the breakdown and say "your cancellations cost you
  9 points".
- **Confidence is bounded by sample size.** The rating and completion components
  scale with how much evidence exists, so a new expert with one five-star review
  lands in the middle rather than first. Being ranked top on one review produces
  one bad booking and then a collapse.
- **Weights are in one place and sum to 1.0**, asserted by a unit test.
  Verification and rating dominate at 0.25 each, because verification is the only
  component that reflects something we checked ourselves; response rate and
  completion counts can be gamed by accepting everything and delivering nothing.
- **The score is recomputed, never incrementally adjusted.** Incremental updates
  to a weighted sum drift, and a number adjusted in seven places cannot be
  audited.
- **Publication is a state transition with preconditions, not a flag.** A profile
  missing languages, pricing or a verified claim is refused rather than published
  incomplete, because the exit gate is about a *complete* profile.
- **An expert cannot verify themselves.** The claim/decide workflow is
  admin-side; `VERIFIED` is derived from approved claims.
- **Presence self-expires.** `available_until` is clamped to 15–240 minutes and
  compared against `now()` in the query, so a crashed client cannot leave someone
  listed as available.
- **The web app's seed is labelled, not deleted.** A front-end-only checkout has
  no database, and an empty expert rail reads as "no supply", which is a worse
  lie than a visibly stale one. The page states its source.

---

## Live verification

Against the running stack (Postgres + Redis + the backend in Docker, AI platform
on the host):

```
GET /v1/experts?country_code=IN&limit=4
  → Aarav Menon 95.9 · Priya Raghavan 94.3 · Imran Shaikh 93.5 · Rohan Iyer 91.7

GET /v1/catalog/categories?locale=te
  → 5 categories, each with its subcategory and service tree,
    names in Telugu (ఏఐ మరియు టెక్నాలజీ, ఏఐ కన్సల్టింగ్, ఎల్ఎల్ఎమ్ ఇంటిగ్రేషన్, …)

npx next build (apps/web), with the backend up
  → 63 pages prerendered; te/categories/AI_TECHNOLOGY.html contains the Telugu
    category and service names, a real database expert (Aarav Menon), a ₹ rate,
    and the "live profiles" notice rather than the seed notice
```

The last line is the exit gate in a single artefact: the page was rendered from
the database, in a locale the database alone knows about, with a real expert
under it.

---

## Known limitations

- **No expert-facing UI yet.** Profiles, slots and verification are API-complete;
  the onboarding screens are not built. Stage 2's gate is satisfiable over HTTP
  and is not yet satisfiable by a person with a phone.
- **Verification is a human decision with no document scanning.** `scan_status`
  exists on documents; no scanner is wired, so "approved" means an admin read it.
- **Search is SQL, not a search index.** Fine at hundreds of experts; a
  `tsvector` or an external index is the next step, and the `search` query is the
  single seam where that changes.
- **Ratings are counters, not a review pipeline.** `rating_avg`/`rating_count`
  are columns; Stage 8 owns the review flow that will maintain them.
- **`city_id` is returned, not a city name,** from the expert search endpoint.
  The match path resolves names because it needs them for explanations; the browse
  path does not yet.
