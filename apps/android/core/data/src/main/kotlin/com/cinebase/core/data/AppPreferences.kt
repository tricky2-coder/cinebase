package com.cinebase.core.data

import android.content.Context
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
        fun fromStored(raw: String?): PreferredServer? {
            val s = raw?.trim().orEmpty()
            if (s.isEmpty()) return null
            val lower = s.lowercase()
            return entries.firstOrNull { it.name.equals(s, ignoreCase = true) || it.key == lower }
                ?: if (lower == "vidy.st" || lower.endsWith(".vidy.st")) VIDY else null
        }

        fun keyFromStored(raw: String?, default: PreferredServer = VIDY): String {
            val s = raw?.trim().orEmpty()
            if (s.isEmpty()) return default.key
            return fromStored(s)?.key ?: s
        }
    }
}

/** Non-secret app settings. */
class AppPreferences(context: Context, private val defaultServer: PreferredServer = PreferredServer.VIDY) {
    private val prefs = context.applicationContext.getSharedPreferences("cinebase_prefs", Context.MODE_PRIVATE)

    private fun readPreferredServerKey(): String {
        prefs.getString(KEY_SERVER_KEY, null)?.takeIf { it.isNotBlank() }?.let {
            return PreferredServer.keyFromStored(it, defaultServer)
        }
        return PreferredServer.keyFromStored(prefs.getString(KEY_SERVER, null), defaultServer)
    }

    private val _preferredServerKey = MutableStateFlow(readPreferredServerKey())
    val preferredServerKey: StateFlow<String> = _preferredServerKey.asStateFlow()

    private val _preferredServer = MutableStateFlow(
        PreferredServer.fromStored(_preferredServerKey.value) ?: defaultServer
    )
    val preferredServer: StateFlow<PreferredServer> = _preferredServer.asStateFlow()

    private val _autoNext = MutableStateFlow(prefs.getBoolean(KEY_AUTO_NEXT, true))
    val autoNext: StateFlow<Boolean> = _autoNext.asStateFlow()

    fun setPreferredServer(server: PreferredServer) {
        setPreferredServerKey(server.key)
    }

    fun setPreferredServerKey(key: String) {
        val normalized = PreferredServer.keyFromStored(key, defaultServer)
        val enumValue = PreferredServer.fromStored(normalized)
        prefs.edit {
            putString(KEY_SERVER_KEY, normalized)
            if (enumValue != null) putString(KEY_SERVER, enumValue.name)
        }
        _preferredServerKey.value = normalized
        if (enumValue != null) _preferredServer.value = enumValue
    }

    fun setAutoNext(enabled: Boolean) {
        prefs.edit { putBoolean(KEY_AUTO_NEXT, enabled) }
        _autoNext.value = enabled
    }

    /** Stable per-install name shown on the /pair page and in the account's device list. */
    val deviceName: String
        get() = "${android.os.Build.MANUFACTURER.replaceFirstChar { it.uppercase() }} ${android.os.Build.MODEL}".trim()

    private companion object {
        const val KEY_SERVER = "preferred_server"
        const val KEY_SERVER_KEY = "preferred_server_key"
        const val KEY_AUTO_NEXT = "auto_next"
    }
}
