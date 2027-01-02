package com.cinebase.core.data

import android.content.Context
import androidx.core.content.edit
import com.cinebase.core.model.CineJson
import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.flow.StateFlow
import kotlinx.coroutines.flow.asStateFlow
import kotlinx.serialization.builtins.ListSerializer
import kotlinx.serialization.builtins.serializer

/** Search starts at this many letters. */
const val MIN_LETTERS = 2

/** The newest first, each once. */
fun recentWith(list: List<String>, words: String, max: Int = 6): List<String> {
    val w = words.trim()
    if (w.length < MIN_LETTERS) return list
    return (listOf(w) + list.filterNot { it.equals(w, ignoreCase = true) }).take(max)
}

/** What this profile looked for on this device. */
class RecentSearches(context: Context, profileId: Int) {
    private val prefs = context.applicationContext.getSharedPreferences("cinebase_searches", Context.MODE_PRIVATE)
    private val key = "profile_$profileId"
    private val json = ListSerializer(String.serializer())
    private val _list = MutableStateFlow(prefs.getString(key, null)?.let { runCatching { CineJson.decodeFromString(json, it) }.getOrNull() }.orEmpty())
    val list: StateFlow<List<String>> = _list.asStateFlow()

    fun add(words: String) = save(recentWith(_list.value, words))
    fun remove(words: String) = save(_list.value - words)
    fun clear() = save(emptyList())
    private fun save(l: List<String>) {
        if (l == _list.value) return
        _list.value = l
        prefs.edit { putString(key, CineJson.encodeToString(json, l)) }
    }
}
