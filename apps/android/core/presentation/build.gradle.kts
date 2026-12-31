// ViewModels shared by the TV app and the phone app: title detail and the hybrid player.
// No UI here, so each app draws its own screens on top of the same behaviour.
plugins {
    alias(libs.plugins.android.library)
    alias(libs.plugins.kotlin.android)
}

android {
    namespace = "com.cinebase.core.presentation"
    compileSdk = 35
    defaultConfig { minSdk = 26 }
    compileOptions {
        sourceCompatibility = JavaVersion.VERSION_17
        targetCompatibility = JavaVersion.VERSION_17
    }
}

kotlin { jvmToolchain(17) }

dependencies {
    api(project(":core:player"))
    // Media session: Alexa voice transport controls on Fire TV, HDMI-CEC media keys, "Now Playing"
    implementation(libs.androidx.media3.session)
    api(libs.androidx.lifecycle.viewmodel)
}
