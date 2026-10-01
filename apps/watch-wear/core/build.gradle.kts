// Pure Kotlin/JVM. No Android plugin, no Android SDK — this module is the watch's
// contract layer and must stay testable anywhere a JDK runs.
plugins {
    kotlin("jvm")
    kotlin("plugin.serialization")
}

dependencies {
    // The same JSON contract the phone clients consume, decoded leniently.
    implementation("org.jetbrains.kotlinx:kotlinx-serialization-json:1.7.3")

    // `kotlin("test")` resolves to the JUnit 4 variant, which needs no extra
    // engine on the classpath. The suite asserts behaviour, not a framework.
    testImplementation(kotlin("test"))
}
