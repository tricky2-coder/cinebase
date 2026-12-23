package com.cinebase.mobile.home

import android.os.SystemClock
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableIntStateOf
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.setValue
import androidx.lifecycle.ViewModel
import androidx.lifecycle.viewModelScope
import com.cinebase.core.data.cache.Snapshot
import com.cinebase.core.model.CatalogItem
import com.cinebase.core.model.CineJson
import com.cinebase.core.model.Feed
import com.cinebase.core.model.FeedRow
import com.cinebase.core.model.RowOption
import com.cinebase.core.network.ApiException
import com.cinebase.mobile.MobileContainer
import com.cinebase.mobile.ui.friendly
import kotlinx.coroutines.CancellationException
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.Job
import kotlinx.coroutines.async
import kotlinx.coroutines.delay
import kotlinx.coroutines.launch
import kotlinx.coroutines.withContext
import kotlinx.serialization.json.JsonObject
import java.io.IOException

/** Home: opens with what it showed last time, then brings itself up to date. */
class HomeViewModel(private val container: MobileContainer, private val profileId: Int) : ViewModel() {
    var feed by mutableStateOf<Feed?>(null); private set
    var watching by mutableStateOf<List<CatalogItem>>(emptyList()); private set
    var myList by mutableStateOf<List<CatalogItem>>(emptyList()); private set
    var rows by mutableStateOf<List<FeedRow>>(emptyList()); private set
    /** What was picked in "Movies on [Netflix]": row key to option key. */
    var picked by mutableStateOf<Map<String, String>>(emptyMap()); private set
    /** The full-page problem: nothing to show at all. */
    var problem by mutableStateOf<String?>(null); private set
    /** One line above the rows: this is what was saved last time. */
    var hint by mutableStateOf<String?>(null); private set
    var pulling by mutableStateOf(false); private set
    /** Goes up with every feed, so that rows in view ask for their titles again if they still have none. */
    var round by mutableIntStateOf(0); private set

    private val asked = mutableSetOf<String>()
    private val failed = mutableSetOf<String>()
    private val waiting = ArrayDeque<String>()
    private var sending: Job? = null
    private var loading: Job? = null
    private var loadedAt = 0L
    private var personalAt = 0L
    private var personalJob: Job? = null
    private val cacheKey = "feed:$profileId"

    init {
        viewModelScope.launch {
            readSaved()?.let { if (feed == null) show(it) }
            load()
        }
        viewModelScope.launch { container.progress.saved.collect { if (it == profileId) refreshPersonal(300) } }
        viewModelScope.launch {
            var before = container.library.watchlistIds.value
            container.library.watchlistIds.collect { now ->
                if (now == before) return@collect
                myList = withoutRemoved(myList, before, now)
                // The server hears about it a moment later than this list does
                if (feed != null && myListIsOld(myList, before, now)) refreshPersonal(900)
                before = now
            }
        }
    }

    private suspend fun readSaved(): Feed? = withContext(Dispatchers.IO) {
        runCatching { container.cache.get(cacheKey)?.let { CineJson.decodeFromString(Feed.serializer(), it.json) } }.getOrNull()
    }

    private suspend fun fetch(): Feed {
        val (fresh, raw) = container.api.feed()
        runCatching { container.cache.put(Snapshot(cacheKey, raw, System.currentTimeMillis())) }
        return fresh
    }

    /** A refresh that fails leaves the page as it is, with a [hint] on it. */
    fun load(pull: Boolean = false) {
        if (loading?.isActive == true) return
        if (pull) pulling = true
        problem = null
        val began = SystemClock.elapsedRealtime()
        loading = viewModelScope.launch {
            try {
                show(fetch())
                loadedAt = SystemClock.elapsedRealtime()
                personalAt = loadedAt
                hint = null
            } catch (e: CancellationException) {
                throw e
            } catch (e: Exception) {
                if (feed == null) problem = e.friendly()
                else hint = if (e is IOException && e !is ApiException) "You’re offline. This is what was saved last time." else "Home couldn’t be updated."
            }
            // Material's spinner stays on the page for good when it is told to stop before it has started
            if (pull) delay(700 - (SystemClock.elapsedRealtime() - began))
            pulling = false
        }
    }

    private fun show(f: Feed) {
        rows = mergeRows(rows, f.rows, failed, picked)
        picked = picked.filter { (row, option) -> rows.any { r -> r.key == row && r.options.any { it?.key == option } } }
        watching = f.continueWatching
        myList = f.myList
        feed = f
        asked.clear()
        failed.clear()
        round++
    }

    /** Back on Home: something may have changed on the other pages. */
    fun onReturn() {
        if (feed == null) { if (problem != null) load(); return }
        val now = SystemClock.elapsedRealtime()
        if (hint != null || now - loadedAt > 10 * 60_000) load() else if (now - personalAt > 5_000) refreshPersonal(0)
    }

    /** Only Continue Watching and My List, after playing something or saving a title. */
    private fun refreshPersonal(wait: Long) {
        personalJob?.cancel()
        personalJob = viewModelScope.launch {
            delay(wait)
            try {
                val f = fetch()
                if (feed == null) return@launch
                watching = f.continueWatching
                myList = f.myList
                personalAt = SystemClock.elapsedRealtime()
            } catch (e: CancellationException) {
                throw e
            } catch (_: Exception) {
                // What is there stays; the next return to Home tries again
            }
        }
    }

    // ------------------------------------------------------------ rows that come later

    /** Row [key] is about to be seen. */
    fun near(key: String) {
        val new = nextKeys(rows, rows.indexOfFirst { it.key == key }, asked)
        if (new.isEmpty()) return
        asked += new
        waiting += new
        if (sending?.isActive == true) return
        sending = viewModelScope.launch {
            delay(40) // rows that come into view together share a request
            while (waiting.isNotEmpty()) fill(List(minOf(BATCH, waiting.size)) { waiting.removeFirst() })
        }
    }

    private suspend fun fill(keys: List<String>) {
        var left = keys
        repeat(2) { attempt ->
            try {
                val got = container.api.feedRows(left).rows
                rows = rows.map { r -> if (r.key in got && r.items == null) got[r.key] ?: r.copy(items = emptyList()) else r }
                left = left.filter { it !in got }
                if (left.isEmpty()) return
            } catch (e: CancellationException) {
                throw e
            } catch (_: Exception) {
                // Once more below
            }
            if (attempt == 0) delay(1_000)
        }
        // Gave up: a row without titles is not drawn, until the next refresh
        failed += left
        rows = rows.map { r -> if (r.key in left && r.items == null) r.copy(items = emptyList()) else r }
    }

    /** Another service, genre or title in the same row. */
    fun pick(row: FeedRow, option: RowOption, onFail: () -> Unit) {
        val before = row.chosen(picked)
        if (before?.key == option.key) return
        picked = picked + (row.key to option.key)
        viewModelScope.launch {
            val items = try {
                container.api.feedRows(listOf(option.key)).rows[option.key]?.items
            } catch (e: CancellationException) {
                throw e
            } catch (_: Exception) { null }
            if (picked[row.key] != option.key) return@launch // another one was picked meanwhile
            if (items.isNullOrEmpty()) {
                picked = if (before == null) picked - row.key else picked + (row.key to before.key)
                onFail()
            } else rows = rows.map { if (it.key == row.key) it.copy(items = items) else it }
        }
    }

    // ------------------------------------------------------------ Continue Watching

    /** Takes a title off the row at once. Returns what [restore] needs to undo it, or null if the server didn't do it. */
    suspend fun forget(item: CatalogItem): List<JsonObject>? {
        val href = item.ref?.href ?: return null
        val before = watching
        watching = watching.filterNot { it.key == item.key }
        // In this scope: leaving the page must not stop it halfway
        return viewModelScope.async {
            try {
                container.api.forgetHistory(href).removed
            } catch (e: CancellationException) {
                throw e
            } catch (_: Exception) {
                watching = before
                null
            }
        }.await()
    }

    suspend fun restore(items: List<JsonObject>): Boolean = viewModelScope.async {
        try {
            container.api.restoreHistory(items)
            refreshPersonal(0)
            true
        } catch (e: CancellationException) {
            throw e
        } catch (_: Exception) { false }
    }.await()
}
