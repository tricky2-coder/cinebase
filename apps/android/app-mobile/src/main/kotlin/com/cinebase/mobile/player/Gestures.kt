package com.cinebase.mobile.player

import android.app.Activity
import android.os.SystemClock
import androidx.compose.animation.AnimatedVisibility
import androidx.compose.animation.core.Animatable
import androidx.compose.animation.core.LinearOutSlowInEasing
import androidx.compose.animation.core.tween
import androidx.compose.animation.fadeIn
import androidx.compose.animation.fadeOut
import androidx.compose.foundation.background
import androidx.compose.foundation.gestures.awaitEachGesture
import androidx.compose.foundation.gestures.awaitFirstDown
import androidx.compose.foundation.gestures.calculateZoom
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.WindowInsets
import androidx.compose.foundation.layout.fillMaxHeight
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.safeDrawing
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.layout.systemGestures
import androidx.compose.foundation.layout.width
import androidx.compose.foundation.layout.windowInsetsPadding
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.automirrored.rounded.VolumeOff
import androidx.compose.material.icons.automirrored.rounded.VolumeUp
import androidx.compose.material.icons.rounded.BrightnessMedium
import androidx.compose.material.icons.rounded.FastForward
import androidx.compose.material.icons.rounded.FastRewind
import androidx.compose.material.icons.rounded.Fullscreen
import androidx.compose.material.icons.rounded.FullscreenExit
import androidx.compose.material3.Icon
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableIntStateOf
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.rememberCoroutineScope
import androidx.compose.runtime.rememberUpdatedState
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.draw.drawBehind
import androidx.compose.ui.geometry.Offset
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.graphics.vector.ImageVector
import androidx.compose.ui.hapticfeedback.HapticFeedbackType
import androidx.compose.ui.input.pointer.PointerEvent
import androidx.compose.ui.input.pointer.pointerInput
import androidx.compose.ui.input.pointer.positionChange
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.platform.LocalDensity
import androidx.compose.ui.platform.LocalHapticFeedback
import androidx.compose.ui.platform.LocalLayoutDirection
import androidx.compose.ui.semantics.CustomAccessibilityAction
import androidx.compose.ui.semantics.contentDescription
import androidx.compose.ui.semantics.customActions
import androidx.compose.ui.semantics.onClick
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.unit.dp
import kotlinx.coroutines.Job
import kotlinx.coroutines.delay
import kotlinx.coroutines.launch
import kotlin.math.abs

private enum class Finger { UNDECIDED, NOTHING, BRIGHTNESS, VOLUME, PINCH, HOLD }
private class Hint(val icon: ImageVector, val text: String?, val level: Float?)

/** Everything fingers do on the picture itself: tap, double tap, drag, pinch and hold. Lies below the buttons. */
@Composable
fun Gestures(vm: PhonePlayerViewModel, activity: Activity?, locked: Boolean, fill: Boolean, onFill: (Boolean) -> Unit, onTap: () -> Unit) {
    val scope = rememberCoroutineScope()
    val context = LocalContext.current
    val haptics = LocalHapticFeedback.current
    val levels = remember { Levels(activity, context) }
    val taps = remember { Taps() }
    var single by remember { mutableStateOf<Job?>(null) }
    var hint by remember { mutableStateOf<Hint?>(null) }
    var hintIsHeld by remember { mutableStateOf(false) }
    var jump by remember { mutableIntStateOf(0) }
    var jumpAt by remember { mutableStateOf(Offset.Zero) }
    var jumps by remember { mutableIntStateOf(0) }
    val tapped by rememberUpdatedState(onTap)
    val filled by rememberUpdatedState(fill)
    val setFill by rememberUpdatedState(onFill)

    // The system's own swipes start here: they must not change the volume
    val density = LocalDensity.current
    val direction = LocalLayoutDirection.current
    val edges = WindowInsets.systemGestures
    val least = with(density) { 24.dp.toPx() }

    LaunchedEffect(hint, hintIsHeld) { if (hint != null && !hintIsHeld) { delay(700); hint = null } }
    LaunchedEffect(jumps) { if (jumps > 0) { delay(750); jump = 0 } }

    fun showFill(on: Boolean) { setFill(on); hint = Hint(if (on) Icons.Rounded.Fullscreen else Icons.Rounded.FullscreenExit, if (on) "Fill screen" else "Original size", null) }

    Box(
        Modifier.fillMaxSize()
            .semantics {
                contentDescription = if (locked) "Video, locked" else "Video"
                onClick(if (locked) "show the unlock button" else "show or hide the controls") { tapped(); true }
                if (!locked) customActions = listOf(CustomAccessibilityAction(if (filled) "Show the original size" else "Fill the screen") { showFill(!filled); true })
            }
            .pointerInput(locked) {
                awaitEachGesture {
                    val down = awaitFirstDown()
                    val start = down.position
                    val inEdge = start.y < maxOf(edges.getTop(density).toFloat(), least) || start.y > size.height - maxOf(edges.getBottom(density).toFloat(), least) ||
                        start.x < maxOf(edges.getLeft(density, direction).toFloat(), least) || start.x > size.width - maxOf(edges.getRight(density, direction).toFloat(), least)
                    var finger = if (locked) Finger.NOTHING else Finger.UNDECIDED
                    var up = false
                    var moved = false
                    var zoom = 1f

                    fun take(ev: PointerEvent) {
                        val on = ev.changes.filter { it.pressed }
                        if (on.isEmpty()) { up = true; return }
                        val at = on.first()
                        if ((at.position - start).getDistance() > viewConfiguration.touchSlop) moved = true
                        if (on.size > 1 && !locked && finger != Finger.HOLD) finger = Finger.PINCH
                        when (finger) {
                            Finger.UNDECIDED -> if (moved) {
                                val d = at.position - start
                                finger = when {
                                    inEdge || abs(d.y) < abs(d.x) * 1.3f -> Finger.NOTHING
                                    start.x < size.width / 2 -> Finger.BRIGHTNESS
                                    else -> Finger.VOLUME
                                }
                                if (finger != Finger.NOTHING) { levels.begin(); hintIsHeld = true }
                            }
                            Finger.BRIGHTNESS, Finger.VOLUME -> {
                                val by = -at.positionChange().y / (size.height * .75f)
                                hint = if (finger == Finger.BRIGHTNESS) Hint(Icons.Rounded.BrightnessMedium, null, levels.brightness(by))
                                else levels.volume(by).let { Hint(if (it <= 0f) Icons.AutoMirrored.Rounded.VolumeOff else Icons.AutoMirrored.Rounded.VolumeUp, null, it) }
                            }
                            Finger.PINCH -> {
                                zoom *= ev.calculateZoom()
                                if (zoom > 1.12f && !filled) { showFill(true); zoom = 1f } else if (zoom < .89f && filled) { showFill(false); zoom = 1f }
                            }
                            else -> Unit
                        }
                        ev.changes.forEach { it.consume() }
                    }

                    try {
                        val decided = withTimeoutOrNull(viewConfiguration.longPressTimeoutMillis) {
                            while (!up && finger == Finger.UNDECIDED) take(awaitPointerEvent())
                            true
                        }
                        if (decided == null) {
                            finger = Finger.HOLD
                            if (vm.fast(true)) { haptics.performHapticFeedback(HapticFeedbackType.LongPress); hintIsHeld = true; hint = Hint(Icons.Rounded.FastForward, "2x speed", null) }
                        }
                        while (!up) take(awaitPointerEvent())
                    } finally {
                        if (finger == Finger.HOLD) vm.fast(false)
                        hintIsHeld = false
                    }
                    if (moved || (finger != Finger.UNDECIDED && !(locked && finger == Finger.NOTHING))) return@awaitEachGesture
                    if (locked) { tapped(); return@awaitEachGesture }

                    val side = when { start.x < size.width * .36f -> Side.LEFT; start.x > size.width * .64f -> Side.RIGHT; else -> Side.CENTRE }
                    val total = taps.tap(side, SystemClock.elapsedRealtime())
                    single?.cancel()
                    if (total != 0) {
                        vm.seekBy(if (total < 0) -10_000L else 10_000L)
                        jump = total; jumpAt = start; jumps++
                    } else if (side == Side.CENTRE) tapped()
                    // It may become a double tap
                    else single = scope.launch { delay(290); tapped() }
                }
            },
    ) {
        JumpMark(jump.coerceAtMost(0), jumpAt, jumps, Modifier.align(Alignment.CenterStart))
        JumpMark(jump.coerceAtLeast(0), jumpAt, jumps, Modifier.align(Alignment.CenterEnd))
        AnimatedVisibility(hint != null, Modifier.align(Alignment.TopCenter), enter = fadeIn(tween(100)), exit = fadeOut(tween(250))) {
            val h = remember { mutableStateOf<Hint?>(null) }.apply { if (hint != null) value = hint }.value ?: return@AnimatedVisibility
            Row(
                Modifier.windowInsetsPadding(WindowInsets.safeDrawing).padding(top = 20.dp).background(Color(0xCC18181C), CircleShape).padding(horizontal = 16.dp, vertical = 10.dp),
                Arrangement.spacedBy(10.dp), Alignment.CenterVertically,
            ) {
                Icon(h.icon, null, Modifier.size(22.dp), tint = Color.White)
                if (h.text != null) Text(h.text, style = MaterialTheme.typography.titleSmall, color = Color.White)
                if (h.level != null) Box(Modifier.width(120.dp).height(4.dp).clip(CircleShape).background(Color.White.copy(alpha = .3f))) {
                    Box(Modifier.fillMaxWidth(h.level).height(4.dp).background(Color.White))
                }
            }
        }
    }
}

/** The half circle with "+20 s" and a ripple from the finger. */
@Composable
private fun JumpMark(seconds: Int, at: Offset, count: Int, modifier: Modifier) {
    AnimatedVisibility(seconds != 0, modifier.fillMaxHeight().fillMaxWidth(.36f), enter = fadeIn(tween(80)), exit = fadeOut(tween(300))) {
        var shown by remember { mutableIntStateOf(seconds) }
        if (seconds != 0) shown = seconds
        val back = shown < 0
        val ripple = remember { Animatable(0f) }
        LaunchedEffect(count) { ripple.snapTo(0f); ripple.animateTo(1f, tween(450, easing = LinearOutSlowInEasing)) }
        Box(
            Modifier.fillMaxSize().clip(if (back) RoundedCornerShape(topEndPercent = 100, bottomEndPercent = 100) else RoundedCornerShape(topStartPercent = 100, bottomStartPercent = 100))
                .background(Color.Black.copy(alpha = .42f))
                .drawBehind {
                    // The finger's place is measured on the whole screen
                    val left = if (back) 0f else size.width / .36f * .64f
                    drawCircle(Color.White.copy(alpha = .3f * (1 - ripple.value)), radius = size.height * ripple.value, center = Offset(at.x - left, at.y))
                },
            contentAlignment = Alignment.Center,
        ) {
            Column(horizontalAlignment = Alignment.CenterHorizontally, verticalArrangement = Arrangement.spacedBy(4.dp)) {
                Icon(if (back) Icons.Rounded.FastRewind else Icons.Rounded.FastForward, null, Modifier.size(36.dp), tint = Color.White)
                Text(if (back) "−${-shown} s" else "+$shown s", style = MaterialTheme.typography.titleMedium, color = Color.White)
            }
        }
    }
}
