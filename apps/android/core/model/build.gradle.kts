// Pure Kotlin DTOs for the CineBase /api/v1 JSON. No Android dependencies, so the future
// phone app (and unit tests) reuse them as-is.
plugins {
    alias(libs.plugins.kotlin.jvm)
    alias(libs.plugins.kotlin.serialization)
}

kotlin { jvmToolchain(17) }

dependencies {
    api(libs.kotlinx.serialization.json)
    testImplementation(libs.junit)
}
