import java.util.Properties

plugins {
    alias(libs.plugins.android.application)
    alias(libs.plugins.kotlin.android)
    alias(libs.plugins.kotlin.compose)
}

// Server the app talks to: gradle.properties `cinebase.baseUrl`, or -Pcinebase.baseUrl=... on the command line
val baseUrl = (project.findProperty("cinebase.baseUrl") as String?) ?: "http://10.0.2.2:3000"
// Kari, the stream finder Direct (Auto) asks first: `cinebase.kariUrl`, or empty to ask the server (/api/v1/kari)
val kariUrl = ((project.findProperty("cinebase.kariUrl") as String?) ?: "").trim()

// Release signing. The key and its passwords live outside git: keystore.properties next to
// settings.gradle.kts (ignored by git) names the key file. Without it, release builds stay unsigned.
val signing = Properties().apply {
    rootProject.file("keystore.properties").takeIf { it.exists() }?.inputStream()?.use { load(it) }
}

android {
    namespace = "com.cinebase.tv"
    compileSdk = 35

    defaultConfig {
        applicationId = "com.cinebase.tv"
        minSdk = 26
        targetSdk = 35
        versionCode = 3
        versionName = "0.3.1"
        buildConfigField("String", "BASE_URL", "\"$baseUrl\"")
        buildConfigField("String", "KARI_API_URL", "\"$kariUrl\"")
    }

    signingConfigs {
        if (signing.getProperty("storeFile") != null) {
            create("release") {
                storeFile = file(signing.getProperty("storeFile"))
                storePassword = signing.getProperty("storePassword")
                keyAlias = signing.getProperty("keyAlias")
                keyPassword = signing.getProperty("keyPassword")
            }
        }
    }

    buildTypes {
        debug {
            // Allow plain http to a dev server on the LAN / emulator host
            manifestPlaceholders["cleartext"] = "true"
        }
        release {
            signingConfig = signingConfigs.findByName("release")
            manifestPlaceholders["cleartext"] = "false"
            isMinifyEnabled = true
            isShrinkResources = true
            proguardFiles(getDefaultProguardFile("proguard-android-optimize.txt"), "proguard-rules.pro")
        }
    }

    buildFeatures {
        compose = true
        buildConfig = true
    }

    compileOptions {
        sourceCompatibility = JavaVersion.VERSION_17
        targetCompatibility = JavaVersion.VERSION_17
    }
}

// Release builds turn cleartext traffic off, so an http:// server (e.g. the 10.0.2.2 emulator
// default) would fail on every request. Stop the release build with a clear message instead of
// shipping that APK. Debug builds are unaffected.
tasks.configureEach {
    if (name == "preReleaseBuild") {
        val url = baseUrl
        val kari = kariUrl
        doFirst {
            if (!url.startsWith("https://", ignoreCase = true)) {
                throw GradleException(
                    "cinebase.baseUrl must be an https:// URL for release builds (cleartext is disabled), " +
                        "but it is \"$url\". Set it in gradle.properties or pass -Pcinebase.baseUrl=https://your-site.example"
                )
            }
            if (kari.isNotEmpty() && !kari.startsWith("https://", ignoreCase = true)) {
                throw GradleException(
                    "cinebase.kariUrl must be an https:// URL for release builds (cleartext is disabled), " +
                        "but it is \"$kari\". Leave it empty to let the CineBase server say where Kari is."
                )
            }
        }
    }
}

kotlin {
    jvmToolchain(17)
    compilerOptions {
        freeCompilerArgs.addAll(
            "-opt-in=androidx.tv.material3.ExperimentalTvMaterial3Api",
            "-opt-in=androidx.compose.ui.ExperimentalComposeUiApi",
        )
    }
}

dependencies {
    testImplementation(libs.junit)
    implementation(project(":core:data"))
    implementation(project(":core:ui"))
    implementation(project(":core:presentation"))
    implementation(project(":feature:auth"))
    implementation(project(":feature:home"))
    implementation(project(":feature:search"))
    implementation(project(":feature:detail"))
    implementation(project(":feature:settings"))
    implementation(project(":feature:player"))
    implementation(project(":feature:person"))

    implementation(libs.androidx.core.ktx)
    implementation(libs.androidx.activity.compose)
    implementation(libs.androidx.navigation.compose)
    implementation(libs.androidx.lifecycle.viewmodel.compose)
    implementation(libs.androidx.lifecycle.runtime.compose)
    implementation(libs.coil.compose)
    implementation(libs.coil.svg)
    implementation(libs.androidx.tvprovider)
}
