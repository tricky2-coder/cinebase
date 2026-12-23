package com.cinebase.core.data

import android.content.Context
import androidx.core.content.edit
import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.flow.StateFlow
import kotlinx.coroutines.flow.asStateFlow

/** Playback server the player tries first (Phase 3 uses this). Matches the web's priority order. */
enum class PreferredServer(val label: String) {
    VIDY("Vidy"), SERVER_1("Server 1"), DIRECT("Direct (Auto)")
}

/** Non-secret app settings. */
class AppPreferences(context: Context) {
    private val prefs = context.applicationContext.getSharedPreferences("cinebase_prefs", Context.MODE_PRIVATE)

    private val _preferredServer = MutableStateFlow(
        runCatching { PreferredServer.valueOf(prefs.getString(KEY_SERVER, null) ?: "") }.getOrDefault(PreferredServer.VIDY)
    )
    val preferredServer: StateFlow<PreferredServer> = _preferredServer.asStateFlow()

    private val _autoNext = MutableStateFlow(prefs.getBoolean(KEY_AUTO_NEXT, true))
    val autoNext: StateFlow<Boolean> = _autoNext.asStateFlow()

    fun setPreferredServer(server: PreferredServer) {
        prefs.edit { putString(KEY_SERVER, server.name) }
        _preferredServer.value = server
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
        const val KEY_AUTO_NEXT = "auto_next"
    }
}
