package com.cinebase.mobile.browse

import androidx.compose.foundation.background
import androidx.compose.foundation.clickable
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
import androidx.compose.foundation.layout.widthIn
import androidx.compose.foundation.lazy.LazyColumn
import androidx.compose.foundation.lazy.LazyRow
import androidx.compose.foundation.lazy.items
import androidx.compose.foundation.lazy.rememberLazyListState
import androidx.compose.foundation.pager.HorizontalPager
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
import androidx.compose.ui.draw.clip
import androidx.compose.ui.graphics.Brush
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.layout.ContentScale
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.semantics.heading
import androidx.compose.ui.semantics.semantics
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
import com.cinebase.mobile.home.TabTopBar
import com.cinebase.mobile.mediaKey
import com.cinebase.mobile.ui.FactsLine
import com.cinebase.mobile.ui.Ghost
import com.cinebase.mobile.ui.GhostRow
import com.cinebase.mobile.ui.LocalBottomBar
import com.cinebase.mobile.ui.LocalSizes
import com.cinebase.mobile.ui.MainButton
import com.cinebase.mobile.ui.Message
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
        when {
            home != null -> Refreshable(s.loading, { model.home.load { app.say(it.friendly()) } }, top = barEnd) {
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
                    item("top10", "top10") { TopTenRow("Top 10 in anime today", home.top10) }
                    item("today", "posters") { PosterRow("Airing today", home.today, onHeader = { app.nav.page(Routes.SCHEDULE) }, caption = airs) }
                    if (home.genres.isNotEmpty()) item("genres", "genres") { Genres(home.genres) }
                    items(home.rows, key = { it.key }, contentType = { "posters" }) { r ->
                        PosterRow(r.title.orEmpty(), r.items.orEmpty(), onHeader = r.link?.let { l -> { app.nav.href(l, r.title) } })
                    }
                }
            }
            s.isEmptyAndFailed -> Message("Anime didn’t load", s.error?.friendly(), icon = Icons.Rounded.CloudOff, button = "Try again") { model.home.load() }
            else -> Column(verticalArrangement = Arrangement.spacedBy(12.dp)) { Ghost(Modifier.fillMaxWidth().height(hero)); GhostRow(); GhostRow() }
        }
        TabTopBar("Anime", scrolled)
    }
}

private const val HERO_SLIDES = 6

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
    val pager = rememberPagerState { items.size }
    val calm by app.container.mobile.calm.collectAsStateWithLifecycle()
    val held by pager.interactionSource.collectIsDraggedAsState()
    val owner = LocalLifecycleOwner.current
    if (!calm && !held && items.size > 1) LaunchedEffect(pager, owner, items.size) {
        owner.repeatOnLifecycle(Lifecycle.State.RESUMED) {
            while (true) { delay(7_000); pager.animateScrollToPage((pager.settledPage + 1) % items.size) }
        }
    }
    Box(Modifier.fillMaxWidth().height(height)) {
        HorizontalPager(pager, Modifier.fillMaxSize(), key = { items.getOrNull(it)?.key ?: it }) { i -> Slide(items[i]) }
        Row(Modifier.align(Alignment.BottomCenter).padding(bottom = 4.dp), horizontalArrangement = Arrangement.spacedBy(6.dp)) {
            repeat(items.size) { i -> Box(Modifier.size(6.dp).clip(CircleShape).background(Color.White.copy(alpha = if (i == pager.currentPage) 1f else .3f))) }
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
    Box(Modifier.fillMaxSize().clickable(onClickLabel = "Details") { app.nav.title(item) }) {
        // AniList’s banners are low and wide: upright phones get the poster
        val wide = sizes.width > sizes.height && item.backdropUrl != null
        Picture(if (wide) Pictures.hero(item.backdropUrl) else Pictures.bigPoster(item.posterLarge ?: item.posterUrl), null, Modifier.fillMaxSize(), align = if (wide) Alignment.Center else Alignment.TopCenter)
        Box(Modifier.fillMaxSize().background(remember(back) { Brush.verticalGradient(0f to back.copy(alpha = .6f), .25f to Color.Transparent, .45f to Color.Transparent, .8f to back.copy(alpha = .85f), 1f to back) }))
        Column(Modifier.align(Alignment.BottomStart).padding(horizontal = sizes.margin).padding(bottom = 24.dp).widthIn(max = 520.dp), verticalArrangement = Arrangement.spacedBy(8.dp)) {
            val logo = item.logoUrl
            if (logo != null) Picture(Pictures.logo(logo), item.name, Modifier.height(72.dp).widthIn(max = 260.dp), ContentScale.Fit, Alignment.BottomStart, ghost = false)
            else Text(item.name, Modifier.semantics { heading() }, style = MaterialTheme.typography.headlineSmall, color = Color.White, maxLines = 2, overflow = TextOverflow.Ellipsis)
            FactsLine(item.rating, listOfNotNull(item.releaseYear, item.genre))
            Row(horizontalArrangement = Arrangement.spacedBy(10.dp), verticalAlignment = Alignment.CenterVertically) {
                MainButton("Play", { app.nav.play(item) })
                RoundButton(if (onList) Icons.Rounded.Check else Icons.Rounded.Add, if (onList) "Remove from My List" else "Add to My List", { app.toggleSaved(item) })
            }
        }
    }
}
