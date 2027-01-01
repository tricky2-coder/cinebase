package com.cinebase.mobile.home

import android.graphics.Paint
import androidx.compose.foundation.Canvas
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.mutableFloatStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.withFrameNanos
import androidx.compose.ui.Modifier
import androidx.compose.ui.graphics.drawscope.drawIntoCanvas
import androidx.compose.ui.graphics.graphicsLayer
import androidx.compose.ui.graphics.nativeCanvas
import androidx.compose.ui.unit.dp
import kotlin.math.sin
import kotlin.random.Random

/** Flakes of one size: they share a paint, so a layer is one draw call. */
private class Flakes(count: Int, val size: Float, val speed: Float, alpha: Int, seed: Int) {
    private val rnd = Random(seed)
    val x = FloatArray(count) { rnd.nextFloat() }
    val y = FloatArray(count) { rnd.nextFloat() }
    val sway = FloatArray(count) { rnd.nextFloat() * 6.28f }
    val points = FloatArray(count * 2)
    val paint = Paint(Paint.ANTI_ALIAS_FLAG).apply { color = android.graphics.Color.WHITE; this.alpha = alpha; strokeCap = Paint.Cap.ROUND }
}

/** Light snow. Only the drawing follows the clock: nothing recomposes, and it stands still unless [falling]. */
@Composable
internal fun Snow(falling: Boolean, modifier: Modifier = Modifier) {
    val seconds = remember { mutableFloatStateOf(0f) }
    val layers = remember { listOf(Flakes(26, 2f, .035f, 120, 1), Flakes(18, 3.2f, .055f, 165, 2), Flakes(9, 4.6f, .08f, 210, 3)) }
    LaunchedEffect(falling) {
        if (!falling) return@LaunchedEffect
        var last = withFrameNanos { it }
        while (true) withFrameNanos { now ->
            seconds.floatValue += ((now - last) / 1e9f).coerceAtMost(.1f)
            last = now
        }
    }
    // A layer of its own: a new frame of snow does not draw the artwork's commands again
    Canvas(modifier.graphicsLayer()) {
        val t = seconds.floatValue
        val drift = 14.dp.toPx()
        drawIntoCanvas { canvas ->
            for (l in layers) {
                for (i in l.x.indices) {
                    l.points[i * 2] = l.x[i] * size.width + sin(t * .7f + l.sway[i]) * drift
                    l.points[i * 2 + 1] = ((l.y[i] + t * l.speed) % 1f) * (size.height + 20f) - 10f
                }
                l.paint.strokeWidth = l.size.dp.toPx()
                canvas.nativeCanvas.drawPoints(l.points, l.paint)
            }
        }
    }
}
