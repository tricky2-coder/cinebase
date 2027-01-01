package com.cinebase.core.data

import android.content.Context
import android.provider.Settings
import androidx.core.content.edit
import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.flow.StateFlow
import kotlinx.coroutines.flow.asStateFlow

/** Playback server the player tries first. Matches the web's priority order. */
enum class PreferredServer(val label: String, val key: String) {
    VIDY("Vidy", "www.vidy.st"),
    SERVER_1("Server 1", "embed.pstream.cfd"),
    DIRECT("Direct (Auto)", "direct");

    companion object {
        fun fromStored(value: String?): PreferredServer? {
            val key = value?.trim().orEmpty().lowercase()
            return when {
                key.isEmpty() -> null
                key == "vidy.st" || key.endsWith(".vidy.st") -> VIDY
                key == "pstream" -> SERVER_1
                else -> entries.firstOrNull { it.key == key || it.name.equals(key, ignoreCase = true) }
            }
        }

        fun normalizeKey(value: String?, default: PreferredServer = VIDY): String {
            val trimmed = value?.trim().orEmpty()
            if (trimmed.isEmpty()) return default.key
            return fromStored(trimmed)?.key ?: trimmed
        }

        fun labelForKey(key: String): String =
            fromStored(key)?.label ?: key.trim().removePrefix("www.")
    }
}

/** Non-secret app settings. */
/** [defaultServer] = tried first until the user picks another (the phone starts with Direct). */
class AppPreferences(context: Context, private val defaultServer: PreferredServer = PreferredServer.VIDY) {
    private val appContext = context.applicationContext
    private val prefs = appContext.getSharedPreferences("cinebase_prefs", Context.MODE_PRIVATE)

    private fun readPreferredServerKey(): String {
        // Older phone versions kept the exact server here
        val stored = prefs.getString(KEY_SERVER_KEY, null)?.takeIf { it.isNotBlank() } ?: prefs.getString(KEY_SERVER, null)
        return PreferredServer.normalizeKey(stored, defaultServer)
    }

    private val _preferredServerKey = MutableStateFlow(readPreferredServerKey())
    val preferredServerKey: StateFlow<String> = _preferredServerKey.asStateFlow()

    private val _preferredServer = MutableStateFlow(
        PreferredServer.fromStored(_preferredServerKey.value) ?: defaultServer
    )
    val preferredServer: StateFlow<PreferredServer> = _preferredServer.asStateFlow()

    private val _autoNext = MutableStateFlow(prefs.getBoolean(KEY_AUTO_NEXT, true))
    val autoNext: StateFlow<Boolean> = _autoNext.asStateFlow()

    fun setPreferredServerKey(key: String) {
        val normalized = PreferredServer.normalizeKey(key, defaultServer)
        prefs.edit { putString(KEY_SERVER, normalized); remove(KEY_SERVER_KEY) }
        _preferredServerKey.value = normalized
        _preferredServer.value = PreferredServer.fromStored(normalized) ?: defaultServer
    }

    fun setPreferredServer(server: PreferredServer) {
        setPreferredServerKey(server.key)
    }

    fun setAutoNext(enabled: Boolean) {
        prefs.edit { putBoolean(KEY_AUTO_NEXT, enabled) }
        _autoNext.value = enabled
    }

    private val _defaultQuality = MutableStateFlow(QualityTier.fromStored(prefs.getString(KEY_QUALITY, null)))

    /** Resolution every video starts at (the player's Quality menu changes it for that video only). */
    val defaultQuality: StateFlow<QualityTier> = _defaultQuality.asStateFlow()

    fun setDefaultQuality(tier: QualityTier) {
        prefs.edit { putString(KEY_QUALITY, tier.name) }
        _defaultQuality.value = tier
    }

    /**
     * Name shown on the /pair page and in the account's device list: the name the user gave the
     * device ("Living Room Fire TV"), else maker + model (on Fire TV that is a code like "Amazon AFTMM").
     */
    val deviceName: String
        get() {
            val userName = try {
                Settings.Global.getString(appContext.contentResolver, Settings.Global.DEVICE_NAME)
            } catch (e: Exception) {
                null
            }
            if (!userName.isNullOrBlank()) return userName.trim()
            return "${android.os.Build.MANUFACTURER.replaceFirstChar { it.uppercase() }} ${android.os.Build.MODEL}".trim()
        }

    private companion object {
        const val KEY_SERVER = "preferred_server"
        const val KEY_SERVER_KEY = "preferred_server_key"
        const val KEY_AUTO_NEXT = "auto_next"
        const val KEY_QUALITY = "default_quality"
    }
}
