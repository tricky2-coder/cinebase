package com.cinebase.mobile.ui

import androidx.compose.animation.AnimatedContent
import androidx.compose.animation.animateColorAsState
import androidx.compose.animation.core.animateFloatAsState
import androidx.compose.animation.core.spring
import androidx.compose.animation.core.tween
import androidx.compose.animation.fadeIn
import androidx.compose.animation.fadeOut
import androidx.compose.animation.scaleIn
import androidx.compose.animation.togetherWith
import androidx.compose.foundation.ExperimentalFoundationApi
import androidx.compose.foundation.background
import androidx.compose.foundation.clickable
import androidx.compose.foundation.combinedClickable
import androidx.compose.foundation.gestures.FlingBehavior
import androidx.compose.foundation.gestures.snapping.SnapPosition
import androidx.compose.foundation.gestures.snapping.rememberSnapFlingBehavior
import androidx.compose.foundation.interaction.InteractionSource
import androidx.compose.foundation.interaction.MutableInteractionSource
import androidx.compose.foundation.interaction.collectIsPressedAsState
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.PaddingValues
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.RowScope
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.aspectRatio
import androidx.compose.foundation.layout.defaultMinSize
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.layout.width
import androidx.compose.foundation.lazy.LazyListState
import androidx.compose.foundation.lazy.LazyRow
import androidx.compose.foundation.lazy.itemsIndexed
import androidx.compose.foundation.lazy.rememberLazyListState
import androidx.compose.foundation.selection.selectable
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.automirrored.rounded.ArrowBack
import androidx.compose.material.icons.automirrored.rounded.KeyboardArrowRight
import androidx.compose.material.icons.rounded.PlayArrow
import androidx.compose.material3.CenterAlignedTopAppBar
import androidx.compose.material3.CircularProgressIndicator
import androidx.compose.material3.Icon
import androidx.compose.material3.IconButton
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.Text
import androidx.compose.material3.TopAppBarDefaults
import androidx.compose.material3.ripple
import androidx.compose.runtime.Composable
import androidx.compose.runtime.getValue
import androidx.compose.runtime.remember
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.graphics.Brush
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.graphics.Shape
import androidx.compose.ui.graphics.drawscope.Stroke
import androidx.compose.ui.graphics.graphicsLayer
import androidx.compose.ui.graphics.painter.ColorPainter
import androidx.compose.ui.graphics.vector.ImageVector
import androidx.compose.ui.hapticfeedback.HapticFeedbackType
import androidx.compose.ui.layout.ContentScale
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.platform.LocalDensity
import androidx.compose.ui.platform.LocalHapticFeedback
import androidx.compose.ui.semantics.Role
import androidx.compose.ui.semantics.contentDescription
import androidx.compose.ui.semantics.heading
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.text.TextStyle
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.style.TextAlign
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.Dp
import androidx.compose.ui.unit.dp
import coil.compose.AsyncImage
import coil.request.ImageRequest
import com.cinebase.core.model.CatalogItem
import com.cinebase.core.model.MediaKey
import com.cinebase.core.network.ApiException
import com.cinebase.mobile.LocalApp

// ---------------------------------------------------------------- PICTURES

/** TMDB addresses in the size that is really shown. */
object Pictures {
    private val TMDB = Regex("(image\\.tmdb\\.org/t/p/)(w\\d+|h\\d+|original)/")
    private fun size(url: String?, size: String) = url?.takeIf { it.isNotBlank() }?.replace(TMDB) { "${it.groupValues[1]}$size/" }
    fun poster(url: String?) = size(url, "w342")
    fun bigPoster(url: String?) = size(url, "w780")
    fun wide(url: String?) = size(url, "w780")
    fun hero(url: String?) = size(url, "w1280")
    fun still(url: String?) = size(url, "w300")
    fun face(url: String?) = size(url, "w185")
    fun logo(url: String?) = size(url, "w500")
}

/** A picture from the web. Grey until it is there; give it a size and a clip. */
@Composable
fun Picture(url: String?, description: String?, modifier: Modifier = Modifier, scale: ContentScale = ContentScale.Crop, align: Alignment = Alignment.Center, ghost: Boolean = true) {
    val context = LocalContext.current
    val request = remember(url) { ImageRequest.Builder(context).data(url).crossfade(180).build() }
    val grey = LocalCineTheme.current.surface
    val blank = remember(grey, ghost) { if (ghost) ColorPainter(grey) else null }
    AsyncImage(request, description, modifier, placeholder = blank, error = blank, fallback = blank, contentScale = scale, alignment = align)
}

// ---------------------------------------------------------------- TOUCH

/** Gives way under the finger, like the iPhone app. Drawn in its own layer, so nothing is measured again. */
@Composable
fun Modifier.press(source: InteractionSource, to: Float = .96f): Modifier {
    val pressed by source.collectIsPressedAsState()
    val scale = animateFloatAsState(if (pressed) to else 1f, if (pressed) tween(90) else spring(dampingRatio = .7f, stiffness = 500f), label = "press")
    return graphicsLayer { scaleX = scale.value; scaleY = scale.value }
}

@Composable
fun rememberTouch(): MutableInteractionSource = remember { MutableInteractionSource() }

/** A row of cards comes to rest at the edge of a card. */
@Composable
fun rowRest(state: LazyListState): FlingBehavior = rememberSnapFlingBehavior(state, SnapPosition.Start)

// ---------------------------------------------------------------- BUTTONS

/** The pill for the main action of a page: white, or the theme's colour. */
@Composable
fun MainButton(text: String, onClick: () -> Unit, modifier: Modifier = Modifier, icon: ImageVector? = Icons.Rounded.PlayArrow, enabled: Boolean = true) =
    Pill(text, onClick, modifier, icon, Tones.Main, Tones.OnMain, enabled)

/** The grey pill for everything else. */
@Composable
fun SideButton(text: String, onClick: () -> Unit, modifier: Modifier = Modifier, icon: ImageVector? = null, enabled: Boolean = true) =
    Pill(text, onClick, modifier, icon, Tones.Fill, Color.White, enabled)

@Composable
private fun Pill(text: String, onClick: () -> Unit, modifier: Modifier, icon: ImageVector?, back: Color, ink: Color, enabled: Boolean) {
    val touch = rememberTouch()
    Row(
        modifier.press(touch).defaultMinSize(minHeight = 48.dp).clip(CircleShape).background(if (enabled) back else back.copy(alpha = back.alpha * .4f))
            .clickable(touch, ripple(), enabled, role = Role.Button, onClick = onClick).padding(start = if (icon == null) 22.dp else 16.dp, end = 22.dp, top = 8.dp, bottom = 8.dp),
        horizontalArrangement = Arrangement.spacedBy(6.dp, Alignment.CenterHorizontally), verticalAlignment = Alignment.CenterVertically,
    ) {
        if (icon != null) Icon(icon, null, tint = ink, modifier = Modifier.size(24.dp))
        Text(text, style = MaterialTheme.typography.labelLarge, color = ink, maxLines = 1, overflow = TextOverflow.Ellipsis)
    }
}

@Composable
fun RoundButton(icon: ImageVector, label: String, onClick: () -> Unit, modifier: Modifier = Modifier, size: Dp = 48.dp, back: Color = Tones.Fill, tint: Color = Color.White) {
    val touch = rememberTouch()
    Box(modifier.press(touch, .9f).size(size).clip(CircleShape).background(back).clickable(touch, ripple(), onClickLabel = label, role = Role.Button, onClick = onClick).semantics { contentDescription = label }, contentAlignment = Alignment.Center) {
        // Plus to tick and back: the new one grows in
        AnimatedContent(icon, transitionSpec = { (fadeIn(Motion.quick()) + scaleIn(Motion.quick(), .6f)) togetherWith fadeOut(tween(90)) }, label = "icon") {
            Icon(it, null, tint = tint, modifier = Modifier.size(size * .5f))
        }
    }
}

/** A choice in a row of choices. The chosen one is white. */
@Composable
fun Pick(text: String, chosen: Boolean, onClick: () -> Unit, modifier: Modifier = Modifier, trailing: ImageVector? = null) {
    val touch = rememberTouch()
    val back by animateColorAsState(if (chosen) Tones.Main else Tones.Fill, Motion.quick(), label = "pick")
    // 48 dp to touch, 36 dp to look at
    Box(modifier.press(touch).height(48.dp).clip(CircleShape).selectable(chosen, touch, ripple(), role = Role.Button, onClick = onClick), contentAlignment = Alignment.Center) {
        Row(
            Modifier.height(36.dp).clip(CircleShape).background(back).padding(horizontal = 14.dp),
            verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(4.dp),
        ) {
            val ink = if (chosen) Tones.OnMain else Color.White
            Text(text, style = MaterialTheme.typography.titleSmall, color = ink, maxLines = 1)
            if (trailing != null) Icon(trailing, null, tint = ink, modifier = Modifier.size(18.dp))
        }
    }
}

// ---------------------------------------------------------------- CARDS

/** A poster. Tap: the title's page. Long press: its menu. */
@OptIn(ExperimentalFoundationApi::class)
@Composable
fun PosterCard(item: CatalogItem, modifier: Modifier = Modifier, width: Dp = LocalSizes.current.poster, caption: String? = null, rank: Int? = null, onClick: (() -> Unit)? = null) {
    val app = LocalApp.current
    val haptics = LocalHapticFeedback.current
    val shape = RoundedCornerShape(LocalSizes.current.radius)
    val name = item.name
    val touch = rememberTouch()
    Column(modifier.width(width).press(touch)) {
        Box(
            Modifier.fillMaxWidth().aspectRatio(2f / 3f).clip(shape).background(LocalCineTheme.current.surface)
                .combinedClickable(
                    touch, ripple(),
                    onClick = onClick ?: { app.nav.title(item) },
                    onLongClickLabel = "More",
                    onLongClick = { haptics.performHapticFeedback(HapticFeedbackType.LongPress); app.menuFor = item },
                )
                .semantics { contentDescription = if (rank != null) "Number $rank, $name" else name },
        ) {
            val poster = item.posterUrl ?: item.posterLarge
            if (poster == null) Text(name, Modifier.align(Alignment.Center).padding(8.dp), style = MaterialTheme.typography.labelMedium, color = Tones.Muted, textAlign = TextAlign.Center, maxLines = 5, overflow = TextOverflow.Ellipsis)
            else Picture(Pictures.poster(poster), null, Modifier.fillMaxSize(), ghost = false)
        }
        if (caption != null) Text(caption, Modifier.padding(top = 6.dp), style = MaterialTheme.typography.labelMedium, color = Tones.Muted, maxLines = 1, overflow = TextOverflow.Ellipsis)
    }
}

/** "S2 E5", "Episode 37" or "48m left". */
fun CatalogItem.place(): String {
    val e = episode
    if (e != null && e > 0 && mediaTypeIsSeries()) return if (ref?.source?.path == "anime") "Episode $e" else "S${season ?: 1} E$e"
    val left = (((durationSeconds ?: 0.0) - (progressSeconds ?: 0.0)) / 60).toInt()
    return if (left > 0) "${minutes(left)} left" else "Resume"
}
private fun CatalogItem.mediaTypeIsSeries() = ref?.source?.path != "movie"

fun minutes(m: Int): String = if (m >= 60) (if (m % 60 == 0) "${m / 60}h" else "${m / 60}h ${m % 60}m") else "${m}m"

/** Half watched: a wide picture with how far you got. A tap goes straight on. */
@OptIn(ExperimentalFoundationApi::class)
@Composable
fun WatchingCard(item: CatalogItem, modifier: Modifier = Modifier, width: Dp = LocalSizes.current.wide, onLongClick: (() -> Unit)? = null) {
    val app = LocalApp.current
    val haptics = LocalHapticFeedback.current
    val touch = rememberTouch()
    Column(modifier.width(width).press(touch)) {
        Box(
            Modifier.fillMaxWidth().aspectRatio(16f / 9f).clip(RoundedCornerShape(LocalSizes.current.radius)).background(LocalCineTheme.current.surface)
                .combinedClickable(touch, ripple(), onClick = { app.nav.play(item) }, onLongClickLabel = "More",
                    onLongClick = { haptics.performHapticFeedback(HapticFeedbackType.LongPress); if (onLongClick != null) onLongClick() else app.menuFor = item })
                .semantics { contentDescription = listOfNotNull("Resume ${item.name}", item.place().takeIf { it != "Resume" }).joinToString() },
        ) {
            Picture(Pictures.wide(item.backdropUrl ?: item.posterUrl), null, Modifier.fillMaxSize(), align = if (item.backdropUrl == null) Alignment.TopCenter else Alignment.Center, ghost = false)
            Box(Modifier.fillMaxSize().background(Brush.verticalGradient(.45f to Color.Transparent, 1f to Color.Black.copy(alpha = .75f))))
            Column(Modifier.align(Alignment.BottomStart).padding(10.dp), verticalArrangement = Arrangement.spacedBy(6.dp)) {
                Row(verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(4.dp)) {
                    Icon(Icons.Rounded.PlayArrow, null, tint = Color.White, modifier = Modifier.size(18.dp))
                    Text(item.place(), style = MaterialTheme.typography.labelMedium, color = Color.White, maxLines = 1)
                }
                ProgressLine(item.progressFraction ?: 0f)
            }
        }
        Text(item.name, Modifier.padding(top = 6.dp), style = MaterialTheme.typography.labelMedium, color = Tones.Muted, maxLines = 1, overflow = TextOverflow.Ellipsis)
    }
}

@Composable
fun ProgressLine(value: Float, modifier: Modifier = Modifier) {
    Box(modifier.fillMaxWidth().height(3.dp).clip(CircleShape).background(Color.White.copy(alpha = .3f))) {
        if (value > 0) Box(Modifier.fillMaxWidth(value.coerceIn(.03f, 1f)).height(3.dp).clip(CircleShape).background(LocalCineTheme.current.accent))
    }
}

// ---------------------------------------------------------------- ROWS

/** A row's title. With [onClick] it gets an arrow and opens the whole list. */
@Composable
fun RowHeader(title: String, modifier: Modifier = Modifier, onClick: (() -> Unit)? = null, trailing: (@Composable RowScope.() -> Unit)? = null) {
    val margin = LocalSizes.current.margin
    // Large letters: both would be cut short next to each other
    val below = trailing != null && LocalDensity.current.fontScale > 1.15f
    if (below) Column(modifier) {
        RowHeader(title, onClick = onClick)
        Row(Modifier.padding(horizontal = margin), content = trailing!!)
    } else Row(modifier.fillMaxWidth().defaultMinSize(minHeight = 48.dp).padding(horizontal = margin - 8.dp), verticalAlignment = Alignment.CenterVertically) {
        Row(
            Modifier.weight(1f, fill = false).clip(RoundedCornerShape(8.dp)).then(if (onClick != null) Modifier.clickable(onClick = onClick) else Modifier)
                .defaultMinSize(minHeight = 48.dp).padding(horizontal = 8.dp).semantics(mergeDescendants = true) { heading() },
            verticalAlignment = Alignment.CenterVertically,
        ) {
            Text(title, Modifier.weight(1f, fill = false), style = MaterialTheme.typography.titleLarge, color = Color.White, maxLines = 1, overflow = TextOverflow.Ellipsis)
            if (onClick != null) Icon(Icons.AutoMirrored.Rounded.KeyboardArrowRight, null, tint = Tones.Dim, modifier = Modifier.size(22.dp))
        }
        Spacer(Modifier.weight(.001f))
        trailing?.invoke(this)
    }
}

/** A row of posters under its title. Draws nothing when it is empty. */
@Composable
fun PosterRow(title: String, items: List<CatalogItem>, modifier: Modifier = Modifier, onHeader: (() -> Unit)? = null, trailing: (@Composable RowScope.() -> Unit)? = null, caption: (CatalogItem) -> String? = { null }) {
    if (items.isEmpty()) return
    val sizes = LocalSizes.current
    val state = rememberLazyListState()
    Column(modifier) {
        RowHeader(title, onClick = onHeader, trailing = trailing)
        LazyRow(state = state, flingBehavior = rowRest(state), contentPadding = PaddingValues(horizontal = sizes.margin), horizontalArrangement = Arrangement.spacedBy(sizes.gap)) {
            itemsIndexed(items, key = { i, it -> "${it.key}#$i" }, contentType = { _, _ -> "poster" }) { _, item -> PosterCard(item, caption = caption(item)) }
        }
    }
}

/** Ten posters with their number behind them. */
@Composable
fun TopTenRow(title: String, items: List<CatalogItem>, modifier: Modifier = Modifier) {
    if (items.isEmpty()) return
    val sizes = LocalSizes.current
    val w = sizes.poster * 1.06f
    val number = with(LocalDensity.current) { (w * 1.12f).toSp() }
    val outline = with(LocalDensity.current) { 2.dp.toPx() }
    val style = remember(number, outline) { TextStyle(fontSize = number, lineHeight = number, fontWeight = FontWeight.Black, letterSpacing = number * -.08f, color = Color.White.copy(alpha = .55f), drawStyle = Stroke(outline)) }
    val state = rememberLazyListState()
    Column(modifier) {
        RowHeader(title)
        LazyRow(state = state, flingBehavior = rowRest(state), contentPadding = PaddingValues(horizontal = sizes.margin), horizontalArrangement = Arrangement.spacedBy(6.dp)) {
            itemsIndexed(items.take(10), key = { i, it -> "${it.key}#$i" }) { i, item ->
                val lead = w * if (i == 9) .72f else .4f
                Box(Modifier.width(w + lead).height(w * 1.5f)) {
                    Text("${i + 1}", Modifier.align(Alignment.BottomStart), style = style, softWrap = false, maxLines = 1)
                    PosterCard(item, Modifier.align(Alignment.BottomEnd), width = w, rank = i + 1)
                }
            }
        }
    }
}

// ---------------------------------------------------------------- PAGES

/** The bar on top of every page that is not a tab. Handles the status bar itself. */
@Composable
fun PageBar(title: String, modifier: Modifier = Modifier, solid: Boolean = true, actions: @Composable RowScope.() -> Unit = {}) {
    val nav = LocalApp.current.nav
    CenterAlignedTopAppBar(
        title = { Text(title, style = MaterialTheme.typography.titleMedium, maxLines = 1, overflow = TextOverflow.Ellipsis) },
        navigationIcon = { IconButton(onClick = nav::back) { Icon(Icons.AutoMirrored.Rounded.ArrowBack, "Back") } },
        actions = actions,
        colors = TopAppBarDefaults.centerAlignedTopAppBarColors(containerColor = if (solid) MaterialTheme.colorScheme.background else Color.Transparent),
        modifier = modifier,
    )
}

@Composable
fun Loading(modifier: Modifier = Modifier) {
    Box(modifier.fillMaxSize(), contentAlignment = Alignment.Center) { CircularProgressIndicator(color = Color.White, strokeWidth = 3.dp) }
}

/** Nothing here (yet), or it went wrong: an icon, a sentence and what to do about it. */
@Composable
fun Message(title: String, text: String?, modifier: Modifier = Modifier, icon: ImageVector? = null, button: String? = null, onClick: () -> Unit = {}) {
    Column(modifier.fillMaxSize().padding(32.dp), Arrangement.spacedBy(10.dp, Alignment.CenterVertically), Alignment.CenterHorizontally) {
        if (icon != null) Icon(icon, null, tint = Tones.Dim, modifier = Modifier.size(44.dp))
        Text(title, style = MaterialTheme.typography.titleLarge, color = Color.White, textAlign = TextAlign.Center)
        if (text != null) Text(text, style = MaterialTheme.typography.bodyMedium, color = Tones.Muted, textAlign = TextAlign.Center)
        if (button != null) SideButton(button, onClick, Modifier.padding(top = 8.dp))
    }
}

/** Grey shapes where cards will be. They stand still: a shimmer on every card costs frames. */
@Composable
fun GhostRow(modifier: Modifier = Modifier) {
    val sizes = LocalSizes.current
    val grey = LocalCineTheme.current.surface
    Column(modifier.fillMaxWidth().padding(start = sizes.margin)) {
        Box(Modifier.height(48.dp), contentAlignment = Alignment.CenterStart) { Ghost(Modifier.size(150.dp, 18.dp), RoundedCornerShape(5.dp)) }
        Row(Modifier.width(sizes.width), horizontalArrangement = Arrangement.spacedBy(sizes.gap)) {
            repeat(8) { Box(Modifier.size(sizes.poster, sizes.poster * 1.5f).clip(RoundedCornerShape(sizes.radius)).background(grey)) }
        }
    }
}

@Composable
fun Ghost(modifier: Modifier, shape: Shape = RoundedCornerShape(8.dp)) { Box(modifier.clip(shape).background(LocalCineTheme.current.surface)) }

/** The small facts under a title: "★ 8.2 • 2026 • Action". */
@Composable
fun FactsLine(rating: Double?, facts: List<String>, modifier: Modifier = Modifier) {
    Row(modifier, horizontalArrangement = Arrangement.spacedBy(8.dp), verticalAlignment = Alignment.CenterVertically) {
        val shown = facts.filter { it.isNotBlank() }
        if (rating != null && rating > 0) Text("★ " + String.format(java.util.Locale.US, "%.1f", rating), style = MaterialTheme.typography.titleSmall, color = Tones.Star)
        shown.forEachIndexed { i, f ->
            if (i > 0 || (rating != null && rating > 0)) Text("•", style = MaterialTheme.typography.bodySmall, color = Tones.Dim)
            Text(f, style = MaterialTheme.typography.titleSmall, color = Color.White.copy(alpha = .86f), maxLines = 1, overflow = TextOverflow.Ellipsis)
        }
    }
}

/** A sentence for a failed call. */
fun Throwable.friendly(): String = when {
    this is java.net.UnknownHostException || this is java.net.ConnectException -> "CineBase can’t be reached. Check your connection and try again."
    this is java.net.SocketTimeoutException -> "The server took too long to answer. Please try again."
    this is ApiException && status == 429 -> "Too many tries. Please wait a few minutes."
    this is ApiException && (status == 502 || status == 503) -> "The catalogue is not answering right now. Please try again in a moment."
    this is ApiException && status == 404 -> "We couldn’t find that."
    // Sentences the server wrote for people ("This list is full."), not codes like "server_error"
    this is ApiException && status in 400..499 && body.error.contains(' ') -> body.error
    else -> "Something went wrong. Please try again."
}

/** True when this card is on My List. */
fun Set<String>.has(key: MediaKey?): Boolean = key != null && key.joined in this
