package com.cinebase.feature.player

import androidx.compose.animation.core.LinearEasing
import androidx.compose.animation.core.RepeatMode
import androidx.compose.animation.core.animateFloat
import androidx.compose.animation.core.infiniteRepeatable
import androidx.compose.animation.core.rememberInfiniteTransition
import androidx.compose.animation.core.tween
import androidx.compose.foundation.Canvas
import androidx.compose.foundation.layout.size
import androidx.compose.runtime.Composable
import androidx.compose.runtime.getValue
import androidx.compose.ui.Modifier
import androidx.compose.ui.geometry.CornerRadius
import androidx.compose.ui.geometry.Offset
import androidx.compose.ui.geometry.Size
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.graphics.Path
import androidx.compose.ui.graphics.StrokeCap
import androidx.compose.ui.graphics.StrokeJoin
import androidx.compose.ui.graphics.drawscope.Stroke
import androidx.compose.ui.graphics.drawscope.rotate
import androidx.compose.ui.unit.Dp
import androidx.compose.ui.unit.dp
import com.cinebase.core.ui.ReduceMotion

/** Line icons in the spirit of the SF Symbols the tvOS player uses (drawn, so no icon font is needed). */
internal enum class Glyph { SUBTITLES, AUDIO, SERVER, PLAYBACK, NEXT }

@Composable
internal fun GlyphIcon(glyph: Glyph, tint: Color, modifier: Modifier = Modifier, size: Dp = 18.dp) {
    Canvas(modifier.size(size)) {
        val w = this.size.width
        val h = this.size.height
        val stroke = Stroke(width = w * 0.085f, cap = StrokeCap.Round, join = StrokeJoin.Round)
        when (glyph) {
            // text.bubble
            Glyph.SUBTITLES -> {
                val top = h * 0.14f
                val bottom = h * 0.74f
                drawRoundRect(tint, Offset(w * 0.06f, top), Size(w * 0.88f, bottom - top),
                    CornerRadius(w * 0.2f), style = stroke)
                val tail = Path().apply {
                    moveTo(w * 0.26f, bottom)
                    lineTo(w * 0.22f, h * 0.92f)
                    lineTo(w * 0.42f, bottom)
                }
                drawPath(tail, tint, style = stroke)
                drawLine(tint, Offset(w * 0.27f, h * 0.38f), Offset(w * 0.73f, h * 0.38f), stroke.width, StrokeCap.Round)
                drawLine(tint, Offset(w * 0.27f, h * 0.53f), Offset(w * 0.6f, h * 0.53f), stroke.width, StrokeCap.Round)
            }
            // waveform
            Glyph.AUDIO -> {
                val bars = floatArrayOf(0.30f, 0.62f, 0.92f, 0.52f, 0.78f, 0.36f)
                val gap = w / (bars.size + 1)
                bars.forEachIndexed { i, f ->
                    val x = gap * (i + 1)
                    drawLine(tint, Offset(x, h * (0.5f - f / 2)), Offset(x, h * (0.5f + f / 2)), w * 0.09f, StrokeCap.Round)
                }
            }
            // server.rack: two units, each with a status light and a vent
            Glyph.SERVER -> {
                for (top in floatArrayOf(0.14f, 0.54f)) {
                    drawRoundRect(tint, Offset(w * 0.08f, h * top), Size(w * 0.84f, h * 0.32f),
                        CornerRadius(w * 0.09f), style = stroke)
                    val mid = h * (top + 0.16f)
                    drawCircle(tint, w * 0.055f, Offset(w * 0.26f, mid))
                    drawLine(tint, Offset(w * 0.46f, mid), Offset(w * 0.74f, mid), stroke.width, StrokeCap.Round)
                }
            }
            // gauge.with.needle (playback speed, quality)
            Glyph.PLAYBACK -> {
                drawArc(tint, startAngle = 150f, sweepAngle = 240f, useCenter = false,
                    topLeft = Offset(w * 0.08f, h * 0.1f), size = Size(w * 0.84f, h * 0.84f), style = stroke)
                val c = Offset(w * 0.5f, h * 0.52f)
                drawLine(tint, c, Offset(w * 0.7f, h * 0.32f), stroke.width, StrokeCap.Round)
                drawCircle(tint, w * 0.07f, c)
            }
            // forward.end.fill
            Glyph.NEXT -> {
                val tri = Path().apply {
                    moveTo(w * 0.16f, h * 0.2f)
                    lineTo(w * 0.68f, h * 0.5f)
                    lineTo(w * 0.16f, h * 0.8f)
                    close()
                }
                drawPath(tri, tint)
                drawLine(tint, Offset(w * 0.8f, h * 0.22f), Offset(w * 0.8f, h * 0.78f), w * 0.1f, StrokeCap.Round)
            }
        }
    }
}

/** The circular arrow of the tvOS "skip 10 seconds" indicator (the number is drawn on top). */
@Composable
internal fun SkipArrow(forward: Boolean, tint: Color, modifier: Modifier = Modifier) {
    Canvas(modifier) {
        val w = size.width
        val stroke = w * 0.06f
        val inset = w * 0.12f
        val arcSize = Size(w - inset * 2, w - inset * 2)
        // Open at the top, with the arrowhead pointing the way playback moves
        val start = if (forward) -60f else -120f
        val sweep = if (forward) 300f else -300f
        drawArc(tint, start, sweep, useCenter = false, topLeft = Offset(inset, inset), size = arcSize,
            style = Stroke(stroke, cap = StrokeCap.Round))
        val r = arcSize.width / 2
        val c = Offset(w / 2, w / 2)
        // The arrowhead sits where the arc ends, pointing across the gap at the top
        val angle = Math.toRadians((start + sweep).toDouble())
        val tip = Offset(c.x + r * kotlin.math.cos(angle).toFloat(), c.y + r * kotlin.math.sin(angle).toFloat())
        val dir = if (forward) 1f else -1f
        val head = Path().apply {
            moveTo(tip.x + dir * w * 0.13f, tip.y)
            lineTo(tip.x - dir * w * 0.03f, tip.y - w * 0.11f)
            lineTo(tip.x - dir * w * 0.03f, tip.y + w * 0.11f)
            close()
        }
        drawPath(head, tint)
    }
}

/** tvOS activity indicator: twelve spokes fading round. */
@Composable
internal fun Spinner(modifier: Modifier = Modifier, tint: Color = Color.White) {
    val reduce = ReduceMotion.current
    val step by rememberInfiniteTransition(label = "spinner").animateFloat(
        initialValue = 0f, targetValue = 12f,
        animationSpec = infiniteRepeatable(tween(if (reduce) 6000 else 1000, easing = LinearEasing), RepeatMode.Restart),
        label = "spoke",
    )
    Canvas(modifier) {
        val head = step.toInt()
        val c = center
        val outer = size.minDimension / 2
        for (i in 0 until 12) {
            val age = (head - i + 12) % 12
            rotate(i * 30f, c) {
                drawLine(tint.copy(alpha = (1f - age / 12f).coerceAtLeast(0.15f)),
                    Offset(c.x, c.y - outer * 0.48f), Offset(c.x, c.y - outer),
                    outer * 0.16f, StrokeCap.Round)
            }
        }
    }
}
