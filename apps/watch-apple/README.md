# popelry — Apple Watch (Phase 1.5)

SwiftUI watch app. **Phase 1.5 scope**: voice "Ask Expert" (later), experts
available now, upcoming consultation, complications. The delivery plan is
explicit: *do not start with the watch* — this package exists so the supply
surface is ready when the MVP proves repeat usage, not as a parallel product.

## Layout

```
apps/watch-apple/
├── Package.swift                     # Swift Package: library + Swift Testing target
├── Sources/PopelryWatch/
│   ├── Models.swift                  # WatchExpert / WatchMatch / formatting
│   ├── WatchAPIClient.swift          # GET /v1/experts (backend, never the AI service)
│   └── ExpertListView.swift          # SwiftUI list + glanceable row
└── Tests/PopelryWatchTests/
    └── WatchAppTests.swift           # Swift Testing (@Test/#expect)
```

The library target is pure Swift (no WatchKit import), so the whole contract
layer is unit-testable on any machine with a Swift toolchain — no simulator
required. The SwiftUI views compile under watchOS; the package builds and tests
on macOS with Xcode installed.

## Build & test (macOS + Xcode)

```bash
cd apps/watch-apple
swift test        # Swift Testing suite
swift build       # library + views
```

To run on a watch simulator, add a `watchOS` application target in Xcode that
wraps this package (`File → Add Package Dependencies`, local path), or use it
as a dependency of the iOS app.

## Contract notes

- The watch calls the **backend** (`/v1/experts`), never the AI platform — the
  same rule every client follows.
- The `{ success, data }` envelope is unwrapped once, in `WatchAPIClient`.
- A row without an `expert_id` is dropped, not rendered.
- A missing price is `nil`, never `0`: free and unknown render differently.
