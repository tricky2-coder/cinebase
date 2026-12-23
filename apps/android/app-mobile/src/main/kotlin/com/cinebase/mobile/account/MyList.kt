package com.cinebase.mobile.account

import androidx.compose.animation.core.*
import androidx.compose.foundation.*
import androidx.compose.foundation.layout.*
import androidx.compose.foundation.lazy.*
import androidx.compose.foundation.lazy.grid.*
import androidx.compose.foundation.shape.*
import androidx.compose.foundation.text.*
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.automirrored.rounded.*
import androidx.compose.material.icons.rounded.*
import androidx.compose.material3.*
import androidx.compose.runtime.*
import androidx.compose.runtime.saveable.*
import androidx.compose.ui.*
import androidx.compose.ui.draw.*
import androidx.compose.ui.graphics.*
import androidx.compose.ui.graphics.vector.ImageVector
import androidx.compose.ui.layout.*
import androidx.compose.ui.platform.*
import androidx.compose.ui.semantics.*
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.input.*
import androidx.compose.ui.text.style.*
import androidx.compose.ui.unit.*
import androidx.lifecycle.ViewModel
import androidx.lifecycle.compose.collectAsStateWithLifecycle
import androidx.lifecycle.viewModelScope
import androidx.lifecycle.viewmodel.compose.viewModel
import com.cinebase.core.data.*
import com.cinebase.core.model.*
import com.cinebase.core.network.*
import com.cinebase.mobile.*
import com.cinebase.mobile.R
import com.cinebase.mobile.ui.*
import kotlinx.coroutines.*

@Composable
fun MyListScreen() {
    val app = LocalApp.current
    val loader = viewModel { Loader { app.container.library.watchlist() } }
    val saved by app.container.library.watchlistIds.collectAsStateWithLifecycle()
    var kind by rememberSaveable { mutableStateOf(Kind.ALL) }
    var sort by rememberSaveable { mutableStateOf(SavedSort.ADDED) }
    val grid = rememberLazyGridState()
    LoadedPage("My List", loader, "My List didn’t load", actions = { if ((loader.state.data?.size ?: 0) > 1) SortMenu(SavedSort.entries.map { it.name to it.label }, sort.name) { sort = SavedSort.valueOf(it) } }) { all ->
        val items = remember(all, saved, kind, sort) { arrange(all, saved, kind, sort) }
        val kinds = remember(all, saved) { val there = arrange(all, saved, Kind.ALL, SavedSort.ADDED).map { it.mediaType }.toSet(); Kind.entries.filter { it.type == null || it.type in there } }
        // The last anime was taken off: the choice "Anime" is gone too
        LaunchedEffect(kinds) { if (kind !in kinds) kind = Kind.ALL }
        if (kinds.size == 1) Message("My List is empty", "Tap the plus on anything you want to watch later.", Modifier.verticalScroll(rememberScrollState()), Icons.Rounded.Add, "Find something") { app.nav.tab(Routes.HOME) }
        else PosterGrid(items, grid) {
            if (kinds.size > 2) item(span = { GridItemSpan(maxLineSpan) }, contentType = "picks") {
                Row(Modifier.bleed(LocalSizes.current.margin).horizontalScroll(rememberScrollState()).padding(horizontal = LocalSizes.current.margin), Arrangement.spacedBy(8.dp)) { kinds.forEach { k -> Pick(k.label, k == kind, { kind = k }) } }
            }
        }
    }
}

/** Posters filling the page, as many columns as fit. */
@Composable
fun PosterGrid(items: List<CatalogItem>, state: LazyGridState, head: LazyGridScope.() -> Unit = {}) {
    val sizes = LocalSizes.current
    LazyVerticalGrid(GridCells.Fixed(sizes.columns), Modifier.fillMaxSize(), state, pagePadding(), verticalArrangement = Arrangement.spacedBy(sizes.gap + 4.dp), horizontalArrangement = Arrangement.spacedBy(sizes.gap)) {
        head()
        itemsIndexed(items, key = { i, it -> it.listEntryId ?: "${it.key}#${if (it.ref == null) i else 0}" }, contentType = { _, _ -> "poster" }) { _, item -> PosterCard(item, Modifier.animateItem().fillMaxWidth()) }
    }
}

/** An icon that opens a few choices. */
@Composable
fun SortMenu(choices: List<Pair<String, String>>, chosen: String, choose: (String) -> Unit) {
    var open by remember { mutableStateOf(false) }
    Box {
        IconButton(onClick = { open = true }) { Icon(Icons.AutoMirrored.Rounded.Sort, "Sort") }
        DropdownMenu(open, { open = false }) {
            choices.forEach { (id, name) ->
                DropdownMenuItem({ Text(name) }, onClick = { open = false; choose(id) }, trailingIcon = { if (id == chosen) Icon(Icons.Rounded.Check, "Chosen") })
            }
        }
    }
}

// ---------------------------------------------------------------- CONTINUE WATCHING

/** Wide pictures for the cards; the history itself only knows posters. */
class ArtStore(private val api: CineApi) : ViewModel() {
    val pictures = mutableStateMapOf<String, String>()
    private val asked = mutableSetOf<String>()
    fun want(ref: TitleRef) {
        if (!asked.add(ref.key)) return
        viewModelScope.launch { try { api.wideArt(ref)?.let { pictures[ref.key] = it } } catch (e: CancellationException) { throw e } catch (_: Exception) { asked.remove(ref.key) } }
    }
}

@Composable
fun HistoryScreen() {
    val app = LocalApp.current
    val container = app.container
    val loader = viewModel { Loader { container.api.history().items } }
    val art = viewModel { ArtStore(container.api) }
    val sizes = LocalSizes.current
    var clearing by rememberSaveable { mutableStateOf(false) }
    val grid = rememberLazyGridState()

    fun remove(item: CatalogItem?) {
        val before = loader.state.data ?: return
        loader.change { list -> if (item == null) emptyList() else list.filter { it.key != item.key } }
        // Not tied to this page: leaving it must not lose the change or the way back
        container.appScope.launch(Dispatchers.Main) {
            try {
                // `href` is what the server goes by; a card without one opens /t/<id>
                val removed = container.api.clearHistory(item?.let { it.href ?: it.ref?.href })
                container.session.refreshBootstrap()
                app.snackbar.currentSnackbarData?.dismiss()
                val undo = app.snackbar.showSnackbar(if (item == null) "Continue Watching is empty now" else "${item.name} removed", "Undo", duration = SnackbarDuration.Long)
                if (undo == SnackbarResult.ActionPerformed) { container.api.restoreHistory(removed); container.session.refreshBootstrap(); loader.load() }
            } catch (e: CancellationException) {
                throw e
            } catch (e: Exception) {
                loader.change { before }
                app.say(e.friendly())
            }
        }
    }

    LoadedPage("Continue Watching", loader, "This didn’t load", actions = { if (!loader.state.data.isNullOrEmpty()) TextButton(onClick = { clearing = true }) { Text("Clear all", color = Color.White) } }) { items ->
        if (items.isEmpty()) Message("Nothing here yet", "What you start watching waits here for you.", Modifier.verticalScroll(rememberScrollState()), Icons.Rounded.History, "Find something") { app.nav.tab(Routes.HOME) }
        else LazyVerticalGrid(
            GridCells.Adaptive(if (sizes.isWide) 240.dp else 150.dp), Modifier.fillMaxSize(), grid, pagePadding(),
            verticalArrangement = Arrangement.spacedBy(14.dp), horizontalArrangement = Arrangement.spacedBy(sizes.gap + 4.dp),
        ) {
            items(items, key = { it.key }, contentType = { "watching" }) { item ->
                val ref = item.ref
                LaunchedEffect(ref) { ref?.let(art::want) }
                var menu by remember { mutableStateOf(false) }
                Box(Modifier.animateItem()) {
                    val wide = ref?.let { art.pictures[it.key] }
                    WatchingCard(if (wide == null) item else item.copy(backdropUrl = wide), Modifier.fillMaxWidth(), onLongClick = { menu = true })
                    Box(Modifier.align(Alignment.TopEnd)) {
                        IconButton(onClick = { menu = true }) {
                            Icon(Icons.Rounded.MoreVert, "More for ${item.name}", Modifier.clip(CircleShape).background(Color.Black.copy(alpha = .5f)).padding(5.dp).size(20.dp), tint = Color.White)
                        }
                        DropdownMenu(menu, { menu = false }) {
                            DropdownMenuItem({ Text("Details") }, { menu = false; app.nav.title(item) }, leadingIcon = { Icon(Icons.Rounded.Info, null) })
                            DropdownMenuItem({ Text("Remove") }, { menu = false; remove(item) }, leadingIcon = { Icon(Icons.Rounded.Delete, null) })
                        }
                    }
                }
            }
        }
    }
    if (clearing) Ask("Clear all of Continue Watching?", "You will start these titles from the beginning.", "Clear all", { clearing = false }) { remove(null) }
}
