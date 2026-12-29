package com.cinebase.feature.player

import androidx.compose.animation.animateColorAsState
import androidx.compose.animation.core.Animatable
import androidx.compose.animation.core.LinearEasing
import androidx.compose.animation.core.tween
import androidx.compose.foundation.Canvas
import androidx.compose.foundation.background
import androidx.compose.foundation.border
import androidx.compose.foundation.clickable
import androidx.compose.foundation.focusGroup
import androidx.compose.foundation.layout.*
import androidx.compose.foundation.lazy.LazyColumn
import androidx.compose.foundation.lazy.itemsIndexed
import androidx.compose.foundation.lazy.rememberLazyListState
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.filled.*
import androidx.compose.runtime.*
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.focus.*
import androidx.compose.ui.geometry.CornerRadius
import androidx.compose.ui.geometry.Offset
import androidx.compose.ui.graphics.Brush
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.graphics.drawscope.Stroke
import androidx.compose.ui.semantics.contentDescription
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import androidx.media3.common.C
import androidx.tv.material3.Icon
import androidx.tv.material3.Text
import com.cinebase.core.player.PlaybackSource
import com.cinebase.core.presentation.PlayerUiState
import com.cinebase.core.presentation.Stage
import com.cinebase.core.ui.CineColors
import com.cinebase.core.ui.ReduceMotion

internal enum class Menu { LANGUAGES, SETTINGS }

internal fun hasLanguageOptions(state: PlayerUiState): Boolean =
    state.audioTracks.isNotEmpty() ||
        state.textTracks.isNotEmpty() ||
        state.serverAudioOptions.isNotEmpty() ||
        state.animeAudioOptions.isNotEmpty()

/** Space the controls take at the bottom of the screen, without the shade above the title. */
internal val DOCK_HEIGHT = 156.dp

private val subtle = Color(0xFFD1D1D5)
private val shade = Brush.verticalGradient(
    0f to Color.Transparent, .38f to Color(0xA8000000), 1f to Color(0xF5000000)
)

@Composable
internal fun PlaybackDock(
    state: PlayerUiState,
    timeline: FocusRequester,
    actions: FocusRequester,
    onTimelineFocus: (Boolean) -> Unit,
    onToggle: () -> Unit,
    onMenu: (Menu) -> Unit,
    onNext: () -> Unit,
) {
    var focused by remember { mutableStateOf(false) }
    val showLanguages = hasLanguageOptions(state) || state.stage == Stage.Native
    val settingsMeta = buildList {
        if (state.speed != 1f) add("${state.speed}×")
        if (!state.selectedQuality.equals("Auto", ignoreCase = true)) add(state.selectedQuality)
    }
    val settingsLabel = if (settingsMeta.isEmpty()) "Settings" else "Settings  ·  ${settingsMeta.joinToString(" · ")}"
    Column(Modifier.fillMaxWidth().background(shade)
        .padding(start = 44.dp, end = 44.dp, top = 74.dp, bottom = 26.dp)) {
        Row(verticalAlignment = Alignment.CenterVertically) {
            Text(state.title, fontSize = 24.sp, lineHeight = 28.sp, fontWeight = FontWeight.Bold,
                maxLines = 1, overflow = TextOverflow.Ellipsis, modifier = Modifier.weight(1f, fill = false))
            state.episodeLabel?.let {
                Text(it, color = subtle, fontSize = 15.sp, modifier = Modifier.padding(start = 12.dp))
            }
        }
        Row(Modifier.fillMaxWidth().padding(vertical = 12.dp)
            .focusRequester(timeline)
            .onFocusChanged { focused = it.isFocused; onTimelineFocus(it.isFocused) }
            .focusProperties { down = actions }
            // The button and the thumb show the focus; no grey box around the whole row
            .clickable(interactionSource = null, indication = null, onClick = onToggle),
            verticalAlignment = Alignment.CenterVertically,
            horizontalArrangement = Arrangement.spacedBy(12.dp)) {
            val tint = if (focused) Color.Black else Color.White
            Box(Modifier.size(40.dp).background(if (focused) Color.White else Color.White.copy(.20f), CircleShape),
                contentAlignment = Alignment.Center) {
                if (state.playWhenReady) {
                    Row(Modifier.semantics { contentDescription = "Pause" }, horizontalArrangement = Arrangement.spacedBy(4.dp)) {
                        repeat(2) { Box(Modifier.size(5.dp, 17.dp).background(tint, RoundedCornerShape(1.dp))) }
                    }
                } else Icon(Icons.Default.PlayArrow, "Play", Modifier.size(28.dp), tint)
            }
            Time(state.positionMs)
            Timeline(state.positionMs, state.durationMs, focused, Modifier.weight(1f))
            if (state.durationMs > 0) Time(state.durationMs - state.positionMs, remaining = true)
        }
        Row(Modifier.fillMaxWidth(), verticalAlignment = Alignment.CenterVertically,
            horizontalArrangement = Arrangement.spacedBy(10.dp)) {
            Row(verticalAlignment = Alignment.CenterVertically) {
                Icon(Icons.Default.KeyboardArrowLeft, null, Modifier.size(18.dp), subtle)
                Text("10 sec", fontSize = 12.sp, color = subtle)
                Icon(Icons.Default.KeyboardArrowRight, null, Modifier.size(18.dp), subtle)
            }
            Spacer(Modifier.weight(1f))
            Row(Modifier.focusRequester(actions).focusProperties { up = timeline }.focusGroup(),
                horizontalArrangement = Arrangement.spacedBy(10.dp)) {
                if (showLanguages) {
                    Action("Audio & subtitles", { onMenu(Menu.LANGUAGES) }) { tint ->
                        Canvas(Modifier.size(18.dp, 14.dp)) {
                            drawRoundRect(tint, cornerRadius = CornerRadius(2.dp.toPx()), style = Stroke(1.5.dp.toPx()))
                            for (y in listOf(.43f, .68f)) drawLine(tint,
                                Offset(size.width * .2f, size.height * y),
                                Offset(size.width * .8f, size.height * y), 1.4.dp.toPx())
                        }
                    }
                }
                Action(settingsLabel, { onMenu(Menu.SETTINGS) }) { tint ->
                    Icon(Icons.Default.Settings, null, Modifier.size(18.dp), tint)
                }
                if (state.next != null) Action("Next episode", onNext) { tint ->
                    Row(verticalAlignment = Alignment.CenterVertically) {
                        Icon(Icons.Default.PlayArrow, null, Modifier.size(18.dp), tint)
                        Box(Modifier.size(2.dp, 12.dp).background(tint))
                    }
                }
            }
        }
    }
}

@Composable
private fun Action(label: String, onClick: () -> Unit, modifier: Modifier = Modifier, icon: @Composable (Color) -> Unit) {
    var focused by remember { mutableStateOf(false) }
    val background by animateColorAsState(if (focused) Color.White else Color(0x4D68686D),
        tween(if (ReduceMotion.current) 0 else 110), label = "action")
    val tint = if (focused) Color.Black else Color.White
    Row(modifier.onFocusChanged { focused = it.isFocused }.clip(RoundedCornerShape(7.dp))
        .background(background).clickable(onClick = onClick).padding(horizontal = 14.dp, vertical = 10.dp),
        verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(8.dp)) {
        Box(Modifier.height(18.dp), contentAlignment = Alignment.Center) { icon(tint) }
        Text(label, color = tint, fontWeight = FontWeight.SemiBold, fontSize = 13.sp)
    }
}

@Composable
internal fun NextEpisodeCard(state: PlayerUiState, onPlay: () -> Unit, onCancel: () -> Unit, modifier: Modifier) {
    val playFocus = remember { FocusRequester() }
    val shape = RoundedCornerShape(14.dp)
    Column(modifier.padding(end = 40.dp, top = 28.dp).width(292.dp)
        .background(Color(0xF0121216), shape).border(1.dp, Color.White.copy(.16f), shape)
        .padding(16.dp), verticalArrangement = Arrangement.spacedBy(10.dp)) {
        Row(Modifier.fillMaxWidth(), horizontalArrangement = Arrangement.SpaceBetween) {
            Text("UP NEXT", fontSize = 11.sp, letterSpacing = 1.4.sp, fontWeight = FontWeight.Bold, color = subtle)
            state.countdown?.let {
                Text("Playing in ${it}s", fontSize = 12.sp, fontWeight = FontWeight.Medium)
            }
        }
        Text(state.nextLabel ?: "Next episode", fontSize = 18.sp, lineHeight = 22.sp,
            fontWeight = FontWeight.Bold, maxLines = 2, overflow = TextOverflow.Ellipsis)
        state.countdown?.let { seconds ->
            val duration = remember { seconds.coerceAtLeast(1) }
            val progress = remember { Animatable(0f) }
            val reduce = ReduceMotion.current
            LaunchedEffect(seconds, reduce) {
                val target = (1f - (seconds - 1f) / duration).coerceIn(0f, 1f)
                progress.animateTo(target, tween(if (reduce) 0 else 1000, easing = LinearEasing))
            }
            Canvas(Modifier.fillMaxWidth().height(3.dp).clip(CircleShape).background(Color.White.copy(.2f))) {
                drawRect(CineColors.Accent, size = size.copy(width = size.width * progress.value))
            }
        }
        Row(horizontalArrangement = Arrangement.spacedBy(10.dp)) {
            Action("Play now", onPlay, Modifier.focusRequester(playFocus)) {
                Icon(Icons.Default.PlayArrow, null, Modifier.size(18.dp), it)
            }
            Action("Cancel", onCancel) { Icon(Icons.Default.Close, null, Modifier.size(16.dp), it) }
        }
    }
    LaunchedEffect(Unit) { playFocus.requestFocus() }
}

@Composable
private fun Time(ms: Long, remaining: Boolean = false) {
    Text((if (remaining) "−" else "") + formatTime(ms), fontSize = 13.sp, fontWeight = FontWeight.Medium)
}

@Composable
private fun Timeline(position: Long, duration: Long, focused: Boolean, modifier: Modifier) {
    val fraction = if (duration > 0) (position.toFloat() / duration).coerceIn(0f, 1f) else 0f
    Canvas(modifier.height(20.dp)) {
        val radius = (if (focused) 6 else 4).dp.toPx()
        val bar = (if (focused) 5 else 3).dp.toPx()
        val start = Offset(radius, center.y)
        val end = Offset(size.width - radius, center.y)
        val thumb = Offset(radius + (size.width - radius * 2) * fraction, center.y)
        drawLine(Color.White.copy(.36f), start, end, bar)
        drawLine(CineColors.Accent, start, thumb, bar)
        drawCircle(if (focused) Color.White else CineColors.Accent, radius, thumb)
    }
}

@Composable
internal fun SeekFeedback(state: PlayerUiState, seconds: Int, showTimeline: Boolean) {
    Column(Modifier.fillMaxWidth().then(if (showTimeline) Modifier.background(shade) else Modifier).padding(horizontal = 44.dp, vertical = 28.dp),
        horizontalAlignment = Alignment.CenterHorizontally) {
        Text((if (seconds > 0) "+" else "−") + "${kotlin.math.abs(seconds)} sec",
            Modifier.background(Color.Black.copy(.78f), CircleShape).padding(horizontal = 16.dp, vertical = 8.dp),
            fontSize = 15.sp, fontWeight = FontWeight.Bold)
        if (showTimeline) Row(Modifier.padding(top = 14.dp), verticalAlignment = Alignment.CenterVertically,
            horizontalArrangement = Arrangement.spacedBy(12.dp)) {
            Time(state.positionMs)
            Timeline(state.positionMs, state.durationMs, true, Modifier.weight(1f))
            if (state.durationMs > 0) Time(state.durationMs - state.positionMs, remaining = true)
        }
    }
}

private sealed interface PanelRow {
    data class Header(val title: String) : PanelRow
    data class Option(val label: String, val selected: Boolean, val select: () -> Unit) : PanelRow
}

@Composable
internal fun OptionsPanel(
    menu: Menu,
    state: PlayerUiState,
    onSelectTrack: (Int, String?) -> Unit,
    onSelectServerAudio: (String) -> Unit,
    onSelectAnimeAudio: (String) -> Unit,
    onSelectQuality: (String) -> Unit,
    onFindOnlineSubtitles: () -> Unit,
    onSelectSource: (PlaybackSource) -> Unit,
    onSelectSpeed: (Float) -> Unit,
    onClose: () -> Unit,
) {
    val languages = menu == Menu.LANGUAGES
    val initial = remember(menu) { FocusRequester() }
    val audioRows: List<PanelRow> = if (languages) buildList {
        val groupCount = listOf(
            state.animeAudioOptions.isNotEmpty(),
            state.audioTracks.isNotEmpty(),
            state.serverAudioOptions.isNotEmpty(),
        ).count { it }
        if (state.animeAudioOptions.isNotEmpty()) {
            if (groupCount > 1) add(PanelRow.Header("ANIME AUDIO"))
            state.animeAudioOptions.forEach { opt ->
                add(PanelRow.Option(opt.label, opt.selected) { onSelectAnimeAudio(opt.audio) })
            }
        }
        if (state.audioTracks.isNotEmpty()) {
            if (groupCount > 1) add(PanelRow.Header("EMBEDDED"))
            state.audioTracks.forEachIndexed { index, track ->
                val label = track.label.takeIf { it.any(Char::isLetterOrDigit) }
                    ?: if (state.audioTracks.size == 1) "Original" else "Audio ${index + 1}"
                add(PanelRow.Option(label, track.selected) { onSelectTrack(C.TRACK_TYPE_AUDIO, track.id) })
            }
        }
        if (state.serverAudioOptions.isNotEmpty()) {
            if (groupCount > 1) add(PanelRow.Header("STREAM SOURCES"))
            state.serverAudioOptions.forEach { opt ->
                add(PanelRow.Option(opt.label, opt.selected) { onSelectServerAudio(opt.code) })
            }
        }
    } else emptyList()
    val subtitleRows: List<PanelRow> = if (languages && state.textTracks.isNotEmpty()) {
        listOf(PanelRow.Option("Off", state.textTracks.none { it.selected }) { onSelectTrack(C.TRACK_TYPE_TEXT, null) }) +
            state.textTracks.mapIndexed { index, track ->
                val label = track.label.takeIf { it.any(Char::isLetterOrDigit) } ?: "Subtitle ${index + 1}"
                PanelRow.Option(label, track.selected) { onSelectTrack(C.TRACK_TYPE_TEXT, track.id) }
            }
    } else emptyList()
    val speedRows: List<PanelRow> = if (!languages) listOf(.5f, .75f, 1f, 1.25f, 1.5f, 2f).map {
        PanelRow.Option(if (it == 1f) "Normal" else "$it×", it == state.speed) { onSelectSpeed(it) }
    } else emptyList()
    val qualityRows: List<PanelRow> = if (!languages) state.qualityOptions.map {
        PanelRow.Option(it.label, it.selected) { onSelectQuality(it.id) }
    } else emptyList()
    val serverRows: List<PanelRow> = if (!languages) state.sources.map {
        val isCurrent = it.id == state.current?.id
        PanelRow.Option(it.label, isCurrent) { if (isCurrent) onClose() else onSelectSource(it) }
    } else emptyList()

    val hasSubtitles = subtitleRows.any { it is PanelRow.Option }
    val hasAudio = audioRows.any { it is PanelRow.Option }
    val startSubtitles = languages && hasSubtitles
    val startAudio = languages && !hasSubtitles && hasAudio
    val startFindButton = languages && !hasSubtitles && !hasAudio
    val startSpeed = !languages

    Box(Modifier.fillMaxSize().background(shade), contentAlignment = Alignment.BottomCenter) {
        val shape = RoundedCornerShape(16.dp)
        Column(Modifier.padding(horizontal = 40.dp, vertical = 24.dp)
            .fillMaxWidth().background(Color(0xF50D0D11), shape).border(1.dp, Color.White.copy(.14f), shape)
            .padding(horizontal = 24.dp, vertical = 20.dp)) {
            if (languages) {
                Row(Modifier.fillMaxWidth(), horizontalArrangement = Arrangement.spacedBy(40.dp)) {
                    Choices("Audio", audioRows, if (startAudio) initial else null, Modifier.weight(1f))
                    Column(Modifier.weight(1f)) {
                        Choices(
                            title = "Subtitles",
                            rows = subtitleRows,
                            initial = if (startSubtitles) initial else null,
                            modifier = Modifier.fillMaxWidth(),
                            maxListHeight = 194.dp,
                        )
                        Spacer(Modifier.height(10.dp))
                        val findModifier = if (startFindButton) Modifier.focusRequester(initial) else Modifier
                        Action(
                            label = if (state.onlineSubtitlesSearching) "Looking for subtitles…" else "Find online subtitles",
                            onClick = { if (!state.onlineSubtitlesSearching) onFindOnlineSubtitles() },
                            modifier = findModifier,
                        ) { tint ->
                            Icon(Icons.Default.Search, null, Modifier.size(16.dp), tint)
                        }
                        state.onlineSubtitlesStatus?.let { status ->
                            Text(
                                status,
                                color = subtle,
                                fontSize = 12.sp,
                                maxLines = 2,
                                overflow = TextOverflow.Ellipsis,
                                modifier = Modifier.padding(top = 6.dp),
                            )
                        }
                    }
                }
            } else {
                Row(Modifier.fillMaxWidth(), horizontalArrangement = Arrangement.spacedBy(28.dp)) {
                    Choices("Playback speed", speedRows, if (startSpeed) initial else null, Modifier.weight(0.85f))
                    Choices("Quality", qualityRows, null, Modifier.weight(0.9f))
                    Choices("Server", serverRows, null, Modifier.weight(1.25f))
                }
            }
            Row(Modifier.padding(top = 12.dp), verticalAlignment = Alignment.CenterVertically) {
                Action("Back to video", onClose) {
                    Icon(Icons.Default.ArrowBack, null, Modifier.size(17.dp), it)
                }
            }
        }
    }
    LaunchedEffect(menu) { initial.requestFocus() }
}

@Composable
private fun Choices(
    title: String,
    rows: List<PanelRow>,
    initial: FocusRequester?,
    modifier: Modifier,
    maxListHeight: androidx.compose.ui.unit.Dp = 238.dp,
) {
    val selected = rows.indexOfFirst { it is PanelRow.Option && it.selected }
        .takeIf { it >= 0 }
        ?: rows.indexOfFirst { it is PanelRow.Option }.coerceAtLeast(0)
    val list = rememberLazyListState(initialFirstVisibleItemIndex = selected)
    Column(modifier) {
        Text(title, fontSize = 19.sp, fontWeight = FontWeight.Bold, modifier = Modifier.padding(bottom = 12.dp))
        if (rows.none { it is PanelRow.Option }) Text("Unavailable for this video", color = CineColors.Muted, fontSize = 14.sp)
        LazyColumn(Modifier.heightIn(max = maxListHeight), state = list, verticalArrangement = Arrangement.spacedBy(3.dp)) {
            itemsIndexed(rows) { index, row ->
                when (row) {
                    is PanelRow.Header -> {
                        Text(
                            row.title,
                            color = CineColors.Muted,
                            fontSize = 11.sp,
                            letterSpacing = 1.sp,
                            fontWeight = FontWeight.Bold,
                            modifier = Modifier.padding(start = 14.dp, top = if (index == 0) 0.dp else 8.dp, bottom = 2.dp),
                        )
                    }
                    is PanelRow.Option -> {
                        var focused by remember { mutableStateOf(false) }
                        val tint = if (focused) Color.Black else if (row.selected) Color.White else subtle
                        Row(Modifier.fillMaxWidth()
                            .then(if (initial != null && index == selected) Modifier.focusRequester(initial) else Modifier)
                            .onFocusChanged { focused = it.isFocused }
                            .clip(RoundedCornerShape(6.dp)).background(when {
                                focused -> Color.White
                                row.selected -> Color.White.copy(.11f)
                                else -> Color.Transparent
                            })
                            .clickable(onClick = row.select).padding(horizontal = 14.dp, vertical = 10.dp),
                            verticalAlignment = Alignment.CenterVertically) {
                            Text(row.label, color = tint, modifier = Modifier.weight(1f), fontSize = 14.sp,
                                fontWeight = if (focused || row.selected) FontWeight.Bold else FontWeight.Normal,
                                maxLines = 1, overflow = TextOverflow.Ellipsis)
                            if (row.selected) Icon(Icons.Default.Check, "Selected", Modifier.size(18.dp), tint)
                        }
                    }
                }
            }
        }
    }
}
