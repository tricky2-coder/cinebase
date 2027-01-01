package com.cinebase.mobile.player

import androidx.compose.animation.AnimatedVisibility
import androidx.compose.animation.AnimatedVisibilityScope
import androidx.compose.animation.core.animateDpAsState
import androidx.compose.animation.core.animateFloatAsState
import androidx.compose.animation.core.tween
import androidx.compose.animation.fadeIn
import androidx.compose.animation.fadeOut
import androidx.compose.animation.scaleIn
import androidx.compose.animation.slideInVertically
import androidx.compose.animation.slideOutVertically
import androidx.compose.foundation.background
import androidx.compose.foundation.clickable
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.BoxWithConstraints
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.RowScope
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.WindowInsets
import androidx.compose.foundation.layout.defaultMinSize
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.offset
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.safeDrawing
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.layout.widthIn
import androidx.compose.foundation.layout.windowInsetsPadding
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.automirrored.rounded.ArrowBack
import androidx.compose.material.icons.outlined.Lock
import androidx.compose.material.icons.rounded.Dns
import androidx.compose.material.icons.rounded.Forward10
import androidx.compose.material.icons.rounded.Group
import androidx.compose.material.icons.rounded.HighQuality
import androidx.compose.material.icons.rounded.Pause
import androidx.compose.material.icons.rounded.PlayArrow
import androidx.compose.material.icons.rounded.Replay10
import androidx.compose.material.icons.rounded.SkipNext
import androidx.compose.material.icons.rounded.Speed
import androidx.compose.material.icons.rounded.Subtitles
import androidx.compose.material.icons.rounded.VideoLibrary
import androidx.compose.material3.CircularProgressIndicator
import androidx.compose.material3.Icon
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.Slider
import androidx.compose.material3.Text
import androidx.compose.material3.ripple
import androidx.compose.runtime.Composable
import androidx.compose.runtime.derivedStateOf
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableFloatStateOf
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.draw.drawBehind
import androidx.compose.ui.geometry.CornerRadius
import androidx.compose.ui.geometry.Offset
import androidx.compose.ui.geometry.Size
import androidx.compose.ui.graphics.Brush
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.graphics.vector.ImageVector
import androidx.compose.ui.platform.LocalConfiguration
import androidx.compose.ui.semantics.Role
import androidx.compose.ui.semantics.clearAndSetSemantics
import androidx.compose.ui.semantics.contentDescription
import androidx.compose.ui.semantics.heading
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.semantics.stateDescription
import androidx.compose.ui.text.TextStyle
import androidx.compose.ui.text.style.TextAlign
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.Dp
import androidx.compose.ui.unit.IntOffset
import androidx.compose.ui.unit.coerceAtLeast
import androidx.compose.ui.unit.coerceIn
import androidx.compose.ui.unit.dp
import com.cinebase.mobile.ui.Corners
import com.cinebase.mobile.ui.LocalCineTheme
import com.cinebase.mobile.ui.MainButton
import com.cinebase.mobile.ui.Motion
import com.cinebase.mobile.ui.RoundButton
import com.cinebase.mobile.ui.SideButton
import com.cinebase.mobile.ui.Tones
import com.cinebase.mobile.ui.press
import com.cinebase.mobile.ui.rememberTouch

/** Dark at the top and the bottom like on the website, with just enough in the middle for white buttons on a white scene. */
private val shade = Brush.verticalGradient(0f to Color.Black.copy(alpha = .7f), .28f to Color.Black.copy(alpha = .3f), .62f to Color.Black.copy(alpha = .3f), 1f to Color.Black.copy(alpha = .84f))
/** Digits of one width: the time doesn't shake while it counts. */
private val digits: TextStyle @Composable get() = MaterialTheme.typography.titleSmall.copy(fontFeatureSettings = "tnum")

/** Fade with the shade; the bars come from their edges. */
@Composable
fun AnimatedVisibilityScope.Controls(vm: PhonePlayerViewModel, onBack: () -> Unit, onTouch: () -> Unit, onDragging: (Boolean) -> Unit, onLock: () -> Unit, onPanel: (Panel) -> Unit) {
    val clear = Color.Transparent
    Box(Modifier.fillMaxSize().background(shade).windowInsetsPadding(WindowInsets.safeDrawing)) {
        Row(Modifier.fillMaxWidth().animateEnterExit(slideInVertically(Motion.normal()) { -it / 4 }, slideOutVertically(Motion.normal()) { -it / 4 }).padding(8.dp), verticalAlignment = Alignment.CenterVertically) {
            RoundButton(Icons.AutoMirrored.Rounded.ArrowBack, "Back", onBack, back = clear)
            Column(Modifier.weight(1f).padding(horizontal = 8.dp)) {
                Text(vm.detail?.item?.title.orEmpty(), Modifier.semantics { heading() }, style = MaterialTheme.typography.titleMedium, color = Color.White, maxLines = 1, overflow = TextOverflow.Ellipsis)
                vm.subtitle?.let { Text(it, style = MaterialTheme.typography.bodySmall, color = Color.White.copy(alpha = .8f), maxLines = 1, overflow = TextOverflow.Ellipsis) }
            }
            val party = vm.party
            val touch = rememberTouch()
            Row(
                Modifier.press(touch, .9f).defaultMinSize(48.dp, 48.dp).clip(CircleShape).clickable(touch, ripple(), role = Role.Button) { onPanel(Panel.PARTY) }.padding(horizontal = 12.dp)
                    .clearAndSetSemantics { contentDescription = if (party.isOn) "Watch party, ${party.people.size.coerceAtLeast(1)} watching" else "Watch party" },
                Arrangement.spacedBy(6.dp, Alignment.CenterHorizontally), Alignment.CenterVertically,
            ) {
                val ink = if (party.isOn) LocalCineTheme.current.accent else Color.White
                Icon(Icons.Rounded.Group, null, Modifier.size(24.dp), tint = ink)
                if (party.isOn) Text("${party.people.size.coerceAtLeast(1)}", style = MaterialTheme.typography.titleSmall, color = ink)
            }
            RoundButton(Icons.Outlined.Lock, "Lock the screen", onLock, back = clear)
        }

        // Room for three big buttons on the narrowest phone
        Row(Modifier.align(Alignment.Center), Arrangement.spacedBy(if (LocalConfiguration.current.screenWidthDp >= 380) 36.dp else 20.dp), Alignment.CenterVertically) {
            RoundButton(Icons.Rounded.Replay10, "Back 10 seconds", { vm.seekBy(-10_000); onTouch() }, size = 72.dp, back = clear)
            Box(contentAlignment = Alignment.Center) {
                RoundButton(if (vm.isGoing) Icons.Rounded.Pause else Icons.Rounded.PlayArrow, if (vm.isGoing) "Pause" else "Play", { vm.toggle(); onTouch() }, size = 96.dp, back = clear)
                Buffering(vm.isBuffering, 80.dp)
            }
            RoundButton(Icons.Rounded.Forward10, "Forward 10 seconds", { vm.seekBy(10_000); onTouch() }, size = 72.dp, back = clear)
        }

        Column(Modifier.align(Alignment.BottomCenter).fillMaxWidth().animateEnterExit(slideInVertically(Motion.normal()) { it / 5 }, slideOutVertically(Motion.normal()) { it / 5 }).padding(horizontal = 16.dp, vertical = 4.dp)) {
            SeekBar(vm, onDragging)
            val config = LocalConfiguration.current
            // Beside the icon when there is room for it in the chosen letter size, otherwise below
            val wide = config.screenWidthDp / config.fontScale >= 600
            Row(Modifier.fillMaxWidth(), if (wide) Arrangement.SpaceEvenly else Arrangement.Start, if (wide) Alignment.CenterVertically else Alignment.Top) {
                val speed = vm.speed
                Labelled(Icons.Rounded.Speed, if (speed == 1f) "Speed" else "Speed (${speedLabel(speed)})", wide) { onPanel(Panel.SPEED) }
                if (vm.detail?.isSeries == true) Labelled(Icons.Rounded.VideoLibrary, "Episodes", wide) { onPanel(Panel.EPISODES) }
                if (vm.sources.size > 1) Labelled(Icons.Rounded.Dns, "Server", wide) { onPanel(Panel.SERVERS) }
                Labelled(Icons.Rounded.Subtitles, "Subtitles & audio", wide) { onPanel(Panel.TRACKS) }
                Labelled(Icons.Rounded.HighQuality, if (vm.activeQuality == "Auto") "Quality" else vm.activeQuality, wide) { onPanel(Panel.QUALITY) }
                if (vm.next != null) Labelled(Icons.Rounded.SkipNext, "Next episode", wide) { vm.playNext() }
            }
        }
    }
}

/** Only when it takes a moment: a short jump must not flash a wheel. */
@Composable
fun Buffering(shown: Boolean, size: Dp, modifier: Modifier = Modifier) = AnimatedVisibility(shown, modifier, enter = fadeIn(tween(200, delayMillis = 250)), exit = fadeOut(Motion.quick())) {
    CircularProgressIndicator(Modifier.size(size), color = Color.White, strokeWidth = 3.dp)
}

fun speedLabel(speed: Float): String = (if (speed % 1f == 0f) speed.toInt().toString() else speed.toString()) + "x"

@Composable
private fun RowScope.Labelled(icon: ImageVector, text: String, wide: Boolean, onClick: () -> Unit) {
    val source = rememberTouch()
    val touch = (if (wide) Modifier else Modifier.weight(1f)).press(source).clip(RoundedCornerShape(Corners.Panel)).clickable(source, ripple(), role = Role.Button, onClick = onClick).defaultMinSize(minHeight = 48.dp).padding(horizontal = if (wide) 12.dp else 2.dp, vertical = 6.dp)
    if (wide) Row(touch, Arrangement.spacedBy(8.dp), Alignment.CenterVertically) {
        Icon(icon, null, Modifier.size(24.dp), tint = Color.White)
        Text(text, style = MaterialTheme.typography.titleSmall, color = Color.White, maxLines = 1)
    } else Column(touch, Arrangement.spacedBy(3.dp), Alignment.CenterHorizontally) {
        Icon(icon, null, Modifier.size(24.dp), tint = Color.White)
        Text(text, style = MaterialTheme.typography.labelMedium, color = Color.White, maxLines = 2, textAlign = TextAlign.Center, overflow = TextOverflow.Ellipsis)
    }
}

@Composable
private fun SeekBar(vm: PhonePlayerViewModel, onDragging: (Boolean) -> Unit) {
    /** Where the finger is, 0..1; negative when it isn't there. */
    var drag by remember { mutableFloatStateOf(-1f) }
    // Until the player has got there, the thumb stays where it was let go
    var held by remember { mutableStateOf(false) }
    val length = vm.duration.coerceAtLeast(1)
    // Once a second is enough for the words; the bar itself reads the exact place while it is drawn
    val seconds by remember(vm) { derivedStateOf { vm.position / 1000 * 1000 } }
    val shown = if (drag >= 0) (drag * length).toLong() else seconds
    val value = if (drag >= 0) drag else (seconds.toFloat() / length).coerceIn(0f, 1f)
    val grown = animateFloatAsState(if (drag >= 0) 1f else 0f, Motion.quick(), label = "bar")
    val accent = LocalCineTheme.current.accent

    Row(verticalAlignment = Alignment.CenterVertically) {
        Text(clock(shown), Modifier.clearAndSetSemantics { }.padding(end = 10.dp), style = digits, color = Color.White, maxLines = 1)
        BoxWithConstraints(Modifier.weight(1f)) {
            val w = maxWidth
            Slider(
                value = value,
                onValueChange = { drag = it; if (!held) { held = true; onDragging(true) } },
                onValueChangeFinished = { if (drag >= 0) vm.seekTo((drag * length).toLong()); drag = -1f; held = false; onDragging(false) },
                modifier = Modifier.fillMaxWidth().height(48.dp).semantics { contentDescription = "Position"; stateDescription = "${spoken(shown)} of ${spoken(length)}" },
                thumb = { Spacer(Modifier.size(THUMB, 48.dp)) },
                track = {
                    Spacer(Modifier.fillMaxWidth().height(THUMB).drawBehind {
                        val whole = vm.duration.coerceAtLeast(1).toFloat()
                        val at = if (drag >= 0) drag else (vm.position / whole).coerceIn(0f, 1f)
                        val thick = (4 + 3 * grown.value).dp.toPx()
                        val r = CornerRadius(thick / 2)
                        fun part(color: Color, to: Float) = drawRoundRect(color, Offset(0f, (size.height - thick) / 2), Size(size.width * to, thick), r)
                        part(Color.White.copy(alpha = .28f), 1f)
                        part(Color.White.copy(alpha = .3f), (vm.buffered / whole).coerceIn(0f, 1f))
                        part(accent, at)
                        drawCircle(accent, (7 + 3 * grown.value).dp.toPx(), Offset(size.width * at, size.height / 2))
                    })
                },
            )
            TimeBubble(drag, length, w)
        }
        Text("−" + clock(length - shown), Modifier.padding(start = 10.dp).semantics { contentDescription = "${spoken(length - shown)} left" }, style = digits, color = Color.White, maxLines = 1)
    }
}

private val THUMB = 20.dp

/** The time under the finger; [drag] as in [SeekBar]. Never past the ends of the bar. */
@Composable
private fun TimeBubble(drag: Float, length: Long, w: Dp) {
    var last by remember { mutableFloatStateOf(0f) }
    if (drag >= 0) last = drag
    AnimatedVisibility(
        drag >= 0, Modifier.offset { IntOffset(((w - THUMB) * last + THUMB / 2 - 44.dp).coerceIn(0.dp, (w - 88.dp).coerceAtLeast(0.dp)).roundToPx(), -38.dp.roundToPx()) },
        enter = fadeIn(Motion.quick()) + scaleIn(Motion.quick(), .8f), exit = fadeOut(Motion.quick()),
    ) {
        Text(
            clock((last * length).toLong()),
            Modifier.widthIn(min = 88.dp).clearAndSetSemantics { }.background(Tones.Panel, RoundedCornerShape(Corners.Small)).padding(horizontal = 10.dp, vertical = 6.dp),
            style = digits, color = Color.White, textAlign = TextAlign.Center, maxLines = 1,
        )
    }
}

private val arrive = fadeIn(Motion.normal()) + slideInVertically(Motion.normal()) { it / 3 }

/** "Skip intro" and the next episode: they show whether the buttons do or not. */
@Composable
fun Offers(vm: PhonePlayerViewModel, controls: Boolean, modifier: Modifier) {
    val lift = animateDpAsState(if (controls) 112.dp else 0.dp, Motion.normal(), label = "lift")
    Box(modifier.windowInsetsPadding(WindowInsets.safeDrawing).padding(end = 16.dp, bottom = 20.dp).offset { IntOffset(0, -lift.value.roundToPx()) }, contentAlignment = Alignment.BottomEnd) {
        val skip = vm.skip
        AnimatedVisibility(skip != null && !vm.showsNext, enter = arrive, exit = fadeOut(Motion.quick())) {
            val label = remember { mutableStateOf("") }.apply { if (skip != null) value = skip.label }.value
            MainButton(label, vm::skipNow, icon = Icons.Rounded.SkipNext)
        }
        AnimatedVisibility(vm.showsNext, enter = arrive, exit = fadeOut(Motion.quick())) {
            val next = vm.next
            val name = remember { mutableStateOf("") }.apply {
                if (next != null) value = if (vm.isAnimeTitle) "Episode ${next.episode}" else "S${next.season ?: 1} E${next.episode}"
            }.value
            Column(Modifier.widthIn(max = 340.dp).background(Tones.Panel, RoundedCornerShape(Corners.Panel)).padding(12.dp), Arrangement.spacedBy(10.dp)) {
                Text(vm.countdown?.let { "$name in $it s" } ?: "Up next: $name", Modifier.padding(horizontal = 4.dp), style = MaterialTheme.typography.titleSmall, color = Color.White)
                Row(horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                    MainButton("Play now", vm::playNext, Modifier.weight(1f, fill = false))
                    SideButton("Cancel", vm::keepWatching, Modifier.weight(1f, fill = false))
                }
            }
        }
    }
}
