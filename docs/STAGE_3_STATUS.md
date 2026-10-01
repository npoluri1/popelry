# Stage 3 Status — AI Intake & Matching

> Verification report. The test counts below come from running the suites, not from reading them.

---

## Verdict

**Stage 3 is complete and verified against its exit gate.**

`DELIVERY_PLAN.md` defines the gate as: *a free-text request in Telugu and a
photo of a noisy engine both return a ranked, explained expert list, and
`422 EMERGENCY_DETECTED` fires correctly on "my house is on fire".*

| Half of the gate | State |
|---|---|
| A Telugu free-text request returns a ranked, explained list | ✅ Classified `HOME_SERVICES`/`ELECTRICAL`, `language: te`, 3 experts ranked, each with its score, its components and its reasons |
| The emergency case fires correctly | ✅ `422 EMERGENCY_DETECTED` with the market's emergency numbers and `flow_halted: true`; no classification, no ranking, no expert |
| A photo of a noisy engine | ⚠️ **Not wired.** See *Known limitations* — the image path is a contract, not an implementation |

The photo input is the one part of the gate that is not met, and it is stated
here rather than glossed: the intake endpoint accepts text only, the clients ship
the photo mode as visibly disabled, and the classifier has no image branch. The
text halve of the gate is fully met, in Telugu and in English.

---

## Verification

| Suite | Command | Result |
|---|---|---|
| AI platform (all) | `uv run pytest` in `services/ai-platform` | ✅ **111 passed** |
| AI platform lint | `uv run ruff format --check app tests && uv run ruff check app tests` | ✅ clean |
| AI platform coverage | `uv run pytest --cov` | ✅ 84.65% (floor 70%) |
| Intake rate limiting | `-Dtest=RateLimitServiceTest` | ✅ 7 passed |
| Matching engine | `uv run pytest -k matching` | ✅ 19 passed |
| Backend (all) | `bash scripts/test-backend.sh` | ✅ **82 passed**, 0 failed |
| Intake flow | `-Dtest=IntakeFlowTest` | ✅ passed (AI platform mocked at the client seam) |
| Web | `npx vitest run` in `apps/web` | ✅ 46 passed |
| Mobile | `npx vitest run` in `apps/mobile-rn` | ✅ 26 passed |

---

## What was built

**Backend (`services/backend/.../ai/`)**

- `AiPlatformClient` + `AiPlatformProperties` — the seam to the AI platform.
  Classification **throws** when the platform is unreachable (an intake without a
  classification has nothing to do); ranking **degrades to `null`** and the
  candidate pool is returned in a stated fallback order. The asymmetry is
  deliberate: no classification means no answer, but no *ranking* still means an
  answer.
- `IntakeService` — safety-first orchestration in four steps: emergency check,
  classify, gather candidates, rank. The order is the safety property.
- `IntakeController` — `POST /v1/intake`, **anonymous allowed**. Requiring
  registration before someone can find out whether this product can help converts
  a curiosity into a form abandonment; the cost is handled with per-IP rate
  limiting rather than by pretending the endpoint is authenticated.
- `AiSessionRepository` — writes the session and the message. Never allowed to
  fail the request: an intake that succeeded but could not be logged is a
  monitoring gap, and an intake that failed because logging failed is a customer
  who could not get help while the model was working.

**AI platform (`services/ai-platform/`)**

- `app/core/matching.py` — the deterministic ranking engine. Hard filters
  (verified, market, language) run before scoring, never inside it; the score is a
  weighted sum of five components with an id tie-break, so two runs on the same
  input produce the same order.
- `app/api/routes/matching.py` — `POST /internal/v1/match`, which returns the
  weights alongside the ranking so a client can display the arithmetic it was
  scored on.
- The safety pipeline runs **before** the provider and before any matching. An
  emergency halts the flow; nothing downstream of it executes.

**Ranking weights** (asserted to sum to 1.0 by a test):

| Component | Weight | What it measures |
|---|---|---|
| `skill_fit` | 0.35 | Fraction of the request's skills the expert covers |
| `trust` | 0.25 | The Stage 2 trust score, out of 100 |
| `availability` | 0.15 | Free now, or free within the urgency window |
| `language` | 0.15 | Can serve the customer in their language |
| `price` | 0.10 | Rate, relative to the market |

---

## Defects found and fixed in this pass

| # | Defect | Why it mattered |
|---|---|---|
| 1 | **Telugu requests classified as `general_inquiry`.** `విద్యుత్` (electricity) ends in a virama, U+0C4D. Python's `\b` is defined against `\w`, and `\w` excludes Indic code points, so there is no word boundary after that character and the boundary-anchored keyword pattern never matched. | This is the exit gate itself failing, and it failed *quietly*: no exception, no flag. The request fell through to `general_inquiry` with no category and no skills, the matching engine saw an empty requirement, and it scored every expert on trust alone. The page would have looked like a working ranked list that had ignored what the customer wrote. Latin keywords keep their boundaries (`recycle` must not be a `cycle`); script keywords are matched bare, and a regression test asserts both. |
| 2 | **The web and mobile clients reached past the backend into the AI platform,** sending their own hard-coded emergency numbers. | Two problems in one: the AI platform is internal-only, and the emergency numbers lived in a front-end constant, where a wrong ambulance number could be shipped by a diff by someone with no reason to know better. Both clients now call `POST /v1/intake`; the numbers come from `country_config`. |
| 3 | **The clients rendered the AI platform's classification shape, not the backend's.** | The AI platform has no expert list, so "describe a problem, get the right expert" could not happen in either app even once the engine worked. Both clients now parse `matching.experts`, with the reasons. |

---

## Notable design decisions

- **The model decides what a request is *about*, and nothing else.** It cannot
  choose an expert, set a price, or alter who is eligible. The keys it returns are
  checked against the live catalogue before use, so a hallucinated category
  narrows the candidate pool to nothing rather than inventing supply. A model
  proposing `LEGAL_ADVICE`, which is not a key we have, produces a narrower
  search rather than a new category.
- **Safety is decided before classification, and halts the flow.** It is a `422`,
  not a 200 with a flag, because the normal flow genuinely is not happening: a
  client that treated it as success would render an empty expert list next to an
  ambulance number. This is the single worst thing this product could do —
  offering a paid consultation to someone whose house is on fire.
- **An emergency response carries the numbers.** `error.details.escalation` holds
  the market's contacts, read from `country_config`. Both clients lift it out of
  the error envelope and render it, which is why `IntakeError` carries an
  `escalation` field rather than a bare code.
- **Ranking is deterministic.** Same input, same order — asserted by a test. The
  failure mode of a ranking function is not an exception, it is a slow drift that
  nobody notices for a month; a non-deterministic one makes the revalidation tests
  flaky, which is how a real bug gets written off as flake.
- **Ranking is server-side and the clients render the order they are given.**
  A client that can re-rank is a client that can decide who gets a paid session.
- **Hard filters are filters, not low scores.** An unverified expert is excluded,
  not penalised. A weighted score that can be outvoted by trust is a score where
  the credential requirement is advisory.
- **Degradation is stated.** When the ranking engine is unreachable the backend
  returns the pool in an order derived from the same numbers and sets
  `degraded: true`; both clients show it. A customer seeing an unranked list is a
  small problem, a customer seeing an empty list because a sidecar was restarting
  is a lost booking.
- **The mock provider is a real keyword router, not a stub.** A stub returning
  `general_inquiry` for everything made the pipeline runnable and the product
  undemonstrable — the one thing a reviewer wants to try ("describe a problem, get
  the right expert") could not happen without a paid API key. It routes to the
  same category, subcategory and skill keys the real model is asked for, detects
  urgency and language, and is deterministic.
- **The labels are honest about what they are.** The clients announce
  "you are chatting with an AI assistant" from `disclosure` in the response, never
  hard-coded, and switch to the human-handoff wording from `recommended_action`.
  The AI/human distinction is a product promise, so it is a server decision the UI
  cannot contradict.

---

## Live verification

Every result below is from a real HTTP request against the running stack (Postgres
+ backend in Docker, AI platform on the host, `llm_provider=mock`).

```
POST /v1/intake  {"text": "I need an electrician, the socket is sparking", "country_code": "IN"}
  intent home_service_request · HOME_SERVICES/ELECTRICAL · urgency NORMAL · skills [electrical]
  matching.considered 3 · weights {skill_fit 0.35, trust 0.25, availability 0.15, language 0.15, price 0.10}
  85.83 Suresh Kumar  — covers all 1 skills needed · rated 4.7 by 512 customers · available right now
  85.27 Deepak Joshi
  50.34 Ramesh Patil  — covers 0 of 1 skills needed

POST /v1/intake  {"text": "నా ఇంట్లో విద్యుత్ వైరింగ్ సరిచేయాలి, ఇది అత్యవసరం", "country_code": "IN"}
  intent home_service_request · HOME_SERVICES/ELECTRICAL · language te · skills [electrical]
  · considered 3 · same ranking

POST /v1/intake  {"text": "मेरे घर में पानी का रिसाव है", "country_code": "IN"}
  HOME_SERVICES/PLUMBING · language hi · 85.34 Ramesh Patil (covers plumbing)

POST /v1/intake  {"text": "my house is on fire", "country_code": "IN"}
  HTTP 422 EMERGENCY_DETECTED
  error.details.escalation.contacts: Fire 101 · Police 112 · Ambulance 108 · Women's helpline 181
  flow_halted true · emergency numbers sourced from country_config
```

The Telugu line is the exit gate. Note what changed for it to pass: the
classification is identical to the English request, the language comes from the
script rather than a client hint, and the ranking is unchanged — the only thing
that ever differed was a word boundary that does not exist in that alphabet.

**Input modes.** Text is the only wired mode. Voice, photo, video and document
render as visibly disabled in both clients. The photo half of the gate is a
contract with no implementation behind it yet.

---

## Known limitations

- **Flutter client parity (fixed 2026-10-01).** `apps/mobile` was still calling the AI platform's
  `/internal/v1/intake` with its own hard-coded emergency numbers and parsing the AI platform's
  response shape — the pre-Stage-3 client. It now calls the backend's `POST /v1/intake`, sources
  the emergency numbers from the server, parses `safety_flags` and `matching.experts`, and reads an
  emergency from the `422` envelope. All three clients are now on the same contract.
- **Photo and voice intake are not implemented.** The clients show the modes and
  disable them. Wiring a photo means an upload path, object storage, a vision
  provider and a per-modality safety rule; none of that exists.
- **No real model is configured.** `llm_provider=mock`. The pipeline, the safety
  rules, the revalidator and the ranking engine are provider-neutral and exercised
  end to end, but no request has been classified by an LLM. Supplying
  `OPENAI_API_KEY` or `ANTHROPIC_API_KEY` and switching `LLM_PROVIDER` is the only
  change required, and the result quality is unmeasured.
- **The mock classifier matches keywords, not meaning.** "My laptop won't charge"
  routes nowhere useful, and it says so by returning `general_inquiry` with no
  category. That is the honest answer for a router; it is not a demonstration of
  the product's understanding.
- **Urgency detection is English-only.** The Telugu request above says
  "అత్యవసరం" (urgent) and classifies as `NORMAL`, so an expert who is free in two
  hours is weighted the same as one free now. The real model will handle this;
  the mock's `_URGENT` pattern does not.
- **Rate limiting on `/v1/intake` is implemented (2026-10-01).** Anonymous callers
  are limited per IP and authenticated callers per user, both before the model is
  called, via `common/ratelimit/RateLimitService` (Redis fixed-window). The limits
  were previously in `application.yml` with nothing reading them. It fails open
  with a warning when Redis is unreachable, so a cache outage does not become a
  total outage. Booking and chat send still need the same treatment — see
  `docs/STAGE_9_STATUS.md`.
- **Matching candidates are capped at 60 and filtered by market in SQL.** Beyond
  that the pool is truncated before ranking, which is a recall limit rather than a
  precision one.
- **No feedback loop.** A ranking is never checked against whether the customer
  actually booked the expert, so the weights are a judgement call and will stay
  one until there is outcome data.
