package com.cinebase.mobile.browse

import android.os.SystemClock
import androidx.compose.animation.core.animateFloatAsState
import androidx.compose.animation.core.tween
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.BoxScope
import androidx.compose.foundation.layout.aspectRatio
import androidx.compose.foundation.layout.defaultMinSize
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.lazy.grid.GridItemSpan
import androidx.compose.foundation.lazy.grid.LazyGridScope
import androidx.compose.foundation.lazy.grid.LazyGridState
import androidx.compose.foundation.lazy.grid.items
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.rounded.Refresh
import androidx.compose.material3.CircularProgressIndicator
import androidx.compose.material3.pulltorefresh.PullToRefreshBox
import androidx.compose.material3.pulltorefresh.PullToRefreshDefaults
import androidx.compose.material3.pulltorefresh.rememberPullToRefreshState
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.SideEffect
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.saveable.rememberSaveable
import androidx.compose.runtime.setValue
import androidx.compose.runtime.snapshotFlow
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.graphics.graphicsLayer
import androidx.compose.ui.unit.Dp
import androidx.compose.ui.unit.dp
import com.cinebase.core.data.Loadable
import com.cinebase.core.model.CatalogItem
import com.cinebase.core.model.ItemsPage
import com.cinebase.mobile.ui.Ghost
import com.cinebase.mobile.ui.LocalSizes
import com.cinebase.mobile.ui.Motion
import com.cinebase.mobile.ui.PosterCard
import com.cinebase.mobile.ui.SideButton
import com.cinebase.mobile.ui.Tones
import kotlinx.coroutines.CancellationException
import kotlinx.coroutines.CoroutineScope
import kotlinx.coroutines.Job
import kotlinx.coroutines.delay
import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.flow.StateFlow
import kotlinx.coroutines.flow.asStateFlow
import kotlinx.coroutines.flow.combine
import kotlinx.coroutines.flow.update
import kotlinx.coroutines.launch

/** A grid that grows page by page. [page] 0 = nothing has come yet. */
data class GridState(
    val query: Map<String, String> = emptyMap(),
    val title: String? = null,
    val items: List<CatalogItem> = emptyList(),
    val anime: List<CatalogItem> = emptyList(),
    val local: List<CatalogItem> = emptyList(),
    val page: Int = 0,
    val isDone: Boolean = false,
    val loading: Boolean = false,
    /** The same list is being read again. */
    val refreshing: Boolean = false,
    /** Still the answer to the question before this one. */
    val stale: Boolean = false,
    val error: Throwable? = null,
) {
    val isEmpty: Boolean get() = items.isEmpty() && anime.isEmpty() && local.isEmpty()
    val canMore: Boolean get() = page > 0 && !isDone && !loading && error == null
}

class Grid(private val scope: CoroutineScope, private val load: suspend (query: Map<String, String>, page: Int) -> ItemsPage) {
    private val _state = MutableStateFlow(GridState())
    val state: StateFlow<GridState> = _state.asStateFlow()
    private var job: Job? = null

    /**
     * Page one for [query]; a newer call replaces an older one. Asking for the same list again keeps what is there, also when
     * that fails ([onFail] can say so). [hold] keeps the old cards until the new ones are here.
     */
    fun start(query: Map<String, String>, hold: Boolean = false, wait: Long = 0, onFail: (Throwable) -> Unit = {}) {
        job?.cancel()
        val old = _state.value
        val same = old.page > 0 && old.query == query && !old.stale
        _state.value = if (same || (hold && old.page > 0)) old.copy(query = query, loading = true, refreshing = same, stale = !same, error = null)
            else GridState(query = query, loading = true)
        job = scope.launch {
            try {
                if (wait > 0) delay(wait)
                val p = load(query, 1)
                val items = emptyList<CatalogItem>().plusNew(p.items)
                _state.value = GridState(query, p.title, items, p.anime, p.local, page = 1, isDone = items.isEmpty() || 1 >= (p.pages ?: 1))
            } catch (e: CancellationException) {
                throw e
            } catch (e: Exception) {
                if (same) { _state.update { it.copy(loading = false, refreshing = false) }; onFail(e) } else _state.value = GridState(query = query, error = e)
            }
        }
    }

    /** The next page. After an error only [again] goes on. */
    fun more(again: Boolean = false) {
        val now = _state.value
        if (!now.canMore && !(again && now.error != null && now.page > 0)) return
        _state.value = now.copy(loading = true, error = null)
        job = scope.launch {
            var s = now
            try {
                // A page with nothing new in it would leave the grid as long as it was, and nothing would ask for the next
                for (attempt in 1..EMPTY_PAGES) {
                    val p = load(s.query, s.page + 1)
                    val items = s.items.plusNew(p.items)
                    val grew = items.size > s.items.size
                    s = s.copy(items = items, page = s.page + 1, isDone = p.items.isEmpty() || s.page + 1 >= (p.pages ?: 1) || (!grew && attempt == EMPTY_PAGES))
                    if (grew || s.isDone) break
                }
                _state.value = s.copy(loading = false, error = null)
            } catch (e: CancellationException) {
                throw e
            } catch (e: Exception) {
                _state.value = s.copy(loading = false, error = e)
            }
        }
    }

    fun retry() { val s = _state.value; if (s.page > 0) more(again = true) else start(s.query) }

    private companion object { const val EMPTY_PAGES = 4 }
}

/** A page that is read as a whole. A failed refresh keeps what was there. */
class Loader<T>(private val scope: CoroutineScope, private val fetch: suspend () -> T) {
    private val _state = MutableStateFlow(Loadable<T>())
    val state: StateFlow<Loadable<T>> = _state.asStateFlow()
    private var at = 0L

    fun load(onFail: (Throwable) -> Unit = {}) {
        if (_state.value.loading) return
        _state.update { it.copy(loading = true, error = null) }
        scope.launch {
            try {
                _state.value = Loadable(fetch())
                at = SystemClock.elapsedRealtime()
            } catch (e: CancellationException) {
                throw e
            } catch (e: Exception) {
                val had = _state.value.data
                _state.value = Loadable(had, error = e)
                if (had != null) onFail(e)
            }
        }
    }

    /** Called when the page comes back into view: reads again what is missing or old. */
    fun freshen(minutes: Int) {
        val s = _state.value
        if (s.data == null || SystemClock.elapsedRealtime() - at > minutes * 60_000L) load()
    }
}

// ---------------------------------------------------------------- WHAT THEY LOOK LIKE

internal val wholeLine: androidx.compose.foundation.lazy.grid.LazyGridItemSpanScope.() -> GridItemSpan = { GridItemSpan(maxLineSpan) }

internal fun LazyGridScope.posters(items: List<CatalogItem>) =
    items(items, key = { it.key }, contentType = { "poster" }) { PosterCard(it, Modifier.fillMaxWidth()) }

internal fun LazyGridScope.ghosts(count: Int) = items(count, contentType = { "ghost" }) {
    Ghost(Modifier.fillMaxWidth().aspectRatio(2f / 3f), RoundedCornerShape(LocalSizes.current.radius))
}

/** A new answer starts at the top, in the same frame as its first cards. [answer] null: it isn’t here yet. */
@Composable
internal fun TopOnNew(at: LazyGridState, answer: String?) {
    val shown = rememberSaveable { mutableStateOf(answer) }
    SideEffect { if (answer != null && answer != shown.value) { shown.value = answer; at.requestScrollToItem(0) } }
}

/** What is asked for, once its cards are the ones on the screen. */
internal val GridState.answer: String? get() = if (page > 0 && !stale) query.toString() else null

/** Old cards step back while the new ones are on their way, and the new ones come up from there. */
@Composable
internal fun Modifier.waiting(on: Boolean): Modifier {
    val alpha = animateFloatAsState(if (on) .4f else 1f, if (on) tween(Motion.NORMAL, delayMillis = 80, easing = Motion.Ease) else Motion.page(), label = "waiting")
    return graphicsLayer { this.alpha = alpha.value }
}

/** Under the last card: more is coming, or it didn’t. */
internal fun LazyGridScope.ending(s: GridState, onRetry: () -> Unit) {
    if (s.isDone || s.page == 0) return
    item(key = "end", span = wholeLine, contentType = "end") {
        Box(Modifier.fillMaxWidth().defaultMinSize(minHeight = 72.dp).padding(vertical = 12.dp), contentAlignment = Alignment.Center) {
            if (s.error != null) SideButton("Couldn’t load more. Try again", onRetry, icon = Icons.Rounded.Refresh)
            else CircularProgressIndicator(Modifier.size(28.dp), color = Tones.Main, strokeWidth = 3.dp)
        }
    }
}

/** Asks for the next page three lines before the end. */
@Composable
internal fun LoadMore(at: LazyGridState, grid: Grid) {
    val ahead = LocalSizes.current.columns * 3
    LaunchedEffect(at, grid, ahead) {
        snapshotFlow { at.layoutInfo.visibleItemsInfo.lastOrNull()?.index ?: -1 }
            .combine(grid.state) { last, s -> last >= 0 && s.canMore && last >= s.items.size - ahead }
            .collect { if (it) grid.more() }
    }
}

/** Pull down to read again. [top] is where the page's bar ends. */
@Composable
internal fun Refreshable(refreshing: Boolean, onRefresh: () -> Unit, modifier: Modifier = Modifier, top: Dp = 0.dp, content: @Composable BoxScope.() -> Unit) {
    val state = rememberPullToRefreshState()
    // Material's spinner stays for good when a refresh ends before it has started, as it does without a network
    var held by remember { mutableStateOf(false) }
    LaunchedEffect(held) { if (held) { delay(700); held = false } }
    val busy = refreshing || held
    PullToRefreshBox(
        busy, { held = true; onRefresh() }, modifier.fillMaxSize(), state,
        indicator = { PullToRefreshDefaults.Indicator(state, busy, Modifier.align(Alignment.TopCenter).padding(top = top), containerColor = Tones.Panel, color = Tones.Main) },
        content = content,
    )
}
