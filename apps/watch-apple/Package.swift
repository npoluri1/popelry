// swift-tools-version: 6.0
//
// The tools-version line is required. Without it SwiftPM assumes 3.1.0 and a
// current toolchain refuses the package outright. 6.0 is the floor for the
// bundled Swift Testing module the test target imports.

import PackageDescription

let package = Package(
    name: "PopelryWatch",
    platforms: [
        // watchOS 10 is the Phase 1.5 floor: SwiftUI helpers used here
        // (ContainerRelativeShape .text styles, .widgetCapability) need it.
        .watchOS(.v10)
    ],
    products: [
        .library(name: "PopelryWatch", targets: ["PopelryWatch"]),
    ],
    targets: [
        // The shared model + client layer. Pure Swift, no WatchKit import, so
        // the same target compiles under Linux CI and is unit-testable without
        // a simulator.
        .target(
            name: "PopelryWatch",
            path: "Sources/PopelryWatch"
        ),
        .testTarget(
            name: "PopelryWatchTests",
            dependencies: ["PopelryWatch"],
            path: "Tests/PopelryWatchTests"
        ),
    ],
    // Swift 5 language mode. The sources predate a tools-version declaration
    // (implicitly Swift 5); Swift 6 mode additionally requires URLSession to be
    // Sendable, which it is on Apple platforms but not in Linux's
    // FoundationNetworking. Pinning the mode keeps one package compiling the
    // same way on the watch and in CI.
    swiftLanguageModes: [.v5]
)
