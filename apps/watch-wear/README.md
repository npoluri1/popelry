# popelry — Wear OS (Phase 1.5)

Kotlin + Jetpack Compose Wear OS app, the counterpart to `apps/watch-apple`. The
same Phase 1.5 rule applies: **do not start with the watch.** This module exists
so the supply surface is ready when the MVP proves repeat usage, not as a
parallel product.

## Layout

```
apps/watch-wear/
├── settings.gradle.kts
├── build.gradle.kts            # plugin versions, shared with apps/mobile/android
├── core/                       # pure Kotlin/JVM — NO Android dependency
│   └── src/main/kotlin/com/popelry/watch/
│       ├── Models.kt           # WatchExpert / WatchMatch
│       ├── WatchFormatting.kt  # price / amount / rating labels
│       ├── Availability.kt     # slot parsing + next-slot selection
│       ├── Estimate.kt         # server-resolved cost estimate
│       └── WatchApiClient.kt   # GET /v1/experts, availability, estimate
│   └── src/test/kotlin/…       # 20 tests, ported 1:1 from the Apple package
└── wear/                       # Wear OS application (Compose for Wear OS)
    └── src/main/…
        ├── MainActivity.kt
        └── ExpertListScreen.kt # ScalingLazyColumn of glanceable rows
```

`core` deliberately carries no Android plugin, so the whole contract layer builds
and its tests run with nothing but a JDK — the same property the Apple package
has, and the reason the two clients can be kept in step.

## Build & test

```bash
# contract layer — needs a JDK only
./gradlew :core:test

# Wear OS app — needs the Android SDK
./gradlew :wear:assembleDebug
```

Both modules target the versions declared in `build.gradle.kts`, which track
`apps/mobile/android` (AGP 8.9.1, Kotlin 2.1.0, Gradle 8.12).

## Contract notes

- The watch calls the **backend** (`/v1/experts`), never the AI platform — the
  same rule every client follows.
- The `{ success, data }` envelope is unwrapped once, in `WatchApiClient`.
- A row without an `expert_id` is dropped, not rendered.
- A missing price is `null`, never `0`: free and unknown render differently.
- Nothing in `core` computes a price; it formats what the server sent (rule 1).
