package com.cinebase.mobile.home

import android.content.Context
import android.provider.Settings
import android.view.accessibility.AccessibilityManager
import androidx.compose.animation.core.FastOutSlowInEasing
import androidx.compose.animation.core.tween
import androidx.compose.foundation.Canvas
import androidx.compose.foundation.background
import androidx.compose.foundation.clickable
import androidx.compose.foundation.interaction.MutableInteractionSource
import androidx.compose.foundation.interaction.collectIsDraggedAsState
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.WindowInsets
import androidx.compose.foundation.layout.WindowInsetsSides
import androidx.compose.foundation.layout.displayCutout
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.only
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.layout.width
import androidx.compose.foundation.layout.widthIn
import androidx.compose.foundation.layout.windowInsetsPadding
import androidx.compose.foundation.pager.HorizontalPager
import androidx.compose.foundation.pager.PagerState
import androidx.compose.foundation.pager.rememberPagerState
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.rounded.Add
import androidx.compose.material.icons.rounded.Check
import androidx.compose.material.icons.rounded.Info
import androidx.compose.material3.CircularProgressIndicator
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableFloatStateOf
import androidx.compose.runtime.mutableIntStateOf
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.setValue
import androidx.compose.runtime.snapshotFlow
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clipToBounds
import androidx.compose.ui.draw.drawWithCache
import androidx.compose.ui.geometry.CornerRadius
import androidx.compose.ui.geometry.Offset
import androidx.compose.ui.geometry.Size
import androidx.compose.ui.graphics.Brush
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.graphics.Shadow
import androidx.compose.ui.graphics.graphicsLayer
import androidx.compose.ui.layout.ContentScale
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.platform.LocalDensity
import androidx.compose.ui.semantics.Role
import androidx.compose.ui.semantics.contentDescription
import androidx.compose.ui.semantics.heading
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.text.style.TextAlign
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.Dp
import androidx.compose.ui.unit.dp
import androidx.lifecycle.compose.collectAsStateWithLifecycle
import coil.compose.AsyncImage
import coil.imageLoader
import coil.request.ImageRequest
import coil.size.Precision
import coil.size.Scale
import com.cinebase.core.model.CatalogItem
import com.cinebase.mobile.LocalApp
import com.cinebase.mobile.mediaKey
import com.cinebase.mobile.ui.Corners
import com.cinebase.mobile.ui.FactsLine
import com.cinebase.mobile.ui.Ghost
import com.cinebase.mobile.ui.LocalBottomBar
import com.cinebase.mobile.ui.LocalSizes
import com.cinebase.mobile.ui.MainButton
import com.cinebase.mobile.ui.Motion
import com.cinebase.mobile.ui.Picture
import com.cinebase.mobile.ui.Pictures
import com.cinebase.mobile.ui.RoundButton
import com.cinebase.mobile.ui.Tones
import com.cinebase.mobile.ui.has
import kotlin.math.abs
import kotlinx.coroutines.delay
import kotlinx.coroutines.flow.first

private const val SLIDE_MS = 8_000L
/** The bar of the dots fills in steps of about a pixel. Drawing it on every frame would look the same. */
private const val TICK_MS = 100L
/** The pages go round: after the last slide comes the first, in both directions. */
private const val ROUNDS = 200

private fun CatalogItem.art(upright: Boolean): String? =
    if (upright) Pictures.bigPoster(cleanPosterUrl ?: posterLarge ?: posterUrl) ?: Pictures.hero(backdropUrl)
    else Pictures.hero(backdropUrl) ?: Pictures.bigPoster(cleanPosterUrl ?: posterLarge ?: posterUrl)

/** Things that move by themselves: not when the phone's animations are off. */
internal fun Context.movesAllowed() = Settings.Global.getFloat(contentResolver, Settings.Global.ANIMATOR_DURATION_SCALE, 1f) != 0f
/** With TalkBack, a slide that leaves while it is read out is worse than one that stays. */
private fun Context.talkBack() = getSystemService(AccessibilityManager::class.java)?.isTouchExplorationEnabled == true

@Composable
internal fun heroSize(): Pair<Dp, Boolean> {
    val s = LocalSizes.current
    val bar = LocalBottomBar.current
    return remember(s, bar) { heroHeight(s.width.value, s.height.value, bar.value).dp to isUpright(s.width.value, s.height.value) }
}

/** Full-screen artwork you swipe through. [active]: Home is in front and this is in view. [still]: nothing moves by itself. [scrolled]: how far the page has gone up, in pixels. */
@Composable
internal fun Hero(items: List<CatalogItem>, active: Boolean, still: Boolean, snow: Boolean, scrolled: () -> Int, modifier: Modifier = Modifier) {
    if (items.isEmpty()) return
    val n = items.size
    val context = LocalContext.current
    val (height, upright) = heroSize()
    val state = rememberPagerState(initialPage = if (n > 1) n * (ROUNDS / 2) else 0) { if (n > 1) n * ROUNDS else 1 }
    val dragged by state.interactionSource.collectIsDraggedAsState()
    val runs = remember(active, still, n) { n > 1 && !still && !context.talkBack() }
    // The bar filling up is the slideshow's clock. It waits while something lies over the page.
    val clock = remember { mutableFloatStateOf(0f) }
    val clockPage = remember { mutableIntStateOf(state.currentPage) }

    LaunchedEffect(state.settledPage, active, dragged, n, LocalSizes.current.width) {
        if (dragged) { clock.floatValue = 0f; return@LaunchedEffect }
        // Turning the phone halfway through a slide would leave it there, between two pictures
        delay(200)
        snapshotFlow { state.isScrollInProgress }.first { !it }
        if (abs(state.currentPageOffsetFraction) > .001f) state.animateScrollToPage(state.currentPage)
        if (clockPage.intValue != state.currentPage) {
            clock.floatValue = 0f
            clockPage.intValue = state.currentPage
        }
        if (!active || !runs) return@LaunchedEffect
        while (clock.floatValue < 1f) {
            delay(TICK_MS)
            clock.floatValue = (clock.floatValue + TICK_MS / SLIDE_MS.toFloat()).coerceAtMost(1f)
        }
        if (state.currentPage + 1 < state.pageCount) state.animateScrollToPage(state.currentPage + 1, animationSpec = tween(700, easing = FastOutSlowInEasing))
    }
    Prefetch(items, state, height, upright)

    Box(modifier.fillMaxWidth().height(height)) {
        HorizontalPager(state, Modifier.fillMaxSize(), key = { it }) { page -> Slide(items[page % n], state, page, still, scrolled, height, upright) }
        if (snow) Snow(active, Modifier.fillMaxSize())
        if (n > 1) Dots(n, state, { page -> if (!runs) 1f else if (page == clockPage.intValue % n) clock.floatValue else 0f }, Modifier.align(if (upright) Alignment.BottomCenter else Alignment.BottomEnd).padding(bottom = if (upright) 8.dp else 24.dp, end = if (upright) 0.dp else LocalSizes.current.margin))
    }
}

/** The next slide's pictures, in the size they are drawn in. */
@Composable
private fun Prefetch(items: List<CatalogItem>, state: PagerState, height: Dp, upright: Boolean) {
    val context = LocalContext.current
    val density = LocalDensity.current
    val width = LocalSizes.current.width
    LaunchedEffect(state.settledPage, items, width, upright) {
        if (items.size < 2) return@LaunchedEffect
        val next = items[(state.settledPage + 1) % items.size]
        val (w, h) = with(density) { width.roundToPx() to height.roundToPx() }
        next.art(upright)?.let { context.imageLoader.enqueue(ImageRequest.Builder(context).data(it).size(w, h).scale(Scale.FILL).precision(Precision.INEXACT).build()) }
        Pictures.logo(next.logoUrl)?.let { context.imageLoader.enqueue(ImageRequest.Builder(context).data(it).build()) }
    }
}

private val DOT = 6.dp
private val DOT_ON = 26.dp

/** The dots follow the finger. The long one fills up until the next slide comes. Only drawn: nothing is measured again. */
@Composable
private fun Dots(n: Int, state: PagerState, filled: (Int) -> Float, modifier: Modifier) {
    val ink = Tones.Main
    Canvas(modifier.size(DOT * (2 * n - 2) + DOT_ON, DOT).graphicsLayer()) {
        val dot = DOT.toPx()
        val round = CornerRadius(dot / 2)
        val at = (state.currentPage + state.currentPageOffsetFraction).mod(n.toFloat())
        var x = 0f
        repeat(n) { i ->
            val away = abs(at - i)
            val on = (1f - minOf(away, n - away)).coerceAtLeast(0f)
            val w = dot + (DOT_ON.toPx() - dot) * on
            drawRoundRect(Color.White, Offset(x, 0f), Size(w, dot), round, alpha = .35f)
            if (on > 0f) drawRoundRect(ink, Offset(x, 0f), Size(dot + (w - dot) * filled(i), dot), round, alpha = on)
            x += w + dot
        }
    }
}

/** How far [page] has left the middle: 0 is right in front, 1 is a whole page to the left, -1 to the right. */
private fun PagerState.past(page: Int) = currentPage - page + currentPageOffsetFraction

/** The lines of a slide come up one after the other as it moves in, and leave the same way. They follow the swipe, not a clock. */
private fun Modifier.arrive(step: Int, past: (() -> Float)?): Modifier = if (past == null) this else graphicsLayer {
    val there = ((.55f - abs(past()) - step * .07f) / .3f).coerceIn(0f, 1f)
    alpha = there
    translationY = (1f - there) * 18.dp.toPx()
}

@Composable
private fun Slide(item: CatalogItem, state: PagerState, page: Int, still: Boolean, scrolled: () -> Int, height: Dp, upright: Boolean) {
    val app = LocalApp.current
    val back = MaterialTheme.colorScheme.background
    val touch = remember { MutableInteractionSource() }
    val past = remember(state, page, still) { if (still) null else ({ state.past(page) }) }
    Box(Modifier.fillMaxSize()) {
        Box(
            Modifier.fillMaxSize().clipToBounds()
                // One layer of shade for both ends: dark behind the clock, and into the page below
                .drawWithCache {
                    val down = Brush.verticalGradient(
                        0f to Color.Black.copy(alpha = .62f), .09f to Color.Black.copy(alpha = .44f), .17f to Color.Black.copy(alpha = .14f), .26f to Color.Transparent, .42f to Color.Transparent,
                        .5f to back.copy(alpha = .1f), .6f to back.copy(alpha = .4f), .7f to back.copy(alpha = .7f), .82f to back.copy(alpha = .93f), .94f to back, 1f to back,
                    )
                    val side = if (upright) null else Brush.horizontalGradient(0f to back.copy(alpha = .8f), .6f to Color.Transparent)
                    onDrawWithContent { drawContent(); drawRect(down); if (side != null) drawRect(side) }
                }
                .clickable(touch, indication = null, onClickLabel = "Details", role = Role.Button) { app.nav.title(item) }
                .semantics { contentDescription = item.name },
        ) {
            // The artwork moves a little less than what lies on it, sideways and up
            val drift = if (past == null) Modifier else Modifier.graphicsLayer { translationX = past() * size.width * .2f; translationY = scrolled() * .25f }
            Picture(item.art(upright), null, Modifier.fillMaxSize().then(drift), align = Alignment.TopCenter)
        }
        Info(item, past, height, upright, Modifier.align(if (upright) Alignment.BottomCenter else Alignment.BottomStart))
    }
}

@Composable
private fun Info(item: CatalogItem, past: (() -> Float)?, height: Dp, upright: Boolean, modifier: Modifier) {
    val app = LocalApp.current
    val margin = LocalSizes.current.margin
    val ids by app.container.library.watchlistIds.collectAsStateWithLifecycle()
    val saved = ids.has(item.mediaKey)
    val facts = remember(item) { listOfNotNull(item.releaseYear, item.type, item.genre).distinct() }
    Column(
        modifier.windowInsetsPadding(WindowInsets.displayCutout.only(WindowInsetsSides.Horizontal)).padding(horizontal = margin)
            .padding(bottom = if (upright) 32.dp else 16.dp),
        verticalArrangement = Arrangement.spacedBy(if (height < 300.dp) 8.dp else 14.dp),
        horizontalAlignment = if (upright) Alignment.CenterHorizontally else Alignment.Start,
    ) {
        Box(Modifier.arrive(0, past)) { TitleArt(item, height, upright) }
        FactsLine(item.rating, facts, Modifier.arrive(1, past))
        if (!upright && height >= 380.dp) item.synopsis?.let {
            Text(it, Modifier.arrive(2, past).widthIn(max = 520.dp), style = MaterialTheme.typography.bodyMedium, color = Tones.Muted, maxLines = 3, overflow = TextOverflow.Ellipsis)
        }
        Row(Modifier.arrive(3, past), horizontalArrangement = Arrangement.spacedBy(14.dp), verticalAlignment = Alignment.CenterVertically) {
            val list = @Composable { RoundButton(if (saved) Icons.Rounded.Check else Icons.Rounded.Add, if (saved) "Remove from My List" else "Add to My List", { app.toggleSaved(item) }) }
            if (upright) list()
            MainButton("Play", { app.nav.play(item) }, Modifier.widthIn(min = 132.dp))
            if (!upright) list()
            RoundButton(Icons.Rounded.Info, "More about ${item.name}", { app.nav.title(item) })
        }
    }
}

private val TitleShadow = Shadow(Color.Black.copy(alpha = .45f), Offset(0f, 4f), 24f)

private fun logoHeight(height: Dp, upright: Boolean) = if (upright) 104.dp else (height * .26f).coerceIn(48.dp, 130.dp)

/** The title as a picture. As text while there is none, or when it doesn't load. */
@Composable
private fun TitleArt(item: CatalogItem, height: Dp, upright: Boolean) {
    val url = Pictures.logo(item.logoUrl)
    var broken by remember(url) { mutableStateOf(url == null) }
    val context = LocalContext.current
    val request = remember(url) { ImageRequest.Builder(context).data(url).crossfade(Motion.NORMAL).build() }
    val align = if (upright) Alignment.BottomCenter else Alignment.BottomStart
    if (broken) Text(
        item.name, Modifier.semantics { heading() }, style = (if (height < 300.dp) MaterialTheme.typography.headlineSmall else MaterialTheme.typography.headlineLarge).copy(shadow = TitleShadow),
        color = Color.White, textAlign = if (upright) TextAlign.Center else TextAlign.Start, maxLines = 2, overflow = TextOverflow.Ellipsis,
    ) else AsyncImage(
        request, item.name, Modifier.height(logoHeight(height, upright)).then(if (upright) Modifier.fillMaxWidth(.78f) else Modifier.width(minOf(430.dp, LocalSizes.current.width * .42f))).semantics { heading() },
        onError = { broken = true }, contentScale = ContentScale.Fit, alignment = align,
    )
}

/** Where the slides will be, with the title, the facts and the buttons in their places. */
@Composable
internal fun GhostHero(modifier: Modifier = Modifier) {
    val (height, upright) = heroSize()
    val grey = MaterialTheme.colorScheme.surfaceVariant
    val back = MaterialTheme.colorScheme.background
    Box(modifier.fillMaxWidth().height(height).background(Brush.verticalGradient(0f to grey, .4f to grey, 1f to back)), contentAlignment = Alignment.Center) {
        CircularProgressIndicator(color = Color.White, strokeWidth = 3.dp)
        Column(
            Modifier.align(if (upright) Alignment.BottomCenter else Alignment.BottomStart)
                .windowInsetsPadding(WindowInsets.displayCutout.only(WindowInsetsSides.Horizontal))
                .padding(horizontal = LocalSizes.current.margin).padding(bottom = if (upright) 32.dp else 16.dp),
            verticalArrangement = Arrangement.spacedBy(if (height < 300.dp) 8.dp else 14.dp),
            horizontalAlignment = if (upright) Alignment.CenterHorizontally else Alignment.Start,
        ) {
            Ghost(Modifier.size(230.dp, logoHeight(height, upright) * .6f), RoundedCornerShape(Corners.Panel))
            Ghost(Modifier.padding(vertical = 2.dp).size(200.dp, 16.dp))
            Row(horizontalArrangement = Arrangement.spacedBy(14.dp)) {
                if (upright) Ghost(Modifier.size(48.dp), CircleShape)
                Ghost(Modifier.size(132.dp, 48.dp), CircleShape)
                repeat(if (upright) 1 else 2) { Ghost(Modifier.size(48.dp), CircleShape) }
            }
        }
    }
}
