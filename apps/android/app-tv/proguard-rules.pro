# kotlinx.serialization: keep generated serializers for the API models
-keepattributes *Annotation*, InnerClasses
-dontnote kotlinx.serialization.**
-keepclassmembers class com.cinebase.** {
    *** Companion;
}
-keepclasseswithmembers class com.cinebase.** {
    kotlinx.serialization.KSerializer serializer(...);
}
-keep,includedescriptorclasses class com.cinebase.**$$serializer { *; }

# OkHttp optional platform integrations
-dontwarn okhttp3.internal.platform.**
-dontwarn org.conscrypt.**
-dontwarn org.bouncycastle.**
-dontwarn org.openjsse.**

# WebView fallback player: the JavaScript bridge methods are called by name from page scripts
-keepclassmembers class com.cinebase.core.player.** {
    @android.webkit.JavascriptInterface <methods>;
}
