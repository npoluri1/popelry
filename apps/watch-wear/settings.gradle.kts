pluginManagement {
    repositories {
        google()
        mavenCentral()
        gradlePluginPortal()
    }
}

dependencyResolutionManagement {
    repositoriesMode.set(RepositoriesMode.FAIL_ON_PROJECT_REPOS)
    repositories {
        google()
        mavenCentral()
    }
}

rootProject.name = "popelry-watch-wear"

// `core` is a pure Kotlin/JVM module: models, formatting, parsing and the API
// client. It carries no Android dependency, so it builds and its tests run
// without the Android SDK — the same property `apps/watch-apple` has, and the
// reason the two clients can be kept in step.
//
// `wear` is the Wear OS application: Jetpack Compose UI on top of `core`.
include(":core", ":wear")
