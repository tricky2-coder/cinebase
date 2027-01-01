package com.cinebase.mobile.browse

import androidx.compose.animation.Crossfade
import androidx.compose.animation.core.FastOutSlowInEasing
import androidx.compose.animation.core.animateDpAsState
import androidx.compose.animation.core.tween
import androidx.compose.foundation.background
import androidx.compose.foundation.clickable
import androidx.compose.foundation.interaction.MutableInteractionSource
import androidx.compose.foundation.interaction.collectIsDraggedAsState
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.PaddingValues
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.WindowInsets
import androidx.compose.foundation.layout.asPaddingValues
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.layout.statusBars
import androidx.compose.foundation.layout.width
import androidx.compose.foundation.layout.widthIn
import androidx.compose.foundation.lazy.LazyColumn
import androidx.compose.foundation.lazy.LazyRow
import androidx.compose.foundation.lazy.items
import androidx.compose.foundation.lazy.rememberLazyListState
import androidx.compose.foundation.pager.HorizontalPager
import androidx.compose.foundation.pager.PagerState
import androidx.compose.foundation.pager.rememberPagerState
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.rounded.Add
import androidx.compose.material.icons.rounded.CalendarViewWeek
import androidx.compose.material.icons.rounded.Check
import androidx.compose.material.icons.rounded.CloudOff
import androidx.compose.material.icons.rounded.GridView
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.derivedStateOf
import androidx.compose.runtime.getValue
import androidx.compose.runtime.remember
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.drawWithCache
import androidx.compose.ui.graphics.Brush
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.layout.ContentScale
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.semantics.heading
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.text.style.TextAlign
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.Dp
import androidx.compose.ui.unit.dp
import androidx.lifecycle.Lifecycle
import androidx.lifecycle.ViewModel
import androidx.lifecycle.compose.LifecycleResumeEffect
import androidx.lifecycle.compose.LocalLifecycleOwner
import androidx.lifecycle.compose.collectAsStateWithLifecycle
import androidx.lifecycle.repeatOnLifecycle
import androidx.lifecycle.viewModelScope
import androidx.lifecycle.viewmodel.compose.viewModel
import com.cinebase.core.model.CatalogItem
import com.cinebase.core.network.CineApi
import com.cinebase.mobile.Catalogue
import com.cinebase.mobile.LocalApp
import com.cinebase.mobile.Routes
import com.cinebase.mobile.ScrollToTop
import com.cinebase.mobile.home.TOP_BAR
import com.cinebase.mobile.home.TabTopBar
import com.cinebase.mobile.mediaKey
import com.cinebase.mobile.ui.FactsLine
import com.cinebase.mobile.ui.Ghost
import com.cinebase.mobile.ui.GhostRow
import com.cinebase.mobile.ui.LocalBottomBar
import com.cinebase.mobile.ui.LocalCineTheme
import com.cinebase.mobile.ui.LocalSizes
import com.cinebase.mobile.ui.MainButton
import com.cinebase.mobile.ui.Message
import com.cinebase.mobile.ui.Motion
import com.cinebase.mobile.ui.Pick
import com.cinebase.mobile.ui.Picture
import com.cinebase.mobile.ui.Pictures
import com.cinebase.mobile.ui.PosterRow
import com.cinebase.mobile.ui.RoundButton
import com.cinebase.mobile.ui.RowHeader
import com.cinebase.mobile.ui.SideButton
import com.cinebase.mobile.ui.Sizes
import com.cinebase.mobile.ui.TopTenRow
import com.cinebase.mobile.ui.friendly
import com.cinebase.mobile.ui.has
import kotlinx.coroutines.delay
import java.time.LocalDate
import java.time.ZoneId
import java.time.format.DateTimeFormatter
import java.util.Date
import java.util.Locale

class AnimeModel(api: CineApi) : ViewModel() { val home = Loader(viewModelScope) { api.animeHome() } }

@Composable
fun AnimeScreen() {
    val app = LocalApp.current
    val sizes = LocalSizes.current
    val model = viewModel { AnimeModel(app.container.api) }
    val s by model.home.state.collectAsStateWithLifecycle()
    LifecycleResumeEffect(model) { model.home.freshen(20); onPauseOrDispose { } }

    val at = rememberLazyListState()
    ScrollToTop { at.animateScrollToItem(0) }
    val scrolled by remember { derivedStateOf { at.firstVisibleItemIndex > 0 || at.firstVisibleItemScrollOffset > 80 } }
    val barEnd = WindowInsets.statusBars.asPaddingValues().calculateTopPadding() + 56.dp
    val home = s.data
    val hero = sizes.heroHeight()

    Box(Modifier.fillMaxSize()) {
        // The page comes up out of its grey shapes
        Crossfade(when { home != null -> 1; s.isEmptyAndFailed -> 2; else -> 0 }, animationSpec = Motion.normal(), label = "anime") { phase ->
            if (phase == 1 && home != null) Refreshable(s.loading, { model.home.load { app.say(it.friendly()) } }, top = barEnd) {
                val airs = airText()
                LazyColumn(Modifier.fillMaxSize(), at, PaddingValues(bottom = LocalBottomBar.current + 24.dp), verticalArrangement = Arrangement.spacedBy(12.dp)) {
                    if (home.hero.isNotEmpty()) item("hero", "hero") { Hero(home.hero.take(HERO_SLIDES), hero) }
                    else item("top", "top") { Box(Modifier.height(barEnd)) }
                    item("ways", "ways") {
                        Row(Modifier.padding(horizontal = sizes.margin), horizontalArrangement = Arrangement.spacedBy(10.dp)) {
                            val each = Modifier.weight(1f).widthIn(max = 260.dp)
                            SideButton("All anime", { app.nav.browse(Catalogue.ANIME, title = "All anime") }, each, Icons.Rounded.GridView)
                            SideButton("Schedule", { app.nav.page(Routes.SCHEDULE) }, each, Icons.Rounded.CalendarViewWeek)
                        }
                    }
                    if (home.top10.isNotEmpty()) item("top10", "top10") { TopTenRow("Top 10 in Anime Today", home.top10) }
                    if (home.today.isNotEmpty()) item("today", "posters") { PosterRow("Airing Today", home.today, onHeader = { app.nav.page(Routes.SCHEDULE) }, caption = airs) }
                    if (home.genres.isNotEmpty()) item("genres", "genres") { Genres(home.genres) }
                    items(home.rows, key = { it.key }, contentType = { "posters" }) { r ->
                        PosterRow(r.title.orEmpty(), r.items.orEmpty(), onHeader = r.link?.let { l -> { app.nav.href(l, r.title) } })
                    }
                }
            }
            else if (phase == 2) Message("Anime didn’t load", s.error?.friendly(), icon = Icons.Rounded.CloudOff, button = "Try again") { model.home.load() }
            else Column(verticalArrangement = Arrangement.spacedBy(12.dp)) {
                val grey = LocalCineTheme.current.surface
                val back = MaterialTheme.colorScheme.background
                Box(Modifier.fillMaxWidth().height(hero).background(remember(grey, back) { Brush.verticalGradient(0f to grey, .4f to grey, 1f to back) }))
                Row(Modifier.padding(horizontal = sizes.margin), horizontalArrangement = Arrangement.spacedBy(10.dp)) { repeat(2) { Ghost(Modifier.weight(1f).widthIn(max = 260.dp).height(48.dp), CircleShape) } }
                GhostRow(); GhostRow()
            }
        }
        TabTopBar("Anime", scrolled)
    }
}

private const val HERO_SLIDES = 6
/** The slides go round, as on Home. */
private const val ROUNDS = 200

/** Lower than the one on Home, so that the first row is in view. */
private fun Sizes.heroHeight(): Dp = minOf(height * .56f, width * 1.2f).coerceAtLeast(300.dp)

/** "18:30 · Ep 25", with the day when that is another one where you are. */
@Composable
private fun airText(): (CatalogItem) -> String? {
    val context = LocalContext.current
    return remember(context) {
        val clock = android.text.format.DateFormat.getTimeFormat(context)
        val day = DateTimeFormatter.ofPattern("EEE", Locale.ENGLISH)
        val text = { item: CatalogItem ->
            item.airingAt?.let { t ->
                val date = item.airDate(ZoneId.systemDefault())
                val prefix = if (date == null || date == LocalDate.now()) "" else day.format(date) + " "
                prefix + clock.format(Date(t.toLong() * 1000)) + (item.episode?.let { " · Ep $it" } ?: "")
            }
        }
        text
    }
}

@Composable
private fun Genres(all: List<String>) {
    val app = LocalApp.current
    val sizes = LocalSizes.current
    Column {
        RowHeader("Genres")
        LazyRow(contentPadding = PaddingValues(horizontal = sizes.margin), horizontalArrangement = Arrangement.spacedBy(8.dp)) {
            items(all, key = { it }) { g -> Pick(g, false, { app.nav.browse(Catalogue.ANIME, mapOf("genre" to g), g) }) }
        }
    }
}

@Composable
private fun Hero(items: List<CatalogItem>, height: Dp) {
    val app = LocalApp.current
    val n = items.size
    val pager = rememberPagerState(if (n > 1) n * (ROUNDS / 2) else 0) { if (n > 1) n * ROUNDS else 1 }
    val calm by app.container.mobile.calm.collectAsStateWithLifecycle()
    val held by pager.interactionSource.collectIsDraggedAsState()
    val owner = LocalLifecycleOwner.current
    if (!calm && !held && items.size > 1) LaunchedEffect(pager, owner, items.size) {
        owner.repeatOnLifecycle(Lifecycle.State.RESUMED) {
            while (true) { delay(7_000); if (pager.currentPage + 1 < pager.pageCount) pager.animateScrollToPage(pager.currentPage + 1, animationSpec = tween(700, easing = FastOutSlowInEasing)) }
        }
    }
    Box(Modifier.fillMaxWidth().height(height)) {
        HorizontalPager(pager, Modifier.fillMaxSize(), key = { it }) { i -> Slide(items[i % n]) }
        if (n > 1) Dots(n, pager, Modifier.align(Alignment.BottomCenter).padding(bottom = 6.dp))
    }
}

@Composable
private fun Dots(n: Int, pager: PagerState, modifier: Modifier) {
    val on = pager.currentPage % n
    Row(modifier, horizontalArrangement = Arrangement.spacedBy(6.dp)) {
        repeat(n) { i ->
            val w by animateDpAsState(if (i == on) 18.dp else 6.dp, Motion.normal(), label = "dot")
            Box(Modifier.width(w).height(6.dp).background(Color.White.copy(alpha = if (i == on) 1f else .35f), CircleShape))
        }
    }
}

@Composable
private fun Slide(item: CatalogItem) {
    val app = LocalApp.current
    val sizes = LocalSizes.current
    val back = MaterialTheme.colorScheme.background
    val saved by app.container.library.watchlistIds.collectAsStateWithLifecycle()
    val onList = saved.has(item.mediaKey)
    val barEnd = WindowInsets.statusBars.asPaddingValues().calculateTopPadding() + TOP_BAR
    val upright = sizes.width < sizes.height
    // AniList’s banners are low and wide: upright phones get the poster
    val wide = !upright && item.backdropUrl != null
    Box(Modifier.fillMaxSize().clickable(remember { MutableInteractionSource() }, indication = null, onClickLabel = "Details") { app.nav.title(item) }) {
        Picture(if (wide) Pictures.hero(item.backdropUrl) else Pictures.bigPoster(item.posterLarge ?: item.posterUrl), null, Modifier.fillMaxSize(), align = if (wide) Alignment.Center else Alignment.TopCenter)
        // Anime posters are often white: dark behind the clock and the bar's icons, and behind the words
        Box(Modifier.fillMaxSize().drawWithCache {
            val bar = (barEnd.toPx() / size.height).coerceAtMost(.3f)
            val down = Brush.verticalGradient(
                0f to Color.Black.copy(alpha = .74f), bar to Color.Black.copy(alpha = .46f), bar * 1.8f to Color.Transparent,
                .66f to back.copy(alpha = .7f), .84f to back.copy(alpha = .94f), 1f to back,
            )
            val side = if (upright) null else Brush.horizontalGradient(0f to back.copy(alpha = .8f), .6f to Color.Transparent)
            onDrawBehind { drawRect(down); if (side != null) drawRect(side) }
        })
        Column(
            Modifier.align(if (upright) Alignment.BottomCenter else Alignment.BottomStart).padding(horizontal = sizes.margin).padding(bottom = 28.dp).widthIn(max = 520.dp),
            verticalArrangement = Arrangement.spacedBy(10.dp), horizontalAlignment = if (upright) Alignment.CenterHorizontally else Alignment.Start,
        ) {
            val logo = item.logoUrl
            if (logo != null) Picture(Pictures.logo(logo), item.name, Modifier.height(72.dp).widthIn(max = 260.dp), ContentScale.Fit, if (upright) Alignment.BottomCenter else Alignment.BottomStart, ghost = false)
            else Text(item.name, Modifier.semantics { heading() }, style = MaterialTheme.typography.headlineMedium, color = Color.White, textAlign = if (upright) TextAlign.Center else TextAlign.Start, maxLines = 2, overflow = TextOverflow.Ellipsis)
            FactsLine(item.rating, listOfNotNull(item.releaseYear, item.genre))
            Row(Modifier.padding(top = 4.dp), horizontalArrangement = Arrangement.spacedBy(12.dp), verticalAlignment = Alignment.CenterVertically) {
                MainButton("Play", { app.nav.play(item) }, Modifier.widthIn(min = 132.dp))
                RoundButton(if (onList) Icons.Rounded.Check else Icons.Rounded.Add, if (onList) "Remove from My List" else "Add to My List", { app.toggleSaved(item) })
            }
        }
    }
}
