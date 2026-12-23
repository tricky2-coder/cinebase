package com.cinebase.mobile.title

import android.content.ActivityNotFoundException
import android.content.Context
import android.content.Intent
import android.net.Uri
import androidx.compose.animation.animateContentSize
import androidx.compose.animation.core.animateFloatAsState
import androidx.compose.foundation.background
import androidx.compose.foundation.clickable
import androidx.compose.foundation.horizontalScroll
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.ColumnScope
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
import androidx.compose.foundation.lazy.LazyListScope
import androidx.compose.foundation.lazy.LazyListState
import androidx.compose.foundation.lazy.itemsIndexed
import androidx.compose.foundation.lazy.rememberLazyListState
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.selection.selectable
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
import androidx.compose.runtime.Composable
import androidx.compose.runtime.derivedStateOf
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.saveable.rememberSaveable
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.draw.clipToBounds
import androidx.compose.ui.draw.drawBehind
import androidx.compose.ui.graphics.Brush
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.graphics.graphicsLayer
import androidx.compose.ui.graphics.lerp
import androidx.compose.ui.graphics.vector.ImageVector
import androidx.compose.ui.layout.ContentScale
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.semantics.Role
import androidx.compose.ui.semantics.clearAndSetSemantics
import androidx.compose.ui.semantics.contentDescription
import androidx.compose.ui.semantics.heading
import androidx.compose.ui.semantics.onClick
import androidx.compose.ui.semantics.role
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.text.SpanStyle
import androidx.compose.ui.text.buildAnnotatedString
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.style.TextAlign
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.text.withStyle
import androidx.compose.ui.unit.dp
import androidx.lifecycle.compose.LifecycleResumeEffect
import androidx.lifecycle.compose.collectAsStateWithLifecycle
import androidx.lifecycle.viewmodel.compose.viewModel
import com.cinebase.core.model.CatalogItem
import com.cinebase.core.model.TitleRef
import com.cinebase.core.network.ApiException
import com.cinebase.mobile.LocalApp
import com.cinebase.mobile.mediaKey
import com.cinebase.mobile.ui.Ghost
import com.cinebase.mobile.ui.GhostRow
import com.cinebase.mobile.ui.LocalBottomBar
import com.cinebase.mobile.ui.LocalCineTheme
import com.cinebase.mobile.ui.LocalSizes
import com.cinebase.mobile.ui.MainButton
import com.cinebase.mobile.ui.Message
import com.cinebase.mobile.ui.Picture
import com.cinebase.mobile.ui.Pictures
import com.cinebase.mobile.ui.PosterCard
import com.cinebase.mobile.ui.PosterRow
import com.cinebase.mobile.ui.ProgressLine
import com.cinebase.mobile.ui.RoundButton
import com.cinebase.mobile.ui.RowHeader
import com.cinebase.mobile.ui.SideButton
import com.cinebase.mobile.ui.Tones
import com.cinebase.mobile.ui.friendly
import com.cinebase.mobile.ui.has
import com.cinebase.mobile.ui.minutes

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

    Box(Modifier.fillMaxSize().background(back)) {
        val error = model.page.error
        when {
            page != null -> Content(ref, model, page, back, list)
            error is ApiException && error.status == 404 ->
                Message("This title isn’t here", "It may have been removed, or the link is wrong.", icon = Icons.Rounded.SearchOff, button = "Go back", onClick = app.nav::back)
            error != null -> Message("This page didn’t load", error.friendly(), icon = Icons.Rounded.CloudOff, button = "Try again", onClick = model::load)
            else -> Waiting()
        }
        FadingBar(page?.item?.title.orEmpty(), back, list)
    }
}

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

    LazyColumn(state = list, modifier = Modifier.fillMaxSize(), contentPadding = PaddingValues(bottom = LocalBottomBar.current + 28.dp)) {
        item("top", "top") { Top(ref, model, page, back, list) }
        if (series) {
            // A hundred episodes would bury the rest of the page, so a series gets tabs
            item("tabs", "tabs") { Tabs(tabs, tab) { chosen = it } }
            when (tab) {
                EPISODES -> episodes(ref, model, page) { seasons = true }
                SIMILAR -> {
                    item("related", "row") { PosterRow("Seasons & related", page.related, Modifier.padding(top = 6.dp), caption = { it.type }) }
                    if (page.similar.isNotEmpty()) grid(page.similar, sizes.columns, if (page.related.isEmpty()) null else SIMILAR)
                }
                else -> about(page)
            }
        } else {
            about(page, withDetails = false)
            item("related", "row") { PosterRow("Seasons & related", page.related, Modifier.padding(top = 10.dp), caption = { it.type }) }
            item("similar", "row") { PosterRow(SIMILAR, page.similar, Modifier.padding(top = 10.dp)) }
            item("details", "details") { Details(page) }
        }
    }
    if (seasons) SeasonSheet(page, model.season, onClose = { seasons = false }) { model.pick(it); seasons = false }
}

private fun LazyListScope.about(page: TitlePage, withDetails: Boolean = true) {
    if (page.cast.isNotEmpty()) item("cast", "cast") { CastRow(page.castTitle ?: "Cast", page.cast) }
    if (page.facts.videos.isNotEmpty()) item("videos", "videos") { VideosRow(page.facts.videos) }
    if (withDetails) item("details", "details") { Details(page) }
}

private fun LazyListScope.grid(items: List<CatalogItem>, columns: Int, title: String?) {
    if (title != null) item("gridTitle") { RowHeader(title, Modifier.padding(top = 10.dp)) }
    itemsIndexed(items.chunked(columns), key = { i, _ -> "grid$i" }, contentType = { _, _ -> "grid" }) { i, row ->
        val sizes = LocalSizes.current
        val w = (sizes.width - sizes.margin * 2 - sizes.gap * (columns - 1)) / columns
        Row(Modifier.padding(start = sizes.margin, end = sizes.margin, top = if (i == 0) (if (title == null) 14.dp else 0.dp) else sizes.gap), horizontalArrangement = Arrangement.spacedBy(sizes.gap)) {
            row.forEach { PosterCard(it, width = w) }
        }
    }
}

// ---------------------------------------------------------------- TOP

@Composable
private fun Top(ref: TitleRef, model: TitleModel, page: TitlePage, back: Color, list: LazyListState) {
    val sizes = LocalSizes.current
    val item = page.item
    val height = if (sizes.isWide) minOf(sizes.width * .5f, sizes.height * .92f) else minOf(sizes.width * .95f, sizes.height * .52f)
    Box(Modifier.fillMaxWidth()) {
        Box(Modifier.fillMaxWidth().height(height).clipToBounds()) {
            // AniList's banners are flat strips: on a tall phone the poster is the sharper picture
            val strip = item.backdropUrl?.contains("/anime/banner/") == true && !sizes.isWide
            val wide = item.backdropUrl?.takeUnless { strip }
            Picture(
                if (wide != null) Pictures.hero(wide) else Pictures.bigPoster(item.cleanPosterUrl ?: item.posterLarge ?: item.posterUrl ?: item.backdropUrl), null,
                Modifier.fillMaxSize().graphicsLayer { if (list.firstVisibleItemIndex == 0) translationY = list.firstVisibleItemScrollOffset * .35f },
                align = if (wide != null) Alignment.Center else Alignment.TopCenter, ghost = false,
            )
            Box(Modifier.fillMaxSize().background(Brush.verticalGradient(0f to Color.Black.copy(alpha = .5f), .24f to Color.Transparent)))
            Box(Modifier.fillMaxSize().background(Brush.verticalGradient(.4f to back.copy(alpha = 0f), .8f to back.copy(alpha = .8f), 1f to back)))
            if (sizes.isWide) Box(Modifier.fillMaxSize().background(Brush.horizontalGradient(0f to back.copy(alpha = .85f), .65f to back.copy(alpha = 0f))))
        }
        val lead = if (sizes.isWide) height * .3f else height - 92.dp
        Column(
            Modifier.padding(top = lead).padding(horizontal = sizes.margin).then(if (sizes.isWide) Modifier.widthIn(max = 560.dp) else Modifier.fillMaxWidth()),
            verticalArrangement = Arrangement.spacedBy(12.dp),
        ) {
            Box(Modifier.heightIn(min = 92.dp), contentAlignment = Alignment.BottomStart) { Name(item) }
            if (page.rank != null) Rank(page)
            Facts(item.rating, headFacts(page))
            Play(ref, model)
            Actions(ref, model.card, page)
            Story(page)
        }
    }
}

@Composable
private fun Name(item: TitleItem) {
    var broken by remember(item.logoUrl) { mutableStateOf(false) }
    if (item.logoUrl.isNullOrBlank() || broken) {
        Text(item.title, Modifier.semantics { heading() }, style = MaterialTheme.typography.headlineLarge, color = Color.White, maxLines = 4, overflow = TextOverflow.Ellipsis)
    } else {
        coil.compose.AsyncImage(
            Pictures.logo(item.logoUrl), item.title, Modifier.widthIn(max = 260.dp).fillMaxWidth().height(84.dp).semantics { heading() },
            onError = { broken = true }, contentScale = ContentScale.Fit, alignment = Alignment.BottomStart,
        )
    }
}

@Composable
private fun Rank(page: TitlePage) {
    val theme = LocalCineTheme.current
    Row(verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(8.dp)) {
        Text("TOP 10", Modifier.background(theme.accent, RoundedCornerShape(4.dp)).padding(horizontal = 6.dp, vertical = 2.dp), style = MaterialTheme.typography.labelSmall, fontWeight = FontWeight.Black, color = theme.ink)
        Text("#${page.rank} in ${if (page.isAnime) "Anime" else if (page.isSeries) "Shows" else "Movies"} today", style = MaterialTheme.typography.titleSmall, color = Color.White)
    }
}

/** One text, so it wraps on a small phone with large letters. */
@Composable
private fun Facts(rating: Double?, facts: List<String>) {
    val text = remember(rating, facts) {
        buildAnnotatedString {
            if (rating != null && rating > 0) withStyle(SpanStyle(Tones.Star)) { append("★ " + String.format(java.util.Locale.US, "%.1f", rating)) }
            facts.forEach { if (length > 0) withStyle(SpanStyle(Tones.Dim)) { append("  •  ") }; append(it.replace(' ', '\u00A0')) }
        }
    }
    if (text.isNotEmpty()) Text(text, style = MaterialTheme.typography.titleSmall, color = Color.White.copy(alpha = .86f))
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
        Action(if (saved) Icons.Rounded.Check else Icons.Rounded.Add, "My List", if (saved) "Remove from My List" else "Add to My List") { app.toggleSaved(card) }
        page.trailer?.let { key -> Action(Icons.Rounded.SmartDisplay, "Trailer", "Play the trailer on YouTube") { openVideo(context, key) { app.say(it) } } }
        Action(Icons.AutoMirrored.Rounded.PlaylistAdd, "Add to list", "Add to one of your lists") { app.addToListFor = card }
        Action(Icons.Rounded.Share, "Share", "Share") { app.share(context, card.name, ref.href) }
    }
}

@Composable
private fun RowScope.Action(icon: ImageVector, text: String, label: String, onClick: () -> Unit) {
    Column(
        Modifier.weight(1f).heightIn(min = 60.dp).clip(RoundedCornerShape(10.dp)).clickable(role = Role.Button, onClick = onClick).speak(label, onClick).padding(vertical = 8.dp, horizontal = 2.dp),
        Arrangement.spacedBy(5.dp), Alignment.CenterHorizontally,
    ) {
        Icon(icon, null, tint = Color.White, modifier = Modifier.size(26.dp))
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
    page.animeHref?.let { href -> SideButton("Watch the anime version", { app.nav.href(href) }, icon = Icons.Rounded.Animation) }
}

/** A long text that opens when it is tapped. Short ones are just text. */
@Composable
fun Expandable(text: String, lines: Int, modifier: Modifier = Modifier) {
    var open by rememberSaveable(text) { mutableStateOf(false) }
    var long by remember(text) { mutableStateOf(false) }
    // Closed it is one paragraph, or the last line could be an empty one with "…"
    val flat = remember(text) { text.replace(Regex("\\n+"), " ") }
    Column(
        modifier.fillMaxWidth().clip(RoundedCornerShape(8.dp))
            .then(if (long || open) Modifier.clickable(onClickLabel = if (open) "Read less" else "Read more") { open = !open } else Modifier).animateContentSize(),
    ) {
        Text(
            if (open) text else flat, style = MaterialTheme.typography.bodyMedium, color = Color.White.copy(alpha = .84f), maxLines = if (open) Int.MAX_VALUE else lines, overflow = TextOverflow.Ellipsis,
            onTextLayout = { if (!open) long = it.hasVisualOverflow || flat != text },
        )
        if (long || open) Text(if (open) "Less" else "More", Modifier.padding(top = 4.dp, bottom = 4.dp), style = MaterialTheme.typography.titleSmall, color = Tones.Muted)
    }
}

// ---------------------------------------------------------------- BARS

@Composable
private fun Tabs(names: List<String>, now: String, pick: (String) -> Unit) {
    val accent = LocalCineTheme.current.accent
    val margin = LocalSizes.current.margin
    Box(Modifier.fillMaxWidth().padding(top = 10.dp)) {
        Box(Modifier.align(Alignment.BottomCenter).fillMaxWidth().height(1.dp).background(Tones.Line))
        Row(Modifier.horizontalScroll(rememberScrollState()).padding(horizontal = margin - 8.dp), horizontalArrangement = Arrangement.spacedBy(8.dp)) {
            names.forEach { name ->
                val on = name == now
                Box(
                    Modifier.heightIn(min = 48.dp).selectable(on, role = Role.Tab) { pick(name) }
                        .drawBehind { if (on) drawRect(accent, topLeft = androidx.compose.ui.geometry.Offset(8.dp.toPx(), size.height - 3.dp.toPx()), size = androidx.compose.ui.geometry.Size(size.width - 16.dp.toPx(), 3.dp.toPx())) }
                        .padding(horizontal = 8.dp, vertical = 8.dp),
                    contentAlignment = Alignment.Center,
                ) { Text(name, style = MaterialTheme.typography.titleSmall, color = if (on) Color.White else Tones.Muted, maxLines = 1) }
            }
        }
    }
}

/** The back button over the artwork. The bar behind it and the name come once the name has scrolled away. */
@Composable
internal fun FadingBar(title: String, back: Color, list: LazyListState) {
    val nav = LocalApp.current.nav
    val sizes = LocalSizes.current
    val limit = with(androidx.compose.ui.platform.LocalDensity.current) { (minOf(sizes.width, sizes.height) * .62f).roundToPx() }
    val solid by remember(limit) { derivedStateOf { list.firstVisibleItemIndex > 0 || list.firstVisibleItemScrollOffset > limit } }
    val shown = animateFloatAsState(if (solid) 1f else 0f, label = "bar")
    Box(Modifier.fillMaxWidth().drawBehind { drawRect(back, alpha = shown.value) }) {
        Row(
            Modifier.fillMaxWidth().statusBarsPadding().windowInsetsPadding(WindowInsets.displayCutout.only(WindowInsetsSides.Horizontal)).padding(horizontal = 8.dp, vertical = 6.dp),
            verticalAlignment = Alignment.CenterVertically,
        ) {
            RoundButton(Icons.AutoMirrored.Rounded.ArrowBack, "Back", nav::back, back = if (solid) Color.Transparent else Color.Black.copy(alpha = .38f))
            Text(
                title, Modifier.weight(1f).padding(horizontal = 10.dp).graphicsLayer { alpha = shown.value }.then(if (solid) Modifier else Modifier.clearAndSetSemantics { }),
                style = MaterialTheme.typography.titleMedium, color = Color.White, maxLines = 1, overflow = TextOverflow.Ellipsis,
            )
        }
    }
}

@Composable
private fun Waiting() {
    val sizes = LocalSizes.current
    Column(Modifier.fillMaxSize().clipToBounds().semantics { contentDescription = "Loading" }, verticalArrangement = Arrangement.spacedBy(14.dp)) {
        Ghost(Modifier.fillMaxWidth().height(if (sizes.isWide) sizes.height * .5f else minOf(sizes.width * .95f, sizes.height * .52f)), RoundedCornerShape(0.dp))
        Ghost(Modifier.padding(horizontal = sizes.margin).width(180.dp).height(18.dp))
        Ghost(Modifier.padding(horizontal = sizes.margin).then(if (sizes.isWide) Modifier.width(220.dp) else Modifier.fillMaxWidth()).height(48.dp), RoundedCornerShape(24.dp))
        GhostRow()
    }
}
