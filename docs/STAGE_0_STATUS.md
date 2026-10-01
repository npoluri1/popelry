# Stage 0 Status — Foundation

> Verification report. Every claim below was produced by running a command on
> 2026-09-29, not by reading a file. Commands are given so they can be re-run.
>
> **Superseded, in part.** This is a Stage 0 snapshot: the test counts below are
> the counts *at that point*, and Stages 1–3 have added tests since. Current
> figures live in the later status reports (`STAGE_2_STATUS.md`,
> `STAGE_3_STATUS.md`) and are best re-derived by running the commands. The
> architecture, exit-gate reasoning and limitations recorded here still hold.

---

## Verdict

**The code foundation is complete and verified end to end. The document gate is not.**

`DELIVERY_PLAN.md` §3 defines Stage 0 as a documentation gate — five engineering
documents plus PRD and UI/UX, and explicitly *no code*. `README.md` defines
Stage 0 as the code foundation. Both readings were live in this repository at the
same time, which is why Stage 0 read as "in progress" indefinitely. They are
resolved here as two separate exits:

| Exit | Definition | State |
|---|---|---|
| **A — Code foundation** | Schema, contracts, CI, local infra, all services run and tested | ✅ **Complete and verified** |
| **B — Document gate** | Five engineering docs **+ PRD + UI/UX spec + unit economics** | ⚠️ **5 of 8** — PRD, UI/UX and unit economics outstanding |

Stage 1 is unblocked by Exit A and not blocked by Exit B for *identity* work,
because the PRD gap is about scope, not about authentication.

---

## Verification results

| Service | Command | Result |
|---|---|---|
| AI platform | `make test-ai` | ✅ **82 passed**, 81% coverage (gate 70%) · ruff clean · mypy strict clean |
| Web | `make test-web` | ✅ **15 passed** · lint clean · typecheck clean · builds 53 routes |
| Admin | `make test-admin` | ✅ **4 passed** · lint clean · typecheck clean |
| React Native client | `make test-mobile-rn` | ✅ **8 passed** · typecheck clean · **Metro bundles 583 modules** |
| Backend (Docker) | `make up-apps` | ✅ image builds, Flyway migrates, `/actuator/health` = `UP` |
| Full stack | `make smoke` | ✅ **12 passed, 0 failed** |

> The `make` targets above were verified by running their underlying commands on
> this machine (`uv run pytest`, `npm run test`, `bash scripts/smoke.sh`). `make`
> itself is not installed here, nor is `terraform` (needed only by `make db-check`,
> which CI covers).

**109 tests in total.** At the start of this pass, `make test` failed outright:
`npm run test` in both web and admin exited 1 with "No test files found", and the
backend reported `DOWN`.

### End-to-end evidence

The smoke test drives the same HTTP surface the apps call:

- emergency text → `EMERGENCY_GUIDANCE`, `flow_halted: true`, India numbers `101`/`108`
- normal text → classified `auto_troubleshooting` / `AUTO`, `disclosure: ai_assistant`
- the AI platform's log shows `GET http://localhost:8080/internal/catalog/keys 200`,
  i.e. it read the **live catalog**, it did not fall back to the seed

---

## Defects found and fixed in this pass

| # | Defect | Why it mattered |
|---|---|---|
| 1 | **The "Ask AI" button was dead.** The home page posted to `/${locale}/api/ai/intake`, which did not exist. | The primary call to action on the home page returned a 404. Nothing tested it, because there were no web tests. |
| 2 | **The backend reported `DOWN` on startup.** `spring-boot-starter-amqp` was on the classpath with zero usages and no broker in the stack, so Rabbit's health indicator failed every probe. | A load balancer or orchestrator gating on `/actuator/health` refuses traffic to an application that is working. The architecture specifies SQS, not RabbitMQ. |
| 3 | **Web and admin test targets failed.** `vitest run` exits 1 when no test files exist. | `make test` was broken, and CI never noticed because CI does not run the JS test suites. |
| 4 | **The mobile app did not exist as an app.** Two library files and a `pubspec.yaml`, no `main.dart`, no platform folders. | Nothing to build, so "test on mobile" was not possible. |
| 5 | **The Flutter `pubspec.yaml` could not resolve.** It declared `webrtc_flutter` and `crashlytics_flutter`, which do not exist on pub.dev (`flutter_webrtc` and `firebase_crashlytics` do). | `flutter pub get` fails outright, so the app could never build on any machine. |
| 6 | **`make scan` and `make docs` were broken**; `make up-apps` was referenced by a compose comment and did not exist. | `scan` invoked an undefined `scanner:latest` service; `docs` used the Windows `type` builtin with a backslash path. |
| 7 | **`README.md` said `make up` starts MinIO.** The compose file uses LocalStack. | A contributor following the README looks for a service that is not there. |
| 8 | **`.visually-hidden` was referenced but never defined**, so an accessibility label rendered as visible text. | A screen-reader label became page copy. |

---

## How to run and test

### Docker-free — AI platform, web, and both mobile clients

Nothing here needs Docker, Postgres, Redis or Java. The AI platform serves the
Wave 1 catalog from `app/core/seed_catalog.py`, which mirrors Flyway V1/V2.

```bash
make dev-ai     # terminal 1 — FastAPI on :8000, no dependencies
make dev-web    # terminal 2 — Next.js on :3000
make smoke      # terminal 3 — 12 assertions against the running service
```

Then open <http://localhost:3000/en> and use the Ask AI box.

```bash
make mobile-rn  # Expo. Press `w` for web, or scan the QR code with Expo Go.
```

### With Docker — the full stack

```bash
make up         # Postgres, Redis, LocalStack
make migrate    # Flyway
make up-apps    # backend :8080 + AI platform :8000, built from source
make smoke      # all 12 assertions, including backend and catalog
```

The backend builds inside Docker, so **a local JDK is not required**. A local JDK
is required only for `make backend` and `make test-backend`.

### Where each client points

| Client | Default API base | Notes |
|---|---|---|
| Web | `/api/ai/intake` on its own origin | Next route handler proxies server-side; the browser never reaches the AI platform |
| Flutter | `http://10.0.2.2:8000` | Android emulator host mapping. Override with `--dart-define=API_BASE_URL=...` |
| React Native (Expo) | `http://localhost:8000` | Override with `EXPO_PUBLIC_API_BASE_URL=...` |
| iOS simulator / web | `http://localhost:8000` | Shares the host network |

---

## Mobile stacks

Two clients exist, deliberately, and the cost is real: two codebases is roughly
double the maintenance for one product. It is accepted here only because it
answers a specific question.

| | **Flutter** (`apps/mobile`) | **React Native / Expo** (`apps/mobile-rn`) |
|---|---|---|
| Status | Complete source, **not yet compiled** — no Flutter SDK on this machine | **Bundles and runs**, verified |
| Role | The production app (MASTER_PLAN §3) | Run-and-see client; no SDK install required |
| Shared with the other | The same OpenAPI contract, the same `/internal/v1/intake` shape | |
| Watches | ❌ cannot target watchOS | ❌ cannot target watchOS |

**On watches:** neither Flutter nor React Native can build a watchOS app. The
watch requirement is met by Swift/watchOS and Kotlin/Wear OS, which is already
what `MASTER_PLAN.md` and `DELIVERY_PLAN.md` specify — Phase **1.5**, post-MVP,
and the docs are explicit: *do not start with the watch.* Adding React Native
does not change this; a watch app is a separate target in either case.

---

## Outstanding before Stage 0's document gate closes

| Item | Owner | Impact |
|---|---|---|
| `PRD.md` | Product | Acceptance criteria for every later stage |
| `UI_UX_SPEC.md` | Design | ~80–120 screens across Web, Android, iOS, Admin |
| Unit-economics model v1 | Finance | Current ₹20/min and S$0.50/min are illustrative |
| Competitor gap study | Product | **Blocks heavy dev investment** (FSD §4.4, R1) |
| Legal: India PA, Singapore PSA/MAS, PDPA, DPDP | Legal | Blocks launch (R3) |

None of these blocks Stage 1. Two of them (competitor study, legal) can stop the
project independently of how good the engineering is.

---

## Known limitations of this foundation

Stated plainly, so they are not mistaken for finished work:

- **The AI provider is `mock`.** Real providers (`anthropic`, `openai`) are
  implemented but need a key. The mock is deterministic keyword routing, not a
  classifier.
- **The intake proxy is a Next.js route handler, not the Java backend.** That is
  a Stage 3 move. It is clearly marked in the route's header comment.
- **The Flutter app has not been compiled.** The Dart may still have errors the
  analyzer would catch. `flutter analyze && flutter test` is the first thing to
  run once the SDK is installed.
- **`apps/mobile-rn` is not in CI**, and CI does not run any JavaScript test
  suite yet. Both should change.
- **No authentication on the intake path.** Expected at this stage; the endpoint
  is internal-only by network position, not by control.
