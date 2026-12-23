package com.cinebase.mobile.title

import android.content.ActivityNotFoundException
import android.content.Context
import android.content.Intent
import android.net.Uri
import androidx.compose.animation.AnimatedContent
import androidx.compose.animation.Crossfade
import androidx.compose.animation.animateColorAsState
import androidx.compose.animation.animateContentSize
import androidx.compose.animation.core.animateFloatAsState
import androidx.compose.animation.core.snap
import androidx.compose.animation.fadeIn
import androidx.compose.animation.fadeOut
import androidx.compose.animation.scaleIn
import androidx.compose.animation.togetherWith
import androidx.compose.foundation.background
import androidx.compose.foundation.border
import androidx.compose.foundation.clickable
import androidx.compose.foundation.horizontalScroll
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.ColumnScope
import androidx.compose.foundation.layout.ExperimentalLayoutApi
import androidx.compose.foundation.layout.FlowRow
import androidx.compose.foundation.layout.PaddingValues
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.RowScope
import androidx.compose.foundation.layout.WindowInsets
import androidx.compose.foundation.layout.WindowInsetsSides
import androidx.compose.foundation.layout.displayCutout
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.heightIn
import androidx.compose.foundation.layout.only
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.layout.statusBarsPadding
import androidx.compose.foundation.layout.width
import androidx.compose.foundation.layout.widthIn
import androidx.compose.foundation.layout.windowInsetsPadding
import androidx.compose.foundation.lazy.LazyColumn
import androidx.compose.foundation.lazy.LazyItemScope
import androidx.compose.foundation.lazy.LazyListScope
import androidx.compose.foundation.lazy.LazyListState
import androidx.compose.foundation.lazy.itemsIndexed
import androidx.compose.foundation.lazy.rememberLazyListState
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.selection.selectable
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.automirrored.rounded.ArrowBack
import androidx.compose.material.icons.automirrored.rounded.PlaylistAdd
import androidx.compose.material.icons.rounded.Add
import androidx.compose.material.icons.rounded.Animation
import androidx.compose.material.icons.rounded.Check
import androidx.compose.material.icons.rounded.CloudOff
import androidx.compose.material.icons.rounded.SearchOff
import androidx.compose.material.icons.rounded.Share
import androidx.compose.material.icons.rounded.SmartDisplay
import androidx.compose.material3.Icon
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.Text
import androidx.compose.material3.ripple
import androidx.compose.runtime.Composable
import androidx.compose.runtime.derivedStateOf
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateListOf
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.saveable.rememberSaveable
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.draw.clipToBounds
import androidx.compose.ui.draw.drawBehind
import androidx.compose.ui.draw.drawWithCache
import androidx.compose.ui.geometry.CornerRadius
import androidx.compose.ui.geometry.Offset
import androidx.compose.ui.geometry.Size
import androidx.compose.ui.geometry.lerp
import androidx.compose.ui.graphics.Brush
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.graphics.graphicsLayer
import androidx.compose.ui.graphics.lerp
import androidx.compose.ui.graphics.vector.ImageVector
import androidx.compose.ui.layout.ContentScale
import androidx.compose.ui.layout.onPlaced
import androidx.compose.ui.layout.positionInParent
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.platform.LocalDensity
import androidx.compose.ui.semantics.Role
import androidx.compose.ui.semantics.clearAndSetSemantics
import androidx.compose.ui.semantics.contentDescription
import androidx.compose.ui.semantics.heading
import androidx.compose.ui.semantics.onClick
import androidx.compose.ui.semantics.role
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.style.TextAlign
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.Dp
import androidx.compose.ui.unit.dp
import androidx.lifecycle.compose.LifecycleResumeEffect
import androidx.lifecycle.compose.collectAsStateWithLifecycle
import androidx.lifecycle.viewmodel.compose.viewModel
import coil.compose.AsyncImage
import coil.request.ImageRequest
import com.cinebase.core.model.CatalogItem
import com.cinebase.core.model.TitleRef
import com.cinebase.core.network.ApiException
import com.cinebase.mobile.LocalApp
import com.cinebase.mobile.mediaKey
import com.cinebase.mobile.ui.Corners
import com.cinebase.mobile.ui.Ghost
import com.cinebase.mobile.ui.LocalBottomBar
import com.cinebase.mobile.ui.LocalCineTheme
import com.cinebase.mobile.ui.LocalSizes
import com.cinebase.mobile.ui.MainButton
import com.cinebase.mobile.ui.Message
import com.cinebase.mobile.ui.Motion
import com.cinebase.mobile.ui.Picture
import com.cinebase.mobile.ui.Pictures
import com.cinebase.mobile.ui.PosterCard
import com.cinebase.mobile.ui.PosterRow
import com.cinebase.mobile.ui.ProgressLine
import com.cinebase.mobile.ui.RoundButton
import com.cinebase.mobile.ui.RowHeader
import com.cinebase.mobile.ui.SideButton
import com.cinebase.mobile.ui.Sizes
import com.cinebase.mobile.ui.Tones
import com.cinebase.mobile.ui.friendly
import com.cinebase.mobile.ui.has
import com.cinebase.mobile.ui.minutes
import com.cinebase.mobile.ui.press
import com.cinebase.mobile.ui.rememberTouch

private const val EPISODES = "Episodes"
private const val SIMILAR = "More like this"
private const val DETAILS = "Details"

@Composable
fun TitleScreen(ref: TitleRef) {
    val app = LocalApp.current
    val model = viewModel { TitleModel(app.container, ref) }
    LifecycleResumeEffect(model) { model.shown(); onPauseOrDispose { } }

    val base = MaterialTheme.colorScheme.background
    val page = model.page.data
    val back = remember(base, page?.item?.artColor) { page?.item?.artColor?.let(::color)?.let { lerp(base, it, .13f) } ?: base }
    val list = rememberLazyListState()

    val sizes = LocalSizes.current
    val error = model.page.error
    val state = when { page != null -> Show.PAGE; error is ApiException && error.status == 404 -> Show.GONE; error != null -> Show.FAILED; else -> Show.WAITING }

    Box(Modifier.fillMaxSize().background(base)) {
        // Grey shapes, then the page in the same places: it fades in and nothing jumps
        Crossfade(state, animationSpec = Motion.normal(), label = "page") { show ->
            when (show) {
                Show.PAGE -> if (page != null) Content(ref, model, page, back, list)
                Show.GONE -> Message("This title isn’t here", "It may have been removed, or the link is wrong.", icon = Icons.Rounded.SearchOff, button = "Go back", onClick = app.nav::back)
                Show.FAILED -> Message("This page didn’t load", error?.friendly(), icon = Icons.Rounded.CloudOff, button = "Try again", onClick = model::load)
                Show.WAITING -> Waiting()
            }
        }
        // The bar is there before a logo slides under the back button
        FadingBar(page?.item?.title.orEmpty(), back, list, (sizes.lead - 60.dp).coerceAtLeast(24.dp))
    }
}

internal enum class Show { WAITING, PAGE, GONE, FAILED }

/** The name (or logo) always gets this much room and stands at the bottom of it, so the lines below never move. */
private val NAME = 92.dp
private val Sizes.art: Dp get() = if (isWide) minOf(width * .5f, height * .92f) else minOf(width * .95f, height * .52f)
/** Where the name's room begins. */
private val Sizes.lead: Dp get() = if (isWide) art * .3f else art - NAME

/** What comes with another tab or season fades in where it stands. */
internal fun LazyItemScope.arrive(): Modifier = Modifier.animateItem(fadeInSpec = Motion.normal(), placementSpec = null, fadeOutSpec = null)

/** "#e49335" */
private fun color(hex: String): Color? = runCatching { Color(android.graphics.Color.parseColor(hex)) }.getOrNull()

@Composable
private fun Content(ref: TitleRef, model: TitleModel, page: TitlePage, back: Color, list: LazyListState) {
    val app = LocalApp.current
    val sizes = LocalSizes.current
    val series = page.isSeries && page.seasonList.isNotEmpty()
    val more = page.similar.isNotEmpty() || page.related.isNotEmpty()
    val tabs = remember(series, more) { listOfNotNull(EPISODES.takeIf { series }, SIMILAR.takeIf { more }, DETAILS) }
    var chosen by rememberSaveable { mutableStateOf<String?>(null) }
    val tab = chosen?.takeIf { it in tabs } ?: tabs.first()
    var seasons by rememberSaveable { mutableStateOf(false) }

    LazyColumn(state = list, modifier = Modifier.fillMaxSize().background(back), contentPadding = PaddingValues(bottom = LocalBottomBar.current + 28.dp)) {
        item("top", "top") { Top(ref, model, page, back, list) }
        if (series) {
            // A hundred episodes would bury the rest of the page, so a series gets tabs
            item("tabs", "tabs") { Tabs(tabs, tab) { chosen = it } }
            when (tab) {
                EPISODES -> episodes(ref, model, page) { seasons = true }
                SIMILAR -> {
                    item("related", "row") { PosterRow("Seasons & related", page.related, arrive().padding(top = 8.dp), caption = { it.type }) }
                    if (page.similar.isNotEmpty()) grid(page.similar, sizes.columns, if (page.related.isEmpty()) null else SIMILAR)
                }
                else -> about(page)
            }
        } else {
            about(page, withDetails = false)
            item("related", "row") { PosterRow("Seasons & related", page.related, Modifier.padding(top = ABOVE), caption = { it.type }) }
            item("similar", "row") { PosterRow(SIMILAR, page.similar, Modifier.padding(top = ABOVE)) }
            item("details", "details") { Details(page, arrive()) }
        }
    }
    if (seasons) SeasonSheet(page, model.season, onClose = { seasons = false }) { model.pick(it) }
}

private fun LazyListScope.about(page: TitlePage, withDetails: Boolean = true) {
    if (page.cast.isNotEmpty()) item("cast", "cast") { CastRow(page.castTitle ?: "Cast", page.cast, arrive()) }
    if (page.facts.videos.isNotEmpty()) item("videos", "videos") { VideosRow(page.facts.videos, arrive()) }
    if (withDetails) item("details", "details") { Details(page, arrive()) }
}

private fun LazyListScope.grid(items: List<CatalogItem>, columns: Int, title: String?) {
    if (title != null) item("gridTitle") { RowHeader(title, arrive().padding(top = ABOVE)) }
    itemsIndexed(items.chunked(columns), key = { i, _ -> "grid$i" }, contentType = { _, _ -> "grid" }) { i, row ->
        val sizes = LocalSizes.current
        val w = (sizes.width - sizes.margin * 2 - sizes.gap * (columns - 1)) / columns
        Row(arrive().padding(start = sizes.margin, end = sizes.margin, top = if (i == 0) (if (title == null) 14.dp else 0.dp) else sizes.gap), horizontalArrangement = Arrangement.spacedBy(sizes.gap)) {
            row.forEach { PosterCard(it, width = w) }
        }
    }
}

// ---------------------------------------------------------------- TOP

@Composable
private fun Top(ref: TitleRef, model: TitleModel, page: TitlePage, back: Color, list: LazyListState) {
    val sizes = LocalSizes.current
    val item = page.item
    Box(Modifier.fillMaxWidth()) {
        Box(Modifier.fillMaxWidth().height(sizes.art).clipToBounds()) {
            // AniList's banners are flat strips: on a tall phone the poster is the sharper picture
            val strip = item.backdropUrl?.contains("/anime/banner/") == true && !sizes.isWide
            val wide = item.backdropUrl?.takeUnless { strip }
            Picture(
                if (wide != null) Pictures.hero(wide) else Pictures.bigPoster(item.cleanPosterUrl ?: item.posterLarge ?: item.posterUrl ?: item.backdropUrl), null,
                Modifier.fillMaxSize().graphicsLayer { if (list.firstVisibleItemIndex == 0) translationY = list.firstVisibleItemScrollOffset * .35f },
                align = if (wide != null) Alignment.Center else Alignment.TopCenter, ghost = false,
            )
            Box(Modifier.fillMaxSize().shade(back, sizes.isWide))
        }
        Column(
            Modifier.padding(top = sizes.lead).padding(horizontal = sizes.margin).then(if (sizes.isWide) Modifier.widthIn(max = 560.dp) else Modifier.fillMaxWidth()),
            verticalArrangement = Arrangement.spacedBy(12.dp),
        ) {
            Box(Modifier.heightIn(min = NAME), contentAlignment = Alignment.BottomStart) { Name(item) }
            if (page.rank != null) Rank(page)
            Facts(page)
            Play(ref, model)
            Actions(ref, model.card, page)
            Story(page)
        }
    }
}

/** Dark at the top for the clock and the back button, then in soft steps into the page: no edge anywhere. */
private fun Modifier.shade(back: Color, wide: Boolean) = drawWithCache {
    val top = Brush.verticalGradient(0f to Color.Black.copy(alpha = .5f), .12f to Color.Black.copy(alpha = .26f), .28f to Color.Transparent)
    val bottom = Brush.verticalGradient(
        .34f to back.copy(alpha = 0f), .48f to back.copy(alpha = .16f), .62f to back.copy(alpha = .46f), .76f to back.copy(alpha = .78f), .88f to back.copy(alpha = .95f), .98f to back,
    )
    val side = if (wide) Brush.horizontalGradient(0f to back.copy(alpha = .88f), .3f to back.copy(alpha = .62f), .7f to back.copy(alpha = 0f)) else null
    onDrawBehind { drawRect(top); drawRect(bottom); if (side != null) drawRect(side) }
}

@Composable
private fun Name(item: TitleItem) {
    var broken by remember(item.logoUrl) { mutableStateOf(false) }
    if (item.logoUrl.isNullOrBlank() || broken) {
        Text(item.title, Modifier.semantics { heading() }, style = MaterialTheme.typography.headlineLarge, color = Color.White, maxLines = 4, overflow = TextOverflow.Ellipsis)
    } else {
        val context = LocalContext.current
        val request = remember(item.logoUrl) { ImageRequest.Builder(context).data(Pictures.logo(item.logoUrl)).crossfade(Motion.NORMAL).build() }
        AsyncImage(
            request, item.title, Modifier.widthIn(max = 260.dp).fillMaxWidth().height(84.dp).semantics { heading() },
            onError = { broken = true }, contentScale = ContentScale.Fit, alignment = Alignment.BottomStart,
        )
    }
}

@Composable
private fun Rank(page: TitlePage) {
    val theme = LocalCineTheme.current
    Row(verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(8.dp)) {
        Text("TOP 10", Modifier.background(theme.accent, RoundedCornerShape(4.dp)).padding(horizontal = 6.dp, vertical = 2.dp), style = MaterialTheme.typography.labelSmall, fontWeight = FontWeight.SemiBold, color = theme.ink)
        Text("#${page.rank} in ${if (page.isAnime) "Anime" else if (page.isSeries) "Shows" else "Movies"} today", style = MaterialTheme.typography.titleSmall, color = Color.White)
    }
}

/** "★ 8.5  2011  [TV-MA]  3 seasons  Drama". They wrap on a small phone with large letters. */
@OptIn(ExperimentalLayoutApi::class)
@Composable
private fun Facts(page: TitlePage) {
    val rating = page.item.rating?.takeIf { it > 0 }
    val facts = remember(page) { headFacts(page) + listOfNotNull(page.facts.genres.firstOrNull { !it.name.isNullOrBlank() }?.name) }
    if (rating == null && facts.isEmpty()) return
    val style = MaterialTheme.typography.titleSmall
    FlowRow(horizontalArrangement = Arrangement.spacedBy(12.dp), verticalArrangement = Arrangement.spacedBy(4.dp)) {
        if (rating != null) Text("★ " + String.format(java.util.Locale.US, "%.1f", rating), Modifier.align(Alignment.CenterVertically), style = style, color = Tones.Star)
        facts.forEach {
            if (it == page.facts.certificate) Text(
                it, Modifier.align(Alignment.CenterVertically).border(1.dp, Tones.Dim, RoundedCornerShape(4.dp)).padding(horizontal = 6.dp, vertical = 1.dp),
                style = MaterialTheme.typography.labelMedium, fontWeight = FontWeight.SemiBold, color = Color.White,
            )
            else Text(it, Modifier.align(Alignment.CenterVertically), style = style, color = Color.White)
        }
    }
}

@Composable
private fun ColumnScope.Play(ref: TitleRef, model: TitleModel) {
    val app = LocalApp.current
    val at = model.progress
    MainButton(at?.label ?: "Play", { app.nav.play(ref) }, if (LocalSizes.current.isWide) Modifier.widthIn(min = 220.dp) else Modifier.fillMaxWidth())
    val f = at?.fraction
    if (f != null) Row(Modifier.widthIn(max = 420.dp), verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(12.dp)) {
        ProgressLine(f, Modifier.weight(1f))
        at.minutesLeft?.let { Text("${minutes(it)} left", style = MaterialTheme.typography.labelMedium, color = Tones.Muted) }
    }
}

@Composable
private fun Actions(ref: TitleRef, card: CatalogItem, page: TitlePage) {
    val app = LocalApp.current
    val context = LocalContext.current
    val ids by app.container.library.watchlistIds.collectAsStateWithLifecycle()
    val saved = ids.has(card.mediaKey)
    Row(Modifier.widthIn(max = 420.dp).fillMaxWidth()) {
        Action(if (saved) Icons.Rounded.Check else Icons.Rounded.Add, "My List", if (saved) "Remove from My List" else "Add to My List", if (saved) LocalCineTheme.current.accent else Color.White) { app.toggleSaved(card) }
        page.trailer?.let { key -> Action(Icons.Rounded.SmartDisplay, "Trailer", "Play the trailer on YouTube") { openVideo(context, key) { app.say(it) } } }
        Action(Icons.AutoMirrored.Rounded.PlaylistAdd, "Add to list", "Add to one of your lists") { app.addToListFor = card }
        Action(Icons.Rounded.Share, "Share", "Share") { app.share(context, card.name, ref.href) }
    }
}

@Composable
private fun RowScope.Action(icon: ImageVector, text: String, label: String, tint: Color = Color.White, onClick: () -> Unit) {
    val touch = rememberTouch()
    Column(
        Modifier.weight(1f).press(touch).heightIn(min = 60.dp).clip(RoundedCornerShape(Corners.Small)).clickable(touch, ripple(), role = Role.Button, onClick = onClick).speak(label, onClick).padding(vertical = 8.dp, horizontal = 2.dp),
        Arrangement.spacedBy(6.dp), Alignment.CenterHorizontally,
    ) {
        AnimatedContent(icon to tint, transitionSpec = { (fadeIn(Motion.quick()) + scaleIn(Motion.quick(), .6f)) togetherWith fadeOut(Motion.quick()) }, label = "icon") { (i, t) -> Icon(i, null, tint = t, modifier = Modifier.size(26.dp)) }
        Text(text, style = MaterialTheme.typography.labelMedium, color = Tones.Muted, textAlign = TextAlign.Center, maxLines = 2)
    }
}

/** TalkBack reads what the button does instead of its short caption. */
private fun Modifier.speak(label: String, run: () -> Unit) = clearAndSetSemantics {
    contentDescription = label
    role = Role.Button
    onClick(null) { run(); true }
}

fun openVideo(context: Context, key: String, say: (String) -> Unit) {
    try {
        context.startActivity(Intent(Intent.ACTION_VIEW, Uri.parse("https://www.youtube.com/watch?v=${Uri.encode(key)}")))
    } catch (_: ActivityNotFoundException) {
        say("There is no app to open YouTube with.")
    }
}

@Composable
private fun Story(page: TitlePage) {
    val app = LocalApp.current
    page.item.synopsis?.let(::plainText)?.ifBlank { null }?.let { Expandable(it, 4) }
    page.animeHref?.let { href -> SideButton("Watch as anime", { app.nav.href(href) }, icon = Icons.Rounded.Animation) }
}

/** A long text that opens when it is tapped. Short ones are just text. */
@Composable
fun Expandable(text: String, lines: Int, modifier: Modifier = Modifier) {
    var open by rememberSaveable(text) { mutableStateOf(false) }
    // Kept, or the page would grow by a line each time this comes back into view
    var long by rememberSaveable(text) { mutableStateOf(false) }
    var tapped by remember { mutableStateOf(false) }
    // Closed it is one paragraph, or the last line could be an empty one with "…"
    val flat = remember(text) { text.replace(Regex("\\n+"), " ") }
    Column(
        modifier.fillMaxWidth().clip(RoundedCornerShape(Corners.Small))
            .then(if (long || open) Modifier.clickable(onClickLabel = if (open) "Read less" else "Read more") { tapped = true; open = !open } else Modifier)
            .animateContentSize(if (tapped) Motion.normal() else snap()),
    ) {
        Text(
            if (open) text else flat, style = MaterialTheme.typography.bodyMedium, color = Tones.Muted, maxLines = if (open) Int.MAX_VALUE else lines, overflow = TextOverflow.Ellipsis,
            onTextLayout = { if (!open) long = it.hasVisualOverflow },
        )
        if (long || open) Text(if (open) "Read less" else "Read more", Modifier.padding(vertical = 4.dp), style = MaterialTheme.typography.titleSmall, color = Color.White)
    }
}

// ---------------------------------------------------------------- BARS

@Composable
private fun Tabs(names: List<String>, now: String, pick: (String) -> Unit) {
    val accent = LocalCineTheme.current.accent
    val margin = LocalSizes.current.margin
    // Left edge and width of every tab; the line under them glides from one to the next
    val spots = remember(names) { mutableStateListOf(*Array(names.size) { Offset.Zero }) }
    val at = animateFloatAsState(names.indexOf(now).toFloat(), Motion.normal(), label = "tab")
    Box(Modifier.fillMaxWidth().padding(top = 12.dp)) {
        Box(Modifier.align(Alignment.BottomCenter).fillMaxWidth().height(1.dp).background(Tones.Line))
        Row(
            Modifier.horizontalScroll(rememberScrollState()).padding(horizontal = margin - 8.dp).drawBehind {
                val i = at.value.toInt().coerceIn(spots.indices)
                val spot = lerp(spots[i], spots[(i + 1).coerceAtMost(spots.lastIndex)], at.value - i)
                val inset = 8.dp.toPx(); val line = 3.dp.toPx()
                if (spot.y > inset * 2) drawRoundRect(accent, Offset(spot.x + inset, size.height - line), Size(spot.y - inset * 2, line), CornerRadius(line / 2))
            },
            horizontalArrangement = Arrangement.spacedBy(8.dp),
        ) {
            names.forEachIndexed { i, name ->
                val on = name == now
                val ink by animateColorAsState(if (on) Color.White else Tones.Muted, Motion.quick(), label = "ink")
                Box(
                    Modifier.onPlaced { spots[i] = Offset(it.positionInParent().x, it.size.width.toFloat()) }.heightIn(min = 48.dp)
                        .clip(RoundedCornerShape(Corners.Small)).selectable(on, role = Role.Tab) { pick(name) }.padding(horizontal = 8.dp, vertical = 8.dp),
                    contentAlignment = Alignment.Center,
                ) { Text(name, style = MaterialTheme.typography.titleSmall, color = ink, maxLines = 1) }
            }
        }
    }
}

/** The back button over the artwork. The bar behind it and the name come as the name reaches it, [after] that much scrolling. */
@Composable
internal fun FadingBar(title: String, back: Color, list: LazyListState, after: Dp, disc: Boolean = true) {
    val nav = LocalApp.current.nav
    val limit = with(LocalDensity.current) { after.roundToPx() }
    val solid by remember(list, limit) { derivedStateOf { list.firstVisibleItemIndex > 0 || list.firstVisibleItemScrollOffset > limit } }
    val shown = animateFloatAsState(if (solid) 1f else 0f, Motion.normal(), label = "bar")
    Box(Modifier.fillMaxWidth().drawBehind { drawRect(back, alpha = shown.value) }) {
        Row(
            Modifier.fillMaxWidth().statusBarsPadding().windowInsetsPadding(WindowInsets.displayCutout.only(WindowInsetsSides.Horizontal)).padding(horizontal = 8.dp, vertical = 6.dp),
            verticalAlignment = Alignment.CenterVertically,
        ) {
            RoundButton(Icons.AutoMirrored.Rounded.ArrowBack, "Back", nav::back, Modifier.drawBehind { if (disc) drawCircle(Color.Black, alpha = .38f * (1f - shown.value)) }, back = Color.Transparent)
            // As wide on the right as the button on the left: the name is in the middle, as on every other page
            Text(
                title, Modifier.weight(1f).padding(start = 10.dp, end = 58.dp).graphicsLayer { alpha = shown.value }.then(if (solid) Modifier else Modifier.clearAndSetSemantics { }),
                style = MaterialTheme.typography.titleMedium, color = Color.White, textAlign = TextAlign.Center, maxLines = 1, overflow = TextOverflow.Ellipsis,
            )
        }
    }
}

/** Grey shapes exactly where the page will have its name, facts, buttons and text. */
@Composable
private fun Waiting() {
    val sizes = LocalSizes.current
    val base = MaterialTheme.colorScheme.background
    val grey = LocalCineTheme.current.surface
    Box(Modifier.fillMaxSize().clipToBounds().semantics { contentDescription = "Loading" }) {
        Box(Modifier.fillMaxWidth().height(sizes.art).background(remember(base, grey) { Brush.verticalGradient(.3f to grey, 1f to base) }))
        Column(Modifier.padding(top = sizes.lead).padding(horizontal = sizes.margin).then(if (sizes.isWide) Modifier.widthIn(max = 560.dp) else Modifier.fillMaxWidth()), Arrangement.spacedBy(12.dp)) {
            Box(Modifier.height(NAME), Alignment.BottomStart) { Ghost(Modifier.size(220.dp, 34.dp)) }
            Ghost(Modifier.size(190.dp, 20.dp))
            Ghost((if (sizes.isWide) Modifier.width(220.dp) else Modifier.fillMaxWidth()).height(48.dp), CircleShape)
            Row(Modifier.widthIn(max = 420.dp).fillMaxWidth().height(64.dp), verticalAlignment = Alignment.CenterVertically) {
                repeat(4) { Box(Modifier.weight(1f), Alignment.Center) { Ghost(Modifier.size(44.dp)) } }
            }
            Column(verticalArrangement = Arrangement.spacedBy(8.dp)) { repeat(3) { Ghost(Modifier.fillMaxWidth(if (it == 2) .6f else 1f).height(12.dp), RoundedCornerShape(4.dp)) } }
        }
    }
}
