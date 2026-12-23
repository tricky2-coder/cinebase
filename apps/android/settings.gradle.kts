pluginManagement {
    repositories {
        google()
        mavenCentral()
        gradlePluginPortal()
    }
}

plugins {
    id("org.gradle.toolchains.foojay-resolver-convention") version "1.0.0"
}

dependencyResolutionManagement {
    repositoriesMode.set(RepositoriesMode.FAIL_ON_PROJECT_REPOS)
    repositories {
        google()
        mavenCentral()
    }
}

rootProject.name = "CineBaseAndroid"

include(":app-tv")
include(":app-mobile")
include(":core:model")
include(":core:network")
include(":core:data")
include(":core:ui")
include(":core:player")
include(":core:presentation")
include(":feature:auth")
include(":feature:home")
include(":feature:search")
include(":feature:detail")
include(":feature:settings")
include(":feature:person")
include(":feature:player")
