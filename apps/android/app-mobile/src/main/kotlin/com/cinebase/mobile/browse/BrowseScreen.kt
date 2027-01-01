package com.cinebase.mobile.browse

import androidx.compose.foundation.background
import androidx.compose.foundation.clickable
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.PaddingValues
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.heightIn
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.lazy.LazyRow
import androidx.compose.foundation.lazy.grid.GridCells
import androidx.compose.foundation.lazy.grid.LazyVerticalGrid
import androidx.compose.foundation.lazy.grid.rememberLazyGridState
import androidx.compose.foundation.lazy.items
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.rounded.Casino
import androidx.compose.material.icons.rounded.Close
import androidx.compose.material.icons.rounded.CloudOff
import androidx.compose.material.icons.rounded.KeyboardArrowDown
import androidx.compose.material.icons.rounded.MovieFilter
import androidx.compose.material.icons.rounded.Refresh
import androidx.compose.material.icons.rounded.Tune
import androidx.compose.material3.Icon
import androidx.compose.material3.ripple
import androidx.compose.runtime.Composable
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.rememberCoroutineScope
import androidx.compose.runtime.saveable.rememberSaveable
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.layout.layout
import androidx.compose.ui.semantics.Role
import androidx.compose.ui.unit.Dp
import androidx.compose.ui.unit.dp
import androidx.lifecycle.SavedStateHandle
import androidx.lifecycle.ViewModel
import androidx.lifecycle.compose.LifecycleResumeEffect
import androidx.lifecycle.compose.collectAsStateWithLifecycle
import androidx.lifecycle.createSavedStateHandle
import androidx.lifecycle.viewModelScope
import androidx.lifecycle.viewmodel.compose.viewModel
import com.cinebase.core.network.CineApi
import com.cinebase.mobile.Catalogue
import com.cinebase.mobile.LocalApp
import com.cinebase.mobile.ScrollToTop
import com.cinebase.mobile.home.TabTopBar
import com.cinebase.mobile.ui.Ghost
import com.cinebase.mobile.ui.LocalBottomBar
import com.cinebase.mobile.ui.LocalSizes
import com.cinebase.mobile.ui.Message
import com.cinebase.mobile.ui.PageBar
import com.cinebase.mobile.ui.Pick
import com.cinebase.mobile.ui.Tones
import com.cinebase.mobile.ui.friendly
import com.cinebase.mobile.ui.press
import com.cinebase.mobile.ui.rememberTouch
import kotlinx.coroutines.CancellationException
import kotlinx.coroutines.Job
import kotlinx.coroutines.flow.StateFlow
import kotlinx.coroutines.launch

class BrowseModel(api: CineApi, kind: Catalogue, first: Map<String, String>, private val saved: SavedStateHandle) : ViewModel() {
    val query: StateFlow<HashMap<String, String>> = saved.getStateFlow(QUERY, HashMap(first))
    val grid = Grid(viewModelScope) { q, page -> api.itemsPage(kind.path, q, page) }
    val filters = Loader(viewModelScope) { api.filters(kind) }

    init { grid.start(query.value) }

    fun choose(next: Map<String, String>) {
        if (next == query.value) return
        saved[QUERY] = HashMap(next)
        grid.start(next, hold = !grid.state.value.isEmpty)
    }

    /** What stopped the cards stopped the filters too. */
    fun retry() { grid.retry(); filters.freshen(60) }

    private companion object { const val QUERY = "query" }
}

/** Movies, Shows or the anime catalogue: a wall of posters with the website’s filters. */
@Composable
fun BrowseScreen(kind: Catalogue, query: Map<String, String>, title: String?, isTab: Boolean) {
    val app = LocalApp.current
    val sizes = LocalSizes.current
    val model = viewModel { BrowseModel(app.container.api, kind, query, createSavedStateHandle()) }
    val now by model.query.collectAsStateWithLifecycle()
    val s by model.grid.state.collectAsStateWithLifecycle()
    val filters by model.filters.state.collectAsStateWithLifecycle()
    LifecycleResumeEffect(model) { model.filters.freshen(60); onPauseOrDispose { } }

    val at = rememberLazyGridState()
    LoadMore(at, model.grid)
    if (isTab) ScrollToTop { at.animateScrollToItem(0) }
    TopOnNew(at, s.answer)

    /** The filter whose choices are open, or [ALL]. */
    var open by rememberSaveable { mutableStateOf<String?>(null) }
    val set = filters.data
    val groups = remember(kind, set) { set?.let { Filters.groups(kind, it) }.orEmpty() }
    val line: @Composable (Dp) -> Unit = { edge ->
        FilterLine(groups, now, failed = filters.isEmptyAndFailed, kind = kind, edge = edge, onRetry = { model.filters.load() }, onOpen = { open = it },
            onClear = if (now != query) ({ model.choose(query) }) else null)
    }
    // On its side a phone has no room for a line that stays
    val stays = sizes.height >= 480.dp

    Column(Modifier.fillMaxSize()) {
        if (isTab) TabTopBar(kind.noun, scrolled = false)
        else PageBar((if (now == query) title else null) ?: s.title ?: title ?: kind.noun)
        if (stays) line(sizes.margin)
        Refreshable(s.refreshing, { model.filters.freshen(60); model.grid.start(now) { app.say(it.friendly()) } }) {
            val bottom = LocalBottomBar.current + 16.dp
            LazyVerticalGrid(
                GridCells.Fixed(sizes.columns), Modifier.fillMaxSize().waiting(s.stale), at,
                contentPadding = PaddingValues(start = sizes.margin, end = sizes.margin, bottom = bottom),
                horizontalArrangement = Arrangement.spacedBy(sizes.gap), verticalArrangement = Arrangement.spacedBy(sizes.gap),
            ) {
                // Always there, or turning the phone at the top of the list would leave the filters just out of view
                item(key = "filters", span = wholeLine, contentType = "filters") { if (!stays) Bleed(sizes.margin) { line(sizes.margin) } }
                val problem = s.error
                when {
                    s.items.isNotEmpty() -> { posters(s.items); ending(s, model.grid::retry) }
                    problem != null -> item(key = "problem", span = wholeLine) {
                        Message("${kind.noun} didn’t load", problem.friendly(), Modifier.padding(top = 48.dp), Icons.Rounded.CloudOff, "Try again") { model.retry() }
                    }
                    s.page > 0 -> item(key = "none", span = wholeLine) {
                        val filtered = Filters.count(now) > 0
                        Message(
                            if (filtered) "Nothing matches all of that" else "Nothing here yet", if (filtered) "Take one of the filters away and look again." else null,
                            Modifier.padding(top = 48.dp), Icons.Rounded.MovieFilter, if (filtered) "Clear filters" else null,
                        ) { model.choose(Filters.cleared(now)) }
                    }
                    else -> ghosts(sizes.columns * 6)
                }
            }
        }
    }

    if (set != null) when (val key = open) {
        null -> Unit
        ALL -> AllFiltersSheet(set, groups, now, onDone = model::choose, onClose = { open = null })
        else -> groups.firstOrNull { it.key == key }?.let { g ->
            ChoiceSheet(g, now[g.key], onChoose = { model.choose(Filters.with(now, g, it)) }, onClose = { open = null })
        }
    }
}

internal const val ALL = "*"

/** From edge to edge inside a grid that has margins. */
@Composable
internal fun Bleed(margin: Dp, modifier: Modifier = Modifier, content: @Composable () -> Unit) = Column(
    modifier.layout { m, c ->
        val extra = margin.roundToPx() * 2
        val p = m.measure(c.copy(minWidth = c.maxWidth + extra, maxWidth = c.maxWidth + extra))
        layout(c.maxWidth, p.height) { p.place(-extra / 2, 0) }
    },
) { content() }

/** Everything you can choose, in one line: a tap opens the choices. */
@Composable
private fun FilterLine(groups: List<FilterGroup>, query: Map<String, String>, failed: Boolean, kind: Catalogue, edge: Dp, onRetry: () -> Unit, onOpen: (String) -> Unit, onClear: (() -> Unit)?) {
    val surprise = rememberSurprise()
    val count = Filters.count(query)
    // Grey pills with keys of their own until the filters are here: the line would stay with a real one and hide those that come before it
    LazyRow(Modifier.heightIn(min = 48.dp), contentPadding = PaddingValues(horizontal = edge), horizontalArrangement = Arrangement.spacedBy(8.dp)) {
        if (groups.isNotEmpty()) item(key = ALL) { Pick(if (count > 0) "Filters · $count" else "Filters", count > 0, { onOpen(ALL) }, trailing = Icons.Rounded.Tune) }
        else if (!failed) items(GHOST_PILLS, key = { "ghost$it" }) { w -> Box(Modifier.height(48.dp), contentAlignment = Alignment.Center) { Ghost(Modifier.size(w.dp, 36.dp), CircleShape) } }
        // After the first pill: in front of it, it would come in out of view
        if (groups.isNotEmpty() && onClear != null) item(key = "clear") { ClearPick(onClear, Modifier.animateItem()) }
        if (failed) item(key = "failed") { Pick("Filters didn’t load. Try again", false, onRetry, trailing = Icons.Rounded.Refresh) }
        items(Filters.inLine(groups, query), key = { it.key }) { g ->
            val value = Filters.chosen(g, query)
            Pick(value ?: g.label, value != null, { onOpen(g.key) }, Modifier.animateItem(), trailing = Icons.Rounded.KeyboardArrowDown)
        }
        if (groups.isNotEmpty() || failed) item(key = "surprise") { Pick("Surprise me", false, { surprise(kind.id) }, trailing = Icons.Rounded.Casino) }
    }
}

private val GHOST_PILLS = listOf(96, 82, 91, 100, 80)

/** As high as a [Pick], and round. */
@Composable
private fun ClearPick(onClick: () -> Unit, modifier: Modifier) {
    val touch = rememberTouch()
    Box(modifier.press(touch).size(width = 40.dp, height = 48.dp).clip(CircleShape).clickable(touch, ripple(), role = Role.Button, onClick = onClick), contentAlignment = Alignment.Center) {
        Box(Modifier.size(36.dp).clip(CircleShape).background(Tones.Fill), contentAlignment = Alignment.Center) { Icon(Icons.Rounded.Close, "Clear filters", tint = Color.White, modifier = Modifier.size(18.dp)) }
    }
}

/** Opens something at random. One at a time, and not any more once the page is gone. */
@Composable
internal fun rememberSurprise(): (String?) -> Unit {
    val app = LocalApp.current
    val scope = rememberCoroutineScope()
    return remember(app, scope) {
        var job: Job? = null
        { type: String? ->
            if (job?.isActive != true) job = scope.launch {
                try {
                    app.nav.title(app.container.api.surprise(type))
                } catch (e: CancellationException) {
                    throw e
                } catch (e: Exception) {
                    app.say(e.friendly())
                }
            }
        }
    }
}
