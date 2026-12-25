package com.cinebase.mobile

import android.content.Context
import androidx.core.content.edit
import com.cinebase.core.data.PreferredServer
import com.cinebase.core.player.PlaybackSources
import com.cinebase.mobile.ui.CineTheme
import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.flow.StateFlow
import kotlinx.coroutines.flow.asStateFlow

data class ServerChoice(val key: String, val label: String, val note: String? = null)

val DEFAULT_SERVER_CHOICES: List<ServerChoice> = listOf(
    ServerChoice(PreferredServer.DIRECT.key, "Direct (Auto)", "Native player, PiP, and watch parties"),
    ServerChoice(PlaybackSources.VIDY, "Vidy"),
    ServerChoice(PlaybackSources.SERVER_1, "Server 1 (P-Stream)"),
    ServerChoice("vidrock.net", "Server 2 (VidRock)"),
    ServerChoice("vidsrc.me", "Server 3 (VidSrc.me)"),
    ServerChoice("vidlink.pro", "Server 4 (VidLink)"),
    ServerChoice("vidfast.pro", "Server 5 (VidFast)"),
    ServerChoice("vidnest.fun", "Server 6 (VidNest)"),
    ServerChoice("vidsrc.pm", "Server 7 (VidSrc.pm)"),
    ServerChoice("vidsrc.cc", "Server 8 (VidSrc.cc)"),
    ServerChoice("www.2embed.cc", "Server 9 (2Embed)"),
)

fun serverMatches(storedKey: String, optionKey: String): Boolean {
    val a = (PreferredServer.fromStored(storedKey)?.key ?: storedKey).trim().lowercase()
    val b = (PreferredServer.fromStored(optionKey)?.key ?: optionKey).trim().lowercase()
    if (a == b) return true
    if (PlaybackSources.isVidyHost(a) && PlaybackSources.isVidyHost(b)) return true
    return a.removePrefix("www.") == b.removePrefix("www.")
}

fun serverChoiceLabel(key: String): String =
    DEFAULT_SERVER_CHOICES.firstOrNull { serverMatches(key, it.key) }?.label ?: key

/** Settings only the phone has. (Auto-next and default server live in the shared AppPreferences.) */
class MobilePrefs(context: Context) {
    private val prefs = context.applicationContext.getSharedPreferences("cinebase_mobile", Context.MODE_PRIVATE)

    private val _theme = MutableStateFlow(CineTheme.of(prefs.getString("theme", null)))
    val theme: StateFlow<CineTheme> = _theme.asStateFlow()
    fun setTheme(t: CineTheme) { prefs.edit { putString("theme", t.id) }; _theme.value = t }

    /** No slides that change by themselves and no snow. */
    private val _calm = MutableStateFlow(prefs.getBoolean("calm", false))
    val calm: StateFlow<Boolean> = _calm.asStateFlow()
    fun setCalm(on: Boolean) { prefs.edit { putBoolean("calm", on) }; _calm.value = on }

    /** Snow at Christmas (when the site's admin has switched the Christmas look on). */
    private val _snow = MutableStateFlow(prefs.getBoolean("snow", true))
    val snow: StateFlow<Boolean> = _snow.asStateFlow()
    fun setSnow(on: Boolean) { prefs.edit { putBoolean("snow", on) }; _snow.value = on }
}
