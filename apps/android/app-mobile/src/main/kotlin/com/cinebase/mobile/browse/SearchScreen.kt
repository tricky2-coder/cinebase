package com.cinebase.mobile.browse

import android.content.Context
import androidx.compose.animation.animateColorAsState
import androidx.compose.animation.fadeIn
import androidx.compose.animation.fadeOut
import androidx.compose.animation.scaleIn
import androidx.compose.foundation.BorderStroke
import androidx.compose.foundation.background
import androidx.compose.foundation.border
import androidx.compose.foundation.clickable
import androidx.compose.foundation.interaction.collectIsFocusedAsState
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.PaddingValues
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.defaultMinSize
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.layout.statusBarsPadding
import androidx.compose.foundation.lazy.grid.GridCells
import androidx.compose.foundation.lazy.grid.LazyGridScope
import androidx.compose.foundation.lazy.grid.LazyVerticalGrid
import androidx.compose.foundation.lazy.grid.items
import androidx.compose.foundation.lazy.grid.rememberLazyGridState
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.foundation.text.BasicTextField
import androidx.compose.foundation.text.KeyboardActions
import androidx.compose.foundation.text.KeyboardOptions
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.outlined.Animation
import androidx.compose.material.icons.outlined.Movie
import androidx.compose.material.icons.outlined.Tv
import androidx.compose.material.icons.rounded.Casino
import androidx.compose.material.icons.rounded.Close
import androidx.compose.material.icons.rounded.CloudOff
import androidx.compose.material.icons.rounded.History
import androidx.compose.material.icons.rounded.Search
import androidx.compose.material.icons.rounded.SearchOff
import androidx.compose.material3.DropdownMenu
import androidx.compose.material3.DropdownMenuItem
import androidx.compose.material3.Icon
import androidx.compose.material3.IconButton
import androidx.compose.material3.LinearProgressIndicator
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.Text
import androidx.compose.material3.TextButton
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.focus.FocusRequester
import androidx.compose.ui.focus.focusRequester
import androidx.compose.ui.geometry.Offset
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.graphics.SolidColor
import androidx.compose.ui.input.nestedscroll.NestedScrollConnection
import androidx.compose.ui.input.nestedscroll.NestedScrollSource
import androidx.compose.ui.input.nestedscroll.nestedScroll
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.platform.LocalFocusManager
import androidx.compose.ui.platform.LocalSoftwareKeyboardController
import androidx.compose.ui.semantics.contentDescription
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.text.input.ImeAction
import androidx.compose.ui.text.input.KeyboardCapitalization
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.dp
import androidx.core.content.edit
import androidx.lifecycle.SavedStateHandle
import androidx.lifecycle.ViewModel
import androidx.lifecycle.compose.collectAsStateWithLifecycle
import androidx.lifecycle.createSavedStateHandle
import androidx.lifecycle.viewModelScope
import androidx.lifecycle.viewmodel.compose.viewModel
import com.cinebase.core.model.CineJson
import com.cinebase.core.network.CineApi
import com.cinebase.mobile.Catalogue
import com.cinebase.mobile.LocalApp
import com.cinebase.mobile.Routes
import com.cinebase.mobile.ScrollToTop
import com.cinebase.mobile.home.TabTopBar
import com.cinebase.mobile.ui.Corners
import com.cinebase.mobile.ui.LocalBottomBar
import com.cinebase.mobile.ui.LocalCineTheme
import com.cinebase.mobile.ui.LocalSizes
import com.cinebase.mobile.ui.Message
import com.cinebase.mobile.ui.Motion
import com.cinebase.mobile.ui.PosterRow
import com.cinebase.mobile.ui.RowHeader
import com.cinebase.mobile.ui.SideButton
import com.cinebase.mobile.ui.Tones
import com.cinebase.mobile.ui.friendly
import com.cinebase.mobile.ui.rememberTouch
import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.flow.StateFlow
import kotlinx.coroutines.flow.asStateFlow
import kotlinx.serialization.builtins.ListSerializer
import kotlinx.serialization.builtins.serializer

/** What this profile looked for on this phone. */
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

class SearchModel(api: CineApi, val recent: RecentSearches, private val saved: SavedStateHandle) : ViewModel() {
    var text by mutableStateOf(saved.get<String>(TEXT).orEmpty())
        private set
    val grid = Grid(viewModelScope) { q, page -> api.itemsPage("find", q, page) }
    /** What is really asked for: nothing until there are two letters. */
    private val words get() = text.trim().takeIf { it.length >= MIN_LETTERS }

    init { run(0) }

    fun type(new: String) {
        text = new.replace('\n', ' ').take(100)
        saved[TEXT] = text
        run(PAUSE)
    }

    /** The keyboard's search key, or a recent search: no waiting. */
    fun submit(new: String = text) {
        if (new != text) { text = new; saved[TEXT] = new }
        keep()
        run(0)
    }

    fun keep() { words?.let(recent::add) }

    private fun run(wait: Long) {
        val q = words?.let { mapOf("q" to it) }.orEmpty()
        val s = grid.state.value
        if (q == s.query && (s.page > 0 && !s.stale || s.loading && wait > 0)) return
        // Old results stay while new ones come, but what is trending is not an answer
        grid.start(q, hold = q.isNotEmpty() && s.query.isNotEmpty(), wait = if (q.isEmpty()) 0 else wait)
    }

    private companion object { const val TEXT = "text"; const val PAUSE = 350L }
}

@Composable
fun SearchScreen() {
    val app = LocalApp.current
    val sizes = LocalSizes.current
    val context = LocalContext.current
    val model = viewModel { SearchModel(app.container.api, RecentSearches(context, app.session.profile.id), createSavedStateHandle()) }
    val s by model.grid.state.collectAsStateWithLifecycle()
    val recent by model.recent.list.collectAsStateWithLifecycle()
    val words = s.query["q"]
    val focus = LocalFocusManager.current
    val keyboard = LocalSoftwareKeyboardController.current
    val field = remember { FocusRequester() }
    val at = rememberLazyGridState()
    LoadMore(at, model.grid)
    // Like other Android apps: the second tap on Search goes to the top, and there it opens the keyboard
    ScrollToTop { if (at.canScrollBackward) at.animateScrollToItem(0) else field.requestFocus() }
    TopOnNew(at, s.answer)
    // A search that led to a title was a good one
    LaunchedEffect(model) { app.nav.controller.currentBackStackEntryFlow.collect { if (it.destination.route == Routes.TITLE) model.keep() } }
    val hideKeyboard = remember(focus) {
        object : NestedScrollConnection {
            override fun onPreScroll(available: Offset, source: NestedScrollSource): Offset {
                if (source == NestedScrollSource.UserInput && available.y != 0f) focus.clearFocus()
                return Offset.Zero
            }
        }
    }

    Column(Modifier.fillMaxSize()) {
        // On its side a phone has only room for the field
        if (sizes.height >= 480.dp) TabTopBar("Search", scrolled = false) else Box(Modifier.statusBarsPadding().height(8.dp))
        Field(
            model, Modifier.padding(horizontal = sizes.margin).focusRequester(field),
            onClear = { model.type(""); field.requestFocus(); keyboard?.show() }, onSearch = { focus.clearFocus(); keyboard?.hide(); model.submit() },
        )
        Box(Modifier.fillMaxWidth().height(12.dp), contentAlignment = Alignment.Center) {
            androidx.compose.animation.AnimatedVisibility(s.loading && s.stale, enter = fadeIn(Motion.normal()), exit = fadeOut(Motion.quick())) {
                LinearProgressIndicator(Modifier.fillMaxWidth().padding(horizontal = sizes.margin + 24.dp).height(2.dp), color = Tones.Main, trackColor = Color.Transparent)
            }
        }
        LazyVerticalGrid(
            GridCells.Fixed(sizes.columns), Modifier.fillMaxSize().nestedScroll(hideKeyboard).waiting(s.stale), at,
            contentPadding = PaddingValues(start = sizes.margin, end = sizes.margin, bottom = LocalBottomBar.current + 16.dp),
            horizontalArrangement = Arrangement.spacedBy(sizes.gap), verticalArrangement = Arrangement.spacedBy(sizes.gap),
        ) {
            if (words == null) {
                recents(recent, model) { focus.clearFocus(); model.submit(it) }
                item(key = "surprise", span = wholeLine) { SurpriseButton() }
            }
            val problem = s.error
            when {
                problem != null && s.isEmpty -> item(key = "problem", span = wholeLine) {
                    Message("Search isn’t working right now", problem.friendly(), Modifier.padding(top = 32.dp), Icons.Rounded.CloudOff, "Try again", model.grid::retry)
                }
                s.page > 0 && s.isEmpty -> item(key = "none", span = wholeLine) {
                    Message(if (words == null) "Nothing is trending" else "Nothing found for “$words”", if (words == null) null else "Check the spelling, or try fewer words.", Modifier.padding(top = 32.dp), Icons.Rounded.SearchOff)
                }
                s.page == 0 -> { titles(words == null, sizes.margin); ghosts(sizes.columns * 5) }
                else -> results(s, isTrending = words == null, lead = sizes.columns * 2, margin = sizes.margin,
                    onAnime = { words?.let { app.nav.browse(Catalogue.ANIME, mapOf("q" to it), "“$it”") } }, onRetry = model.grid::retry)
            }
        }
    }
}

/** There before its cards are, so that they don’t move down when they come. */
private fun LazyGridScope.titles(isTrending: Boolean, margin: androidx.compose.ui.unit.Dp) =
    item(key = "titles", span = wholeLine) { Bleed(margin) { RowHeader(if (isTrending) "Trending today" else "Movies & shows") } }

/** Your own titles, films and shows, anime. The endless part is last, or nobody would ever get to the anime. */
private fun LazyGridScope.results(s: GridState, isTrending: Boolean, lead: Int, margin: androidx.compose.ui.unit.Dp, onAnime: () -> Unit, onRetry: () -> Unit) {
    if (s.local.isNotEmpty()) item(key = "local", span = wholeLine) { Bleed(margin) { PosterRow("In your library", s.local) } }
    val first = if (s.anime.isEmpty()) s.items else s.items.take(lead)
    val rest = s.items.drop(first.size)
    if (first.isNotEmpty()) titles(isTrending, margin)
    posters(first)
    if (s.anime.isNotEmpty()) item(key = "anime", span = wholeLine) { Bleed(margin) { PosterRow("Anime", s.anime, Modifier.padding(vertical = 6.dp), onHeader = onAnime) } }
    if (rest.isNotEmpty()) item(key = "rest", span = wholeLine) { Bleed(margin) { RowHeader("More movies & shows") } }
    posters(rest)
    ending(s, onRetry)
}

private fun LazyGridScope.recents(list: List<String>, model: SearchModel, onPick: (String) -> Unit) {
    if (list.isEmpty()) return
    item(key = "recent", span = wholeLine) {
        val margin = LocalSizes.current.margin
        Bleed(margin) {
            Box(contentAlignment = Alignment.CenterEnd) {
                RowHeader("Recent searches")
                TextButton(model.recent::clear, Modifier.padding(end = margin - 12.dp)) { Text("Clear", color = Tones.Muted) }
            }
        }
    }
    items(list, key = { "recent:$it" }, span = { wholeLine() }, contentType = { "recent" }) { w ->
        val margin = LocalSizes.current.margin
        // The whole line answers to the finger, edge to edge
        Bleed(margin, Modifier.animateItem()) { Row(Modifier.fillMaxWidth().clickable(onClickLabel = "Search") { onPick(w) }.padding(start = margin, end = margin - 14.dp), verticalAlignment = Alignment.CenterVertically) {
            Row(
                Modifier.weight(1f).defaultMinSize(minHeight = 48.dp),
                horizontalArrangement = Arrangement.spacedBy(14.dp), verticalAlignment = Alignment.CenterVertically,
            ) {
                Icon(Icons.Rounded.History, null, tint = Tones.Dim, modifier = Modifier.size(22.dp))
                Text(w, Modifier.weight(1f), style = MaterialTheme.typography.bodyLarge, color = Color.White, maxLines = 1, overflow = TextOverflow.Ellipsis)
            }
            IconButton({ model.recent.remove(w) }) { Icon(Icons.Rounded.Close, "Remove $w", tint = Tones.Dim, modifier = Modifier.size(20.dp)) }
        } }
    }
}

@Composable
private fun Field(model: SearchModel, modifier: Modifier, onClear: () -> Unit, onSearch: () -> Unit) {
    val touch = rememberTouch()
    val typing by touch.collectIsFocusedAsState()
    val edge by animateColorAsState(if (typing) LocalCineTheme.current.accent else Tones.Line, Motion.quick(), label = "field")
    BasicTextField(
        model.text, model::type, modifier.fillMaxWidth().semantics { contentDescription = "Movies, shows, anime" },
        textStyle = MaterialTheme.typography.titleMedium.copy(color = Color.White), singleLine = true, cursorBrush = SolidColor(MaterialTheme.colorScheme.primary),
        keyboardOptions = KeyboardOptions(KeyboardCapitalization.None, autoCorrectEnabled = false, imeAction = ImeAction.Search),
        keyboardActions = KeyboardActions(onSearch = { onSearch() }), interactionSource = touch,
    ) { inner ->
        Row(
            Modifier.clip(CircleShape).background(Tones.Fill).border(if (typing) 1.5.dp else 1.dp, edge, CircleShape).defaultMinSize(minHeight = 56.dp).padding(start = 18.dp, end = 4.dp),
            horizontalArrangement = Arrangement.spacedBy(12.dp), verticalAlignment = Alignment.CenterVertically,
        ) {
            Icon(Icons.Rounded.Search, null, tint = Tones.Muted)
            Box(Modifier.weight(1f)) {
                if (model.text.isEmpty()) Text("Movies, shows, anime", style = MaterialTheme.typography.titleMedium, color = Tones.Dim, maxLines = 1, overflow = TextOverflow.Ellipsis)
                inner()
            }
            Box(Modifier.size(48.dp)) {
                androidx.compose.animation.AnimatedVisibility(model.text.isNotEmpty(), enter = fadeIn(Motion.quick()) + scaleIn(Motion.quick(), .7f), exit = fadeOut(Motion.quick())) {
                    IconButton(onClear) {
                        Box(Modifier.size(28.dp).clip(CircleShape).background(Tones.Fill), contentAlignment = Alignment.Center) { Icon(Icons.Rounded.Close, "Clear", tint = Color.White, modifier = Modifier.size(18.dp)) }
                    }
                }
            }
        }
    }
}

@Composable
private fun SurpriseButton() {
    val surprise = rememberSurprise()
    var open by remember { mutableStateOf(false) }
    Box(Modifier.padding(vertical = 4.dp)) {
        SideButton("Surprise me", { open = true }, Modifier.fillMaxWidth(), Icons.Rounded.Casino)
        DropdownMenu(open, { open = false }, shape = RoundedCornerShape(Corners.Panel), containerColor = Tones.Panel, border = BorderStroke(1.dp, Tones.Line)) {
            listOf(Triple("Anything", null, Icons.Rounded.Casino), Triple("A movie", "movie", Icons.Outlined.Movie), Triple("A show", "tv", Icons.Outlined.Tv), Triple("An anime", "anime", Icons.Outlined.Animation))
                .forEach { (name, type, icon) -> DropdownMenuItem({ Text(name) }, { open = false; surprise(type) }, leadingIcon = { Icon(icon, null) }) }
        }
    }
}
