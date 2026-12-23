package com.cinebase.feature.player

import androidx.compose.animation.animateColorAsState
import androidx.compose.animation.core.tween
import androidx.compose.foundation.Canvas
import androidx.compose.foundation.background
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
import com.cinebase.core.ui.CineColors
import com.cinebase.core.ui.ReduceMotion

internal enum class Menu { LANGUAGES, SETTINGS }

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
                if (state.audioTracks.isNotEmpty() || state.textTracks.isNotEmpty()) {
                    Action("Audio & subtitles", { onMenu(Menu.LANGUAGES) }) { tint ->
                        Canvas(Modifier.size(18.dp, 14.dp)) {
                            drawRoundRect(tint, cornerRadius = CornerRadius(2.dp.toPx()), style = Stroke(1.5.dp.toPx()))
                            for (y in listOf(.43f, .68f)) drawLine(tint,
                                Offset(size.width * .2f, size.height * y),
                                Offset(size.width * .8f, size.height * y), 1.4.dp.toPx())
                        }
                    }
                }
                Action(if (state.speed == 1f) "Settings" else "Settings  ·  ${state.speed}×",
                    { onMenu(Menu.SETTINGS) }) { tint ->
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
private fun Action(label: String, onClick: () -> Unit, icon: @Composable (Color) -> Unit) {
    var focused by remember { mutableStateOf(false) }
    val background by animateColorAsState(if (focused) Color.White else Color(0x4D68686D),
        tween(if (ReduceMotion.current) 0 else 110), label = "action")
    val tint = if (focused) Color.Black else Color.White
    Row(Modifier.onFocusChanged { focused = it.isFocused }.clip(RoundedCornerShape(7.dp))
        .background(background).clickable(onClick = onClick).padding(horizontal = 14.dp, vertical = 10.dp),
        verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(8.dp)) {
        Box(Modifier.height(18.dp), contentAlignment = Alignment.Center) { icon(tint) }
        Text(label, color = tint, fontWeight = FontWeight.SemiBold, fontSize = 13.sp)
    }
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

private class Choice(val label: String, val selected: Boolean, val select: () -> Unit)

@Composable
internal fun OptionsPanel(
    menu: Menu,
    state: PlayerUiState,
    onSelectTrack: (Int, String?) -> Unit,
    onSelectSource: (PlaybackSource) -> Unit,
    onSelectSpeed: (Float) -> Unit,
    onClose: () -> Unit,
) {
    val languages = menu == Menu.LANGUAGES
    val left = if (languages) state.audioTracks.mapIndexed { index, track ->
        val label = track.label.takeIf { it.any(Char::isLetterOrDigit) }
            ?: if (state.audioTracks.size == 1) "Original" else "Audio ${index + 1}"
        Choice(label, track.selected) { onSelectTrack(C.TRACK_TYPE_AUDIO, track.id) }
    } else listOf(.5f, .75f, 1f, 1.25f, 1.5f, 2f).map {
        Choice(if (it == 1f) "Normal" else "$it×", it == state.speed) { onSelectSpeed(it) }
    }
    val right = if (languages) {
        if (state.textTracks.isEmpty()) emptyList() else
            listOf(Choice("Off", state.textTracks.none { it.selected }) { onSelectTrack(C.TRACK_TYPE_TEXT, null) }) +
                state.textTracks.map { Choice(it.label, it.selected) { onSelectTrack(C.TRACK_TYPE_TEXT, it.id) } }
    } else state.sources.map {
        Choice(it.label, it == state.current) { if (it == state.current) onClose() else onSelectSource(it) }
    }
    val initial = remember { FocusRequester() }
    val startRight = languages && right.isNotEmpty()
    Box(Modifier.fillMaxSize().background(Color.Black.copy(.48f)), contentAlignment = Alignment.BottomCenter) {
        Column(Modifier.fillMaxWidth().background(Color(0xF50D0D11))
            .padding(horizontal = 56.dp, vertical = 26.dp)) {
            Row(Modifier.fillMaxWidth(), horizontalArrangement = Arrangement.spacedBy(40.dp)) {
                Choices(if (languages) "Audio" else "Playback speed", left,
                    if (!startRight) initial else null, Modifier.weight(1f))
                Choices(if (languages) "Subtitles" else "Server", right,
                    if (startRight) initial else null, Modifier.weight(1f))
            }
            Row(Modifier.padding(top = 12.dp), verticalAlignment = Alignment.CenterVertically) {
                Action("Back to video", onClose) { Icon(Icons.Default.ArrowBack, null, Modifier.size(17.dp), it) }
            }
        }
    }
    LaunchedEffect(Unit) { initial.requestFocus() }
}

@Composable
private fun Choices(title: String, choices: List<Choice>, initial: FocusRequester?, modifier: Modifier) {
    val selected = choices.indexOfFirst { it.selected }.coerceAtLeast(0)
    val list = rememberLazyListState(initialFirstVisibleItemIndex = selected)
    Column(modifier) {
        Text(title, fontSize = 19.sp, fontWeight = FontWeight.Bold, modifier = Modifier.padding(bottom = 12.dp))
        if (choices.isEmpty()) Text("Unavailable for this video", color = CineColors.Muted, fontSize = 14.sp)
        LazyColumn(Modifier.heightIn(max = 238.dp), state = list, verticalArrangement = Arrangement.spacedBy(3.dp)) {
            itemsIndexed(choices) { index, choice ->
                var focused by remember { mutableStateOf(false) }
                val tint = if (focused) Color.Black else if (choice.selected) Color.White else subtle
                Row(Modifier.fillMaxWidth()
                    .then(if (initial != null && index == selected) Modifier.focusRequester(initial) else Modifier)
                    .onFocusChanged { focused = it.isFocused }
                    .clip(RoundedCornerShape(6.dp)).background(if (focused) Color.White else Color.Transparent)
                    .clickable(onClick = choice.select).padding(horizontal = 14.dp, vertical = 10.dp),
                    verticalAlignment = Alignment.CenterVertically) {
                    Text(choice.label, color = tint, modifier = Modifier.weight(1f), fontSize = 14.sp,
                        fontWeight = if (focused || choice.selected) FontWeight.Bold else FontWeight.Normal,
                        maxLines = 1, overflow = TextOverflow.Ellipsis)
                    if (choice.selected) Icon(Icons.Default.Check, "Selected", Modifier.size(18.dp), tint)
                }
            }
        }
    }
}
