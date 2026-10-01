// Versions track apps/mobile/android so the two Android surfaces in this repo do
// not drift onto different AGP/Kotlin lines.
plugins {
    kotlin("jvm") version "2.1.0" apply false
    kotlin("plugin.serialization") version "2.1.0" apply false
    kotlin("android") version "2.1.0" apply false
    id("org.jetbrains.kotlin.plugin.compose") version "2.1.0" apply false
    id("com.android.application") version "8.9.1" apply false
}
