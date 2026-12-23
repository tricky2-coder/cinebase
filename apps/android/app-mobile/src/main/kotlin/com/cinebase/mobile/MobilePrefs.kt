package com.cinebase.mobile

import android.content.Context
import androidx.core.content.edit
import com.cinebase.mobile.ui.CineTheme
import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.flow.StateFlow
import kotlinx.coroutines.flow.asStateFlow

/** Settings only the phone has. (Auto-next lives in the shared AppPreferences.) */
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
