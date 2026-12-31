// Playback engine (plan.md §3.3): Media3 ExoPlayer setup, source ordering, embed-URL building,
// the headless WebView stream sniffer and the ad-shielded WebView fallback. No Compose UI here;
// the player screen lives in :feature:player.
plugins {
    alias(libs.plugins.android.library)
    alias(libs.plugins.kotlin.android)
}

android {
    namespace = "com.cinebase.core.player"
    compileSdk = 35
    defaultConfig { minSdk = 26 }
    compileOptions {
        sourceCompatibility = JavaVersion.VERSION_17
        targetCompatibility = JavaVersion.VERSION_17
    }
}

kotlin { jvmToolchain(17) }

dependencies {
    api(project(":core:data"))
    api(libs.androidx.media3.exoplayer)
    api(libs.androidx.media3.ui)
    implementation(libs.androidx.media3.exoplayer.hls)
    implementation(libs.androidx.media3.datasource.okhttp)

    testImplementation(libs.junit)
    testImplementation(libs.okhttp.mockwebserver)
}
