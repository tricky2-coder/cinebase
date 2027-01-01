package com.cinebase.mobile

import androidx.compose.animation.core.withInfiniteAnimationFrameNanos
import androidx.compose.foundation.Canvas
import androidx.compose.foundation.background
import androidx.compose.foundation.border
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.statusBarsPadding
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableLongStateOf
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.geometry.Offset
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.graphics.graphicsLayer
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import com.cinebase.core.data.NewYearDates
import kotlin.math.PI
import kotlin.math.cos
import kotlin.math.sin
import kotlin.random.Random

private const val SHOW_DURATION_MS = 5200L
private const val FADE_LEAD_MS = 850L

private val MOBILE_NY_PALETTES = listOf(
    listOf(Color(0xFFFFD97D), Color(0xFFFFAE42), Color(0xFFFFF8E7)),
    listOf(Color(0xFFFF5E8A), Color(0xFFFFD97D), Color(0xFFFFF0F5)),
    listOf(Color(0xFF5CE1FF), Color(0xFFB8F2FF), Color(0xFFFFFFFF)),
    listOf(Color(0xFFC288FF), Color(0xFFFF70E2), Color(0xFFFFF0FF)),
    listOf(Color(0xFF4DFFB8), Color(0xFFFFD97D), Color(0xFFEFFFF8)),
    listOf(Color(0xFFFF9F43), Color(0xFFFF5252), Color(0xFFFFF3CF)),
    listOf(Color(0xFFFFF0A8), Color(0xFFFFD166), Color(0xFFFFFFFF)),
)

private class PhoneBurst(
    val launchAtMs: Long,
    val centerX: Float,
    val centerY: Float,
    val particles: List<PhoneSpark>,
)

private class PhoneSpark(
    val vx: Float,
    val vy: Float,
    val color: Color,
    val sizeDp: Float,
    val lifeMs: Float,
)

/**
 * Grand New Year celebration matching the website (`public/js/fireworks.js`):
 * runs ONLY on Home right after profile selection, only from Dec 31 to Jan 7,
 * respects "Fewer animations", never intercepts touch input, and cleans up after ~5.2 s.
 */
@Composable
fun NewYearFireworksOverlay(calm: Boolean, onFinished: () -> Unit) {
    val active = remember(calm) { !calm && NewYearDates.isNewYear() }
    if (!active) {
        LaunchedEffect(Unit) { onFinished() }
        return
    }

    val displayYear = remember { NewYearDates.displayYear() }
    val bursts = remember {
        val rng = Random(System.currentTimeMillis())
        val launchTimes = listOf(0L, 420L, 900L, 1450L, 2000L, 2600L, 3200L)
        launchTimes.mapIndexed { idx, t ->
            val palette = MOBILE_NY_PALETTES[idx % MOBILE_NY_PALETTES.size]
            val cx = 0.14f + rng.nextFloat() * 0.72f
            val cy = 0.14f + rng.nextFloat() * 0.34f
            val count = 24 + rng.nextInt(12)
            val sparks = List(count) { i ->
                val angle = (2.0 * PI * i / count) + (rng.nextFloat() - 0.5f) * 0.18
                val speed = 0.18f + rng.nextFloat() * 0.28f
                PhoneSpark(
                    vx = (cos(angle) * speed).toFloat(),
                    vy = (sin(angle) * speed).toFloat(),
                    color = palette[rng.nextInt(palette.size)],
                    sizeDp = 1.6f + rng.nextFloat() * 2.0f,
                    lifeMs = 1150f + rng.nextFloat() * 600f,
                )
            }
            PhoneBurst(t, cx, cy, sparks)
        }
    }

    var elapsedMs by remember { mutableLongStateOf(0L) }
    var visible by remember { mutableStateOf(true) }

    LaunchedEffect(Unit) {
        val startNanos = withInfiniteAnimationFrameNanos { it }
        while (true) {
            val nowNanos = withInfiniteAnimationFrameNanos { it }
            val ms = ((nowNanos - startNanos) / 1_000_000L).coerceAtLeast(0L)
            elapsedMs = ms
            if (ms >= SHOW_DURATION_MS) {
                visible = false
                onFinished()
                break
            }
        }
    }

    if (!visible) return

    val fade = when {
        elapsedMs < 350L -> elapsedMs / 350f
        elapsedMs > SHOW_DURATION_MS - FADE_LEAD_MS ->
            ((SHOW_DURATION_MS - elapsedMs).toFloat() / FADE_LEAD_MS).coerceIn(0f, 1f)
        else -> 1f
    }

    Box(Modifier.fillMaxSize().graphicsLayer { alpha = fade }) {
        Canvas(Modifier.fillMaxSize()) {
            val w = size.width
            val h = size.height
            for (burst in bursts) {
                val age = elapsedMs - burst.launchAtMs
                if (age < 0L) continue
                val ox = burst.centerX * w
                val oy = burst.centerY * h
                for (spark in burst.particles) {
                    val t = age / spark.lifeMs
                    if (t >= 1f) continue
                    val sec = age / 1000f
                    val drag = 1f - 0.35f * t
                    val px = ox + spark.vx * w * sec * drag
                    val py = oy + spark.vy * h * sec * drag + 0.08f * h * sec * sec
                    val a = (1f - t * t).coerceIn(0f, 1f)
                    drawCircle(
                        color = spark.color.copy(alpha = a),
                        radius = spark.sizeDp.dp.toPx() * (1f - 0.35f * t),
                        center = Offset(px, py),
                    )
                }
            }
        }

        val bannerAlpha = when {
            elapsedMs < 400L -> elapsedMs / 400f
            elapsedMs > SHOW_DURATION_MS - FADE_LEAD_MS ->
                ((SHOW_DURATION_MS - elapsedMs).toFloat() / FADE_LEAD_MS).coerceIn(0f, 1f)
            else -> 1f
        }
        Row(
            modifier = Modifier
                .align(Alignment.TopCenter)
                .statusBarsPadding()
                .padding(top = 18.dp)
                .graphicsLayer { alpha = bannerAlpha }
                .background(Color(0xC20E0E14), RoundedCornerShape(999.dp))
                .border(1.dp, Color(0x55FFD97D), RoundedCornerShape(999.dp))
                .padding(horizontal = 18.dp, vertical = 9.dp),
            horizontalArrangement = Arrangement.spacedBy(8.dp),
            verticalAlignment = Alignment.CenterVertically,
        ) {
            Text("✦", color = Color(0xFFFFD97D), fontSize = 14.sp)
            Text(
                "Happy New Year $displayYear",
                color = Color(0xFFFFF8E7),
                fontSize = 14.sp,
                fontWeight = FontWeight.SemiBold,
                letterSpacing = 0.3.sp,
            )
            Text("✦", color = Color(0xFFFFD97D), fontSize = 14.sp)
        }
    }
}
