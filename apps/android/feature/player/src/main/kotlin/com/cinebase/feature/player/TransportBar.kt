package com.cinebase.feature.player

import androidx.compose.animation.AnimatedVisibility
import androidx.compose.animation.animateColorAsState
import androidx.compose.animation.core.animateDpAsState
import androidx.compose.animation.core.animateFloatAsState
import androidx.compose.animation.core.tween
import androidx.compose.animation.expandVertically
import androidx.compose.animation.fadeIn
import androidx.compose.animation.fadeOut
import androidx.compose.animation.shrinkVertically
import androidx.compose.foundation.Canvas
import androidx.compose.foundation.background
import androidx.compose.foundation.border
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.PaddingValues
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.aspectRatio
import androidx.compose.foundation.layout.fillMaxHeight
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.offset
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.layout.width
import androidx.compose.foundation.lazy.LazyRow
import androidx.compose.foundation.lazy.itemsIndexed
import androidx.compose.foundation.lazy.rememberLazyListState
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.getValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.draw.drawBehind
import androidx.compose.ui.draw.shadow
import androidx.compose.ui.geometry.CornerRadius
import androidx.compose.ui.geometry.Offset
import androidx.compose.ui.geometry.Rect
import androidx.compose.ui.geometry.Size
import androidx.compose.ui.graphics.Brush
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.graphics.graphicsLayer
import androidx.compose.ui.layout.Layout
import androidx.compose.ui.layout.boundsInRoot
import androidx.compose.ui.layout.layout
import androidx.compose.ui.layout.onGloballyPositioned
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.Dp
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import androidx.tv.material3.Text
import com.cinebase.core.model.Episode
import com.cinebase.core.model.TitleDetail
import com.cinebase.core.presentation.PlayerUiState
import com.cinebase.core.ui.Images
import com.cinebase.core.ui.ReduceMotion
import com.cinebase.core.ui.RemoteImage
import kotlin.math.abs
import kotlin.math.max
import kotlin.math.min
import kotlin.math.roundToInt

/** Where the remote's focus is while the controls are up. */
internal enum class Zone { BAR, BUTTONS, TABS, PANEL }

internal enum class OsdButton(val glyph: Glyph, val label: String) {
    SUBTITLES(Glyph.SUBTITLES, "Subtitles"),
    AUDIO(Glyph.AUDIO, "Audio"),
    SERVER(Glyph.SERVER, "Server"),
    PLAYBACK(Glyph.PLAYBACK, "Playback"),
    NEXT(Glyph.NEXT, "Next Episode"),
}

internal enum class InfoTab(val label: String) { INFO("Info"), EPISODES("Episodes") }

/** Height the controls take, used to lift subtitles above them. */
internal val OSD_HEIGHT = 176.dp

/**
 * The tvOS transport bar: title bottom-left, round glass buttons on the right, a thin progress bar
 * with the elapsed time riding under the playhead, and "Info" / "Episodes" tabs that open a panel.
 */
@Composable
internal fun TransportOverlay(
    state: PlayerUiState,
    detail: TitleDetail,
    zone: Zone,
    buttons: List<OsdButton>,
    buttonIndex: Int,
    menuOpen: Boolean,
    tabs: List<InfoTab>,
    tabIndex: Int,
    episodeIndex: Int,
    scrubTarget: Long?,
    backdrop: GlassBackdrop,
    onButtonBounds: (OsdButton, Rect) -> Unit,
) {
    val panelOpen = zone == Zone.TABS || zone == Zone.PANEL
    val reduce = ReduceMotion.current
    Box(Modifier.fillMaxSize()) {
        // Scrim: just enough to keep white text legible over bright video. Read while drawing, so
        // its animation redraws one box instead of recomposing the controls every frame.
        val scrimTop = animateFloatAsState(if (panelOpen) 0.28f else 0.5f, tween(if (reduce) 0 else 220), label = "scrim")
        val scrimBottom = animateFloatAsState(if (panelOpen) 0.86f else 0.66f, tween(if (reduce) 0 else 220), label = "scrimEnd")
        Box(Modifier.fillMaxSize().drawBehind {
            drawRect(Brush.verticalGradient(
                0f to Color.Transparent,
                scrimTop.value to Color.Transparent,
                1f to Color.Black.copy(alpha = scrimBottom.value),
            ))
        })
        Column(
            Modifier.align(Alignment.BottomStart).fillMaxWidth()
                .padding(start = TvDims.SideMargin, end = TvDims.SideMargin, bottom = TvDims.BottomMargin),
        ) {
            Row(verticalAlignment = Alignment.Bottom) {
                Column(Modifier.weight(1f).padding(end = 24.dp)) {
                    val episodeName = currentEpisode(state)?.displayName()
                    val overline = listOfNotNull(state.episodeLabel, episodeName).joinToString("  ·  ")
                    if (overline.isNotEmpty()) {
                        Text(overline, style = TvType.Subtitle, color = TvColors.Secondary, maxLines = 1,
                            overflow = TextOverflow.Ellipsis, modifier = Modifier.padding(bottom = 2.dp))
                    }
                    Text(state.title, style = TvType.Title, color = TvColors.Primary, maxLines = 1, overflow = TextOverflow.Ellipsis)
                }
                Row(horizontalArrangement = Arrangement.spacedBy(14.dp), modifier = Modifier.padding(bottom = 2.dp)) {
                    buttons.forEachIndexed { i, b ->
                        val lit = i == buttonIndex && (zone == Zone.BUTTONS || menuOpen)
                        GlassIconButton(
                            glyph = b.glyph,
                            focused = lit,
                            backdrop = backdrop,
                            modifier = Modifier.onGloballyPositioned { onButtonBounds(b, it.boundsInRoot()) },
                        )
                    }
                }
            }
            Spacer(Modifier.height(16.dp))
            ProgressBar(
                position = state.positionMs,
                duration = state.durationMs,
                scrubTarget = scrubTarget,
                focused = zone == Zone.BAR,
                backdrop = backdrop,
                modifier = Modifier.fillMaxWidth(),
            )
            if (tabs.isNotEmpty()) {
                Spacer(Modifier.height(8.dp))
                // Pull the capsules left so the first label lines up with the title, as on tvOS
                Row(horizontalArrangement = Arrangement.spacedBy(4.dp), modifier = Modifier.offset(x = (-14).dp)) {
                    tabs.forEachIndexed { i, tab ->
                        TabLabel(tab.label, focused = zone == Zone.TABS && i == tabIndex,
                            selected = zone == Zone.PANEL && i == tabIndex)
                    }
                }
            }
            AnimatedVisibility(
                visible = panelOpen,
                enter = fadeIn(tween(if (reduce) 0 else 200)) + expandVertically(tween(if (reduce) 0 else 240), expandFrom = Alignment.Top, clip = false),
                exit = fadeOut(tween(if (reduce) 0 else 140)) + shrinkVertically(tween(if (reduce) 0 else 200), shrinkTowards = Alignment.Top, clip = false),
            ) {
                Box(Modifier.fillMaxWidth().padding(top = 14.dp).height(TvDims.PanelHeight)) {
                    // Only what each panel shows is passed in, so the half-second clock ticks skip them
                    when (tabs.getOrNull(tabIndex)) {
                        InfoTab.EPISODES -> EpisodesPanel(
                            episodes = state.episodes,
                            loading = state.episodesLoading,
                            playingEpisode = if (state.episodesSeason == state.season) state.episode else null,
                            focusedIndex = if (zone == Zone.PANEL) episodeIndex else null,
                        )
                        else -> InfoPanel(detail, currentEpisode(state), state.episodeLabel)
                    }
                }
            }
        }
    }
}

// ---------------------------------------------------------------- buttons and tabs

@Composable
internal fun GlassIconButton(glyph: Glyph, focused: Boolean, backdrop: GlassBackdrop?, modifier: Modifier = Modifier) {
    val reduce = ReduceMotion.current
    val scale by animateFloatAsState(if (focused && !reduce) 1.12f else 1f, tween(if (reduce) 0 else 150), label = "scale")
    Box(
        modifier
            .graphicsLayer { scaleX = scale; scaleY = scale }
            .size(TvDims.IconButton)
            .then(
                if (focused) Modifier.shadow(10.dp, CircleShape).background(Color.White, CircleShape)
                else Modifier.glass(CircleShape, backdrop, tint = Color(0x9E303034))
            ),
        contentAlignment = Alignment.Center,
    ) {
        GlyphIcon(glyph, if (focused) TvColors.OnFocus else TvColors.Primary, size = 18.dp)
    }
}

@Composable
private fun TabLabel(text: String, focused: Boolean, selected: Boolean) {
    val duration = if (ReduceMotion.current) 0 else 140
    val background by animateColorAsState(
        when {
            focused -> Color.White
            selected -> Color.White.copy(alpha = 0.18f)
            else -> Color.Transparent
        }, tween(duration), label = "tab",
    )
    Text(
        text,
        style = TvType.Tab,
        color = when {
            focused -> TvColors.OnFocus
            selected -> TvColors.Primary
            else -> TvColors.Secondary
        },
        modifier = Modifier.clip(CircleShape).background(background).padding(horizontal = 14.dp, vertical = 6.dp),
    )
}

// ---------------------------------------------------------------- progress bar

@Composable
private fun ProgressBar(
    position: Long,
    duration: Long,
    scrubTarget: Long?,
    focused: Boolean,
    backdrop: GlassBackdrop?,
    modifier: Modifier,
) {
    val reduce = ReduceMotion.current
    val thickness by animateDpAsState(
        if (focused || scrubTarget != null) TvDims.BarHeightFocused else TvDims.BarHeight,
        tween(if (reduce) 0 else 160), label = "bar",
    )
    fun fractionOf(ms: Long) = if (duration > 0) (ms.toFloat() / duration).coerceIn(0f, 1f) else 0f
    val played = fractionOf(position)
    val target = scrubTarget?.let(::fractionOf)
    val marker = target ?: played
    Column(modifier) {
        Box(Modifier.fillMaxWidth()) {
            Canvas(Modifier.fillMaxWidth().height(16.dp)) {
                val h = thickness.toPx()
                val top = center.y - h / 2
                val radius = CornerRadius(h / 2)
                drawRoundRect(TvColors.Track, Offset(0f, top), Size(size.width, h), radius)
                drawRoundRect(TvColors.Fill, Offset(0f, top), Size(size.width * played, h), radius)
                if (target != null) {
                    val a = min(played, target) * size.width
                    val b = max(played, target) * size.width
                    drawRoundRect(Color.White.copy(alpha = 0.5f), Offset(a, top), Size(b - a, h), radius)
                }
                if (focused || target != null) {
                    val x = marker * size.width
                    val w = 3.dp.toPx()
                    val tall = 18.dp.toPx()
                    drawRoundRect(Color.White, Offset(x - w / 2, center.y - tall / 2), Size(w, tall), CornerRadius(w / 2))
                }
            }
            if (scrubTarget != null) {
                ScrubBubble(scrubTarget, scrubTarget - position, backdrop,
                    Modifier.atFraction(marker, gap = 6.dp))
            }
        }
        TimeLabels(
            elapsedMs = scrubTarget ?: position,
            remainingMs = if (duration > 0) duration - (scrubTarget ?: position) else null,
            fraction = marker,
        )
    }
}

/** Places a child centred on [fraction] of the parent's width, [gap] above the parent's top edge. */
private fun Modifier.atFraction(fraction: Float, gap: Dp) = layout { measurable, constraints ->
    val placeable = measurable.measure(constraints.copy(minWidth = 0, minHeight = 0))
    val width = constraints.maxWidth
    layout(width, 0) {
        val x = (width * fraction - placeable.width / 2f).roundToInt().coerceIn(0, max(0, width - placeable.width))
        placeable.place(x, -placeable.height - gap.roundToPx())
    }
}

@Composable
private fun ScrubBubble(targetMs: Long, deltaMs: Long, backdrop: GlassBackdrop?, modifier: Modifier) {
    Row(
        modifier.glass(RoundedCornerShape(12.dp), backdrop).padding(horizontal = 12.dp, vertical = 7.dp),
        verticalAlignment = Alignment.CenterVertically,
        horizontalArrangement = Arrangement.spacedBy(8.dp),
    ) {
        Text(formatTime(targetMs), style = TvType.Time.copy(fontSize = 16.sp, lineHeight = 20.sp), color = TvColors.Primary)
        if (abs(deltaMs) >= 1000) {
            Text((if (deltaMs > 0) "+" else "−") + formatTime(abs(deltaMs)), style = TvType.Time, color = TvColors.Secondary)
        }
    }
}

/** Elapsed time follows the playhead; remaining time sits at the right end and steps aside when they meet. */
@Composable
private fun TimeLabels(elapsedMs: Long, remainingMs: Long?, fraction: Float) {
    Layout(
        content = {
            Text(formatTime(elapsedMs), style = TvType.Time, color = TvColors.Secondary)
            if (remainingMs != null) Text("−" + formatTime(remainingMs), style = TvType.Time, color = TvColors.Secondary)
        },
        modifier = Modifier.fillMaxWidth().padding(top = 2.dp),
    ) { measurables, constraints ->
        val loose = constraints.copy(minWidth = 0, minHeight = 0)
        val placeables = measurables.map { it.measure(loose) }
        val width = constraints.maxWidth
        val height = placeables.maxOf { it.height }
        layout(width, height) {
            val elapsed = placeables[0]
            val x = (width * fraction - elapsed.width / 2f).roundToInt().coerceIn(0, max(0, width - elapsed.width))
            elapsed.place(x, 0)
            placeables.getOrNull(1)?.let { remaining ->
                val rx = width - remaining.width
                if (x + elapsed.width + 16.dp.roundToPx() <= rx) remaining.place(rx, 0)
            }
        }
    }
}

// ---------------------------------------------------------------- panels

/** The episode now playing, if the loaded list is for the season now playing. */
internal fun currentEpisode(state: PlayerUiState): Episode? =
    if (state.episodesSeason != state.season) null else state.episodes.firstOrNull { it.n == state.episode }

/** The episode's own name, or null when it has none ("Episode 37" is what the server fills in for anime). */
internal fun Episode.displayName(): String? =
    name.trim().takeIf { it.isNotEmpty() && !it.equals("Episode $n", ignoreCase = true) }

@Composable
private fun InfoPanel(detail: TitleDetail, episode: Episode?, episodeLabel: String?) {
    val item = detail.item
    val still = episode?.still?.let(Images::still)
    Row(Modifier.fillMaxSize(), horizontalArrangement = Arrangement.spacedBy(22.dp)) {
        val imageShape = RoundedCornerShape(10.dp)
        val image = still ?: Images.poster(item.posterUrl)
        if (image != null) {
            RemoteImage(image, null, Modifier.padding(top = 4.dp).height(if (still != null) 126.dp else 160.dp)
                .aspectRatio(if (still != null) 16f / 9f else 2f / 3f)
                .clip(imageShape).background(Color.White.copy(alpha = 0.08f)))
        }
        Column(Modifier.weight(1f).padding(top = 2.dp), verticalArrangement = Arrangement.spacedBy(6.dp)) {
            val episodeName = episode?.displayName()
            Text(episodeName ?: item.title, style = TvType.Headline,
                color = TvColors.Primary, maxLines = 1, overflow = TextOverflow.Ellipsis)
            val meta = buildList {
                // The label already is the headline's "Episode 37" when the episode has no name of its own
                if (episode != null && episodeName != null) episodeLabel?.let(::add)
                item.releaseYear?.takeIf { it.isNotBlank() }?.let(::add)
                item.rating?.takeIf { it > 0 }?.let { add("★ " + "%.1f".format(it)) }
                (episode?.runtime ?: item.durationMin)?.takeIf { it > 0 }?.let { add(runtimeLabel(it)) }
                item.genre?.takeIf { it.isNotBlank() }?.let(::add)
            }
            if (meta.isNotEmpty()) {
                Text(meta.joinToString("  ·  "), style = TvType.Caption, color = TvColors.Secondary, maxLines = 1,
                    overflow = TextOverflow.Ellipsis)
            }
            val about = episode?.overview?.takeIf { it.isNotBlank() } ?: item.synopsis
            if (!about.isNullOrBlank()) {
                Text(about, style = TvType.Body, color = TvColors.Primary.copy(alpha = 0.86f), maxLines = 4,
                    overflow = TextOverflow.Ellipsis, modifier = Modifier.width(560.dp))
            }
        }
    }
}

private fun runtimeLabel(minutes: Int): String {
    val h = minutes / 60
    val m = minutes % 60
    return when {
        h == 0 -> "$m min"
        m == 0 -> "$h hr"
        else -> "$h hr $m min"
    }
}

@Composable
private fun EpisodesPanel(episodes: List<Episode>, loading: Boolean, playingEpisode: Int?, focusedIndex: Int?) {
    when {
        loading -> Box(Modifier.fillMaxSize()) {
            Spinner(Modifier.size(28.dp).align(Alignment.CenterStart))
        }
        episodes.isEmpty() -> Text("Episodes aren't available right now.", style = TvType.Body,
            color = TvColors.Secondary, modifier = Modifier.padding(top = 8.dp))
        else -> {
            val list = rememberLazyListState(
                initialFirstVisibleItemIndex = (episodes.indexOfFirst { it.n == playingEpisode } - 1).coerceAtLeast(0)
            )
            val reduce = ReduceMotion.current
            LaunchedEffect(focusedIndex) {
                val target = ((focusedIndex ?: return@LaunchedEffect) - 1).coerceAtLeast(0)
                if (reduce) list.scrollToItem(target) else list.animateScrollToItem(target)
            }
            LazyRow(
                state = list,
                horizontalArrangement = Arrangement.spacedBy(18.dp),
                // The row runs under the screen edges while its first card lines up with the title
                contentPadding = PaddingValues(start = TvDims.SideMargin + 2.dp, end = TvDims.SideMargin + 40.dp, top = 8.dp),
                modifier = Modifier.fillMaxSize().bleed(TvDims.SideMargin),
            ) {
                itemsIndexed(episodes, key = { _, e -> e.n }) { i, ep ->
                    EpisodeCard(ep, focused = i == focusedIndex, playing = ep.n == playingEpisode)
                }
            }
        }
    }
}

/** Widens a child by [margin] on both sides, past its parent's padding, keeping its left edge at -margin. */
private fun Modifier.bleed(margin: Dp) = layout { measurable, constraints ->
    val extra = margin.roundToPx() * 2
    val width = constraints.maxWidth + extra
    val placeable = measurable.measure(constraints.copy(minWidth = width, maxWidth = width))
    layout(constraints.maxWidth, placeable.height) { placeable.place(-margin.roundToPx(), 0) }
}

@Composable
private fun EpisodeCard(episode: Episode, focused: Boolean, playing: Boolean) {
    val reduce = ReduceMotion.current
    val scale by animateFloatAsState(if (focused && !reduce) 1.08f else 1f, tween(if (reduce) 0 else 160), label = "card")
    val shape = RoundedCornerShape(10.dp)
    Column(Modifier.width(168.dp), verticalArrangement = Arrangement.spacedBy(4.dp)) {
        Box(
            Modifier.graphicsLayer { scaleX = scale; scaleY = scale; transformOrigin = androidx.compose.ui.graphics.TransformOrigin(0.5f, 0.5f) }
                .then(if (focused) Modifier.shadow(14.dp, shape) else Modifier)
                .fillMaxWidth().aspectRatio(16f / 9f).clip(shape).background(Color.White.copy(alpha = 0.08f))
                .then(if (focused) Modifier.border(2.dp, Color.White, shape) else Modifier),
        ) {
            RemoteImage(Images.still(episode.still), null, Modifier.fillMaxSize())
            if (!episode.aired) Box(Modifier.fillMaxSize().background(Color.Black.copy(alpha = 0.55f)))
            val badge = when {
                playing -> "Now Playing"
                !episode.aired -> "Coming Soon"
                else -> null
            }
            if (badge != null) {
                Text(badge, style = TvType.Caption.copy(fontSize = 10.sp), color = TvColors.Primary,
                    modifier = Modifier.align(Alignment.BottomStart).padding(6.dp)
                        .background(Color.Black.copy(alpha = 0.6f), RoundedCornerShape(6.dp))
                        .padding(horizontal = 6.dp, vertical = 2.dp))
            }
        }
        Text("EPISODE ${episode.n}", style = TvType.MenuHeader,
            color = if (focused) TvColors.Primary else TvColors.Tertiary, maxLines = 1)
        // Unnamed (anime) episodes show the number once, not "EPISODE 37 / Episode 37"
        episode.displayName()?.let { name ->
            Text(name, style = TvType.MenuRow,
                color = if (focused) TvColors.Primary else TvColors.Secondary, maxLines = 1, overflow = TextOverflow.Ellipsis)
        }
    }
}
