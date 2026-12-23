package com.cinebase.mobile.home

import androidx.compose.foundation.clickable
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.PaddingValues
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.WindowInsets
import androidx.compose.foundation.layout.asPaddingValues
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.heightIn
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.layout.statusBars
import androidx.compose.foundation.layout.statusBarsPadding
import androidx.compose.foundation.lazy.LazyColumn
import androidx.compose.foundation.lazy.LazyItemScope
import androidx.compose.foundation.lazy.LazyListScope
import androidx.compose.foundation.lazy.LazyListState
import androidx.compose.foundation.lazy.LazyRow
import androidx.compose.foundation.lazy.items
import androidx.compose.foundation.lazy.rememberLazyListState
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.rounded.CloudOff
import androidx.compose.material3.Icon
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.SnackbarDuration
import androidx.compose.material3.SnackbarResult
import androidx.compose.material3.Text
import androidx.compose.material3.pulltorefresh.PullToRefreshBox
import androidx.compose.material3.pulltorefresh.PullToRefreshDefaults
import androidx.compose.material3.pulltorefresh.rememberPullToRefreshState
import androidx.compose.runtime.Composable
import androidx.compose.runtime.DisposableEffect
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.derivedStateOf
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.rememberCoroutineScope
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.platform.LocalDensity
import androidx.compose.ui.unit.dp
import androidx.lifecycle.Lifecycle
import androidx.lifecycle.compose.LifecycleResumeEffect
import androidx.lifecycle.compose.LocalLifecycleOwner
import androidx.lifecycle.compose.collectAsStateWithLifecycle
import androidx.lifecycle.compose.currentStateAsState
import androidx.lifecycle.viewmodel.compose.viewModel
import com.cinebase.core.model.CatalogItem
import com.cinebase.core.model.Feed
import com.cinebase.core.model.FeedRow
import com.cinebase.mobile.LocalApp
import com.cinebase.mobile.Routes
import com.cinebase.mobile.ScrollToTop
import com.cinebase.mobile.ui.GhostRow
import com.cinebase.mobile.ui.LocalBottomBar
import com.cinebase.mobile.ui.LocalSizes
import com.cinebase.mobile.ui.Message
import com.cinebase.mobile.ui.Motion
import com.cinebase.mobile.ui.PosterRow
import com.cinebase.mobile.ui.RowHeader
import com.cinebase.mobile.ui.Tones
import com.cinebase.mobile.ui.TopTenRow
import com.cinebase.mobile.ui.WatchingCard
import com.cinebase.mobile.ui.rowRest
import kotlinx.coroutines.launch

@Composable
fun HomeScreen() {
    val app = LocalApp.current
    val vm = viewModel(key = "home:${app.session.profile.id}") { HomeViewModel(app.container, app.session.profile.id) }
    val list = rememberLazyListState()
    val scope = rememberCoroutineScope()
    var watchingMenu by remember { mutableStateOf<CatalogItem?>(null) }
    var choosing by remember { mutableStateOf<FeedRow?>(null) }
    val feed = vm.feed

    LifecycleResumeEffect(vm) { vm.onReturn(); onPauseOrDispose { } }
    ScrollToTop { if (list.firstVisibleItemIndex > 4) list.scrollToItem(4); list.animateScrollToItem(0) }

    Box(Modifier.fillMaxSize()) {
        if (feed == null && vm.problem != null) Message("Home didn’t load", vm.problem, icon = Icons.Rounded.CloudOff, button = "Try again", onClick = { vm.load() })
        else {
            val pull = rememberPullToRefreshState()
            PullToRefreshBox(
                isRefreshing = vm.pulling, onRefresh = { vm.load(pull = true) }, state = pull,
                indicator = {
                    PullToRefreshDefaults.Indicator(pull, vm.pulling, Modifier.align(Alignment.TopCenter).statusBarsPadding().padding(top = 24.dp),
                        containerColor = Tones.Panel, color = Color.White)
                },
            ) {
                LazyColumn(state = list, modifier = Modifier.fillMaxSize(), contentPadding = PaddingValues(bottom = LocalBottomBar.current + 24.dp), userScrollEnabled = feed != null) {
                    if (feed == null) {
                        item("ghost hero") { GhostHero(comeAndGo(moves = false)) }
                        item("ghost watching") { Box(comeAndGo(moves = false).padding(top = GAP)) { GhostWatching() } }
                        item("ghost row") { Box(comeAndGo(moves = false).padding(top = GAP)) { GhostRow() } }
                    } else {
                        top(feed, vm, list)
                        section("watching", vm.watching.isNotEmpty()) { Watching(vm.watching) { watchingMenu = it } }
                        section("mylist", vm.myList.isNotEmpty()) { PosterRow("My List", vm.myList, onHeader = { app.nav.page(Routes.MY_LIST) }) }
                        section("top10", feed.top10.isNotEmpty()) { TopTenRow("Top 10 Today", feed.top10) }
                        section("services", feed.providers.isNotEmpty()) { Services(feed.providers) }
                        items(vm.rows.drawable(), key = { "row:${it.key}" }, contentType = { "row" }) { row ->
                            LaunchedEffect(row.key, vm.round) { vm.near(row.key) }
                            Box(comeAndGo().padding(top = GAP)) { HomeRow(row, row.chosen(vm.picked)) { choosing = row } }
                        }
                    }
                }
            }
        }
        Bar(list)
    }

    watchingMenu?.let { item ->
        WatchingSheet(item, onClose = { watchingMenu = null }) {
            scope.launch {
                val removed = vm.forget(item)
                if (removed == null) { app.say("Couldn’t remove it. Try again."); return@launch }
                if (app.snackbar.showSnackbar("Removed from Continue Watching", "Undo", duration = SnackbarDuration.Long) == SnackbarResult.ActionPerformed && !vm.restore(removed))
                    app.say("Couldn’t undo that. Try again.")
            }
        }
    }
    choosing?.let { row ->
        val now = row.chosen(vm.picked)
        if (now != null) OptionSheet(row, now, onClose = { choosing = null }) { vm.pick(row, it) { app.say("Couldn’t load ${it.label}. Try again.") } }
    }
}

/** Above a row's title. The title's own 48 dp to touch add the rest of the space you see. */
private val GAP = 14.dp

/** Reads the scrolling by itself, so that the page around it is not composed again when the bar turns solid. */
@Composable
private fun Bar(list: LazyListState) {
    val near = with(LocalDensity.current) { 96.dp.roundToPx() }
    val scrolled by remember(list, near) { derivedStateOf { list.firstVisibleItemIndex > 0 || list.firstVisibleItemScrollOffset > near } }
    TabTopBar(null, scrolled)
}

/** Parts of the page fade in and out, and the ones below slide to their new place. */
private fun LazyItemScope.comeAndGo(moves: Boolean = true) =
    Modifier.animateItem(Motion.normal(), if (moves) Motion.normal() else null, Motion.quick())

private fun LazyListScope.section(key: String, shown: Boolean, content: @Composable () -> Unit) {
    if (shown) item(key, contentType = key) { Box(comeAndGo().padding(top = GAP)) { content() } }
}

private fun LazyListScope.top(feed: Feed, vm: HomeViewModel, list: LazyListState) {
    item("hero", contentType = "hero") {
        if (feed.hero.isEmpty()) Spacer(Modifier.height(WindowInsets.statusBars.asPaddingValues().calculateTopPadding() + TOP_BAR))
        else {
            val app = LocalApp.current
            val context = LocalContext.current
            val calm by app.container.mobile.calm.collectAsStateWithLifecycle()
            val snow by app.container.mobile.snow.collectAsStateWithLifecycle()
            val life by LocalLifecycleOwner.current.lifecycle.currentStateAsState()
            val resumed = life == Lifecycle.State.RESUMED
            val moves = remember(resumed) { context.movesAllowed() }
            val seen by remember(list) { derivedStateOf { list.firstVisibleItemIndex == 0 } }
            val covered = app.profileSheet || app.menuFor != null || app.addToListFor != null
            val still = calm || !moves
            Hero(
                feed.hero, active = resumed && seen && !covered && !still, still = still, snow = feed.christmas && snow && !still,
                scrolled = { if (list.firstVisibleItemIndex == 0) list.firstVisibleItemScrollOffset else 0 }, modifier = comeAndGo(moves = false),
            )
        }
    }
    vm.hint?.let { text -> item("hint", contentType = "hint") { Hint(text, comeAndGo()) { vm.load() } } }
}

@Composable
private fun Hint(text: String, modifier: Modifier, onRetry: () -> Unit) {
    Row(
        modifier.fillMaxWidth().clickable(onClickLabel = "Try again", onClick = onRetry).heightIn(min = 48.dp).padding(horizontal = LocalSizes.current.margin, vertical = 8.dp),
        verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(10.dp),
    ) {
        Icon(Icons.Rounded.CloudOff, null, tint = Tones.Muted, modifier = Modifier.size(18.dp))
        Text(text, style = MaterialTheme.typography.bodySmall, color = Tones.Muted)
    }
}

@Composable
private fun Watching(items: List<CatalogItem>, onMenu: (CatalogItem) -> Unit) {
    val app = LocalApp.current
    val sizes = LocalSizes.current
    val state = rememberLazyListState()
    val first = items.firstOrNull()?.key
    // What was just played (or put back) comes first: a row at its start stays at its start instead of holding on to the old first card
    DisposableEffect(first) {
        if (state.firstVisibleItemIndex == 0) state.requestScrollToItem(0)
        onDispose { }
    }
    Column {
        RowHeader("Continue Watching", onClick = { app.nav.page(Routes.HISTORY) })
        LazyRow(state = state, flingBehavior = rowRest(state), contentPadding = PaddingValues(horizontal = sizes.margin), horizontalArrangement = Arrangement.spacedBy(sizes.gap)) {
            items(items.distinctBy { it.key }, key = { it.key }, contentType = { "watching" }) { item -> WatchingCard(item, Modifier.animateItem(), onLongClick = { onMenu(item) }) }
        }
    }
}
