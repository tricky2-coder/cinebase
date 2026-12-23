package com.cinebase.mobile.player

import androidx.compose.animation.AnimatedVisibility
import androidx.compose.animation.fadeIn
import androidx.compose.animation.fadeOut
import androidx.compose.foundation.background
import androidx.compose.foundation.clickable
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.BoxWithConstraints
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.RowScope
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
import androidx.compose.material.icons.rounded.Forward10
import androidx.compose.material.icons.rounded.Group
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
import androidx.compose.runtime.Composable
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
import androidx.compose.ui.text.style.TextAlign
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.dp
import com.cinebase.mobile.ui.LocalCineTheme
import com.cinebase.mobile.ui.MainButton
import com.cinebase.mobile.ui.RoundButton
import com.cinebase.mobile.ui.SideButton

private val shade = Brush.verticalGradient(0f to Color.Black.copy(alpha = .72f), .3f to Color.Black.copy(alpha = .38f), .6f to Color.Black.copy(alpha = .38f), 1f to Color.Black.copy(alpha = .82f))

@Composable
fun Controls(vm: PhonePlayerViewModel, onBack: () -> Unit, onTouch: () -> Unit, onDragging: (Boolean) -> Unit, onLock: () -> Unit, onPanel: (Panel) -> Unit) {
    val clear = Color.Transparent
    Box(Modifier.fillMaxSize().background(shade).windowInsetsPadding(WindowInsets.safeDrawing)) {
        Row(Modifier.fillMaxWidth().padding(horizontal = 8.dp, vertical = 6.dp), verticalAlignment = Alignment.CenterVertically) {
            RoundButton(Icons.AutoMirrored.Rounded.ArrowBack, "Back", onBack, back = clear)
            Column(Modifier.weight(1f).padding(horizontal = 8.dp)) {
                Text(vm.detail?.item?.title.orEmpty(), Modifier.semantics { heading() }, style = MaterialTheme.typography.titleMedium, color = Color.White, maxLines = 1, overflow = TextOverflow.Ellipsis)
                vm.subtitle?.let { Text(it, style = MaterialTheme.typography.bodySmall, color = Color.White.copy(alpha = .8f), maxLines = 1, overflow = TextOverflow.Ellipsis) }
            }
            val party = vm.party
            Row(
                Modifier.defaultMinSize(48.dp, 48.dp).clip(CircleShape).clickable(role = Role.Button) { onPanel(Panel.PARTY) }.padding(horizontal = 12.dp)
                    .clearAndSetSemantics { contentDescription = if (party.isOn) "Watch party, ${party.people.size.coerceAtLeast(1)} watching" else "Watch party" },
                Arrangement.spacedBy(6.dp, Alignment.CenterHorizontally), Alignment.CenterVertically,
            ) {
                val ink = if (party.isOn) LocalCineTheme.current.accent else Color.White
                Icon(Icons.Rounded.Group, null, Modifier.size(24.dp), tint = ink)
                if (party.isOn) Text("${party.people.size.coerceAtLeast(1)}", style = MaterialTheme.typography.titleSmall, color = ink)
            }
            RoundButton(Icons.Outlined.Lock, "Lock the screen", onLock, back = clear)
        }

        Row(Modifier.align(Alignment.Center), Arrangement.spacedBy(36.dp), Alignment.CenterVertically) {
            RoundButton(Icons.Rounded.Replay10, "Back 10 seconds", { vm.seekBy(-10_000); onTouch() }, size = 64.dp, back = clear)
            Box(contentAlignment = Alignment.Center) {
                RoundButton(if (vm.isGoing) Icons.Rounded.Pause else Icons.Rounded.PlayArrow, if (vm.isGoing) "Pause" else "Play", { vm.toggle(); onTouch() }, size = 84.dp, back = clear)
                if (vm.isBuffering) CircularProgressIndicator(Modifier.size(76.dp), color = Color.White, strokeWidth = 3.dp)
            }
            RoundButton(Icons.Rounded.Forward10, "Forward 10 seconds", { vm.seekBy(10_000); onTouch() }, size = 64.dp, back = clear)
        }

        Column(Modifier.align(Alignment.BottomCenter).fillMaxWidth().padding(horizontal = 16.dp, vertical = 4.dp)) {
            SeekBar(vm, onDragging)
            val config = LocalConfiguration.current
            // Beside the icon when there is room for it in the chosen letter size, otherwise below
            val wide = config.screenWidthDp / config.fontScale >= 600
            Row(Modifier.fillMaxWidth(), if (wide) Arrangement.SpaceEvenly else Arrangement.Start, if (wide) Alignment.CenterVertically else Alignment.Top) {
                val speed = vm.speed
                Labelled(Icons.Rounded.Speed, if (speed == 1f) "Speed" else "Speed (${speedLabel(speed)})", wide) { onPanel(Panel.SPEED) }
                if (vm.detail?.isSeries == true) Labelled(Icons.Rounded.VideoLibrary, "Episodes", wide) { onPanel(Panel.EPISODES) }
                Labelled(Icons.Rounded.Subtitles, "Subtitles & audio", wide) { onPanel(Panel.TRACKS) }
                if (vm.next != null) Labelled(Icons.Rounded.SkipNext, "Next episode", wide) { vm.playNext() }
            }
        }
    }
}

fun speedLabel(speed: Float): String = (if (speed % 1f == 0f) speed.toInt().toString() else speed.toString()) + "x"

@Composable
private fun RowScope.Labelled(icon: ImageVector, text: String, wide: Boolean, onClick: () -> Unit) {
    val touch = (if (wide) Modifier else Modifier.weight(1f)).clip(RoundedCornerShape(10.dp)).clickable(role = Role.Button, onClick = onClick).defaultMinSize(minHeight = 48.dp).padding(horizontal = if (wide) 12.dp else 2.dp, vertical = 6.dp)
    if (wide) Row(touch, Arrangement.spacedBy(8.dp), Alignment.CenterVertically) {
        Icon(icon, null, Modifier.size(22.dp), tint = Color.White)
        Text(text, style = MaterialTheme.typography.labelLarge, color = Color.White, maxLines = 1)
    } else Column(touch, Arrangement.spacedBy(3.dp), Alignment.CenterHorizontally) {
        Icon(icon, null, Modifier.size(22.dp), tint = Color.White)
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
    val value = if (drag >= 0) drag else (vm.position.toFloat() / length).coerceIn(0f, 1f)
    val shown = if (drag >= 0) (drag * length).toLong() else vm.position
    val accent = LocalCineTheme.current.accent

    Row(verticalAlignment = Alignment.CenterVertically) {
        BoxWithConstraints(Modifier.weight(1f)) {
            val w = maxWidth
            Slider(
                value = value,
                onValueChange = { drag = it; if (!held) { held = true; onDragging(true) } },
                onValueChangeFinished = { if (drag >= 0) vm.seekTo((drag * length).toLong()); drag = -1f; held = false; onDragging(false) },
                modifier = Modifier.fillMaxWidth().height(48.dp).semantics { contentDescription = "Position"; stateDescription = "${spoken(shown)} of ${spoken(length)}" },
                thumb = { Box(Modifier.size(20.dp, 48.dp), Alignment.Center) { Box(Modifier.size(if (drag >= 0) 20.dp else 14.dp).background(accent, CircleShape)) } },
                track = {
                    Box(Modifier.fillMaxWidth().height(if (drag >= 0) 6.dp else 4.dp).drawBehind {
                        val r = CornerRadius(size.height / 2)
                        drawRoundRect(Color.White.copy(alpha = .28f), cornerRadius = r)
                        drawRoundRect(Color.White.copy(alpha = .35f), size = Size(size.width * (vm.buffered.toFloat() / length).coerceIn(0f, 1f), size.height), cornerRadius = r)
                        drawRoundRect(accent, size = Size(size.width * value, size.height), cornerRadius = r)
                    })
                },
            )
            if (drag >= 0) Text(
                clock(shown),
                Modifier.offset(x = (w - 20.dp) * drag + 10.dp - 44.dp, y = (-34).dp).widthIn(min = 88.dp).clearAndSetSemantics { }
                    .background(Color(0xF0202024), RoundedCornerShape(8.dp)).padding(horizontal = 10.dp, vertical = 5.dp),
                style = MaterialTheme.typography.titleMedium, color = Color.White, textAlign = TextAlign.Center, maxLines = 1,
            )
        }
        Text(clock(length - shown), Modifier.padding(start = 12.dp).semantics { contentDescription = "${spoken(length - shown)} left" }, style = MaterialTheme.typography.labelLarge, color = Color.White, maxLines = 1)
    }
}

/** "Skip intro" and the next episode: they show whether the buttons do or not. */
@Composable
fun Offers(vm: PhonePlayerViewModel, controls: Boolean, modifier: Modifier) {
    Box(modifier.windowInsetsPadding(WindowInsets.safeDrawing).padding(end = 20.dp, bottom = if (controls) 128.dp else 28.dp), contentAlignment = Alignment.BottomEnd) {
        val skip = vm.skip
        AnimatedVisibility(skip != null && !vm.showsNext, enter = fadeIn(), exit = fadeOut()) {
            val label = remember { mutableStateOf("") }.apply { if (skip != null) value = skip.label }.value
            MainButton(label, vm::skipNow, icon = Icons.Rounded.SkipNext)
        }
        AnimatedVisibility(vm.showsNext, enter = fadeIn(), exit = fadeOut()) {
            val next = vm.next
            val name = remember { mutableStateOf("") }.apply {
                if (next != null) value = if (vm.isAnimeTitle) "Episode ${next.episode}" else "S${next.season ?: 1} E${next.episode}"
            }.value
            Column(Modifier.widthIn(max = 340.dp).background(Color(0xF017171B), RoundedCornerShape(16.dp)).padding(14.dp), Arrangement.spacedBy(10.dp)) {
                Text(vm.countdown?.let { "$name in $it s" } ?: "Up next: $name", Modifier.padding(horizontal = 4.dp), style = MaterialTheme.typography.titleSmall, color = Color.White)
                Row(horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                    MainButton("Play now", vm::playNext, Modifier.weight(1f, fill = false))
                    SideButton("Cancel", vm::keepWatching, Modifier.weight(1f, fill = false))
                }
            }
        }
    }
}
