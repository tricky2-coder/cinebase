package com.cinebase.feature.player

import android.graphics.Bitmap
import android.os.Handler
import android.os.HandlerThread
import android.os.Looper
import android.os.SystemClock
import android.view.PixelCopy
import android.view.SurfaceView
import android.view.View
import androidx.compose.foundation.border
import androidx.compose.runtime.Stable
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableFloatStateOf
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.setValue
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.geometry.Offset
import androidx.compose.ui.graphics.Brush
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.graphics.FilterQuality
import androidx.compose.ui.graphics.ImageBitmap
import androidx.compose.ui.graphics.Shape
import androidx.compose.ui.graphics.asImageBitmap
import androidx.compose.ui.graphics.drawscope.ContentDrawScope
import androidx.compose.ui.layout.LayoutCoordinates
import androidx.compose.ui.layout.positionInWindow
import androidx.compose.ui.node.DrawModifierNode
import androidx.compose.ui.node.GlobalPositionAwareModifierNode
import androidx.compose.ui.node.ModifierNodeElement
import androidx.compose.ui.node.invalidateDraw
import androidx.compose.ui.unit.IntOffset
import androidx.compose.ui.unit.IntSize
import androidx.compose.ui.unit.dp
import kotlin.math.roundToInt

/**
 * Frosted glass behind the player's menus and buttons.
 *
 * Android can't blur what a video SurfaceView shows (RenderEffect needs API 31, Fire OS 8 is API 30,
 * and SurfaceView pixels never reach the view tree). Instead, while glass is on screen, a tiny copy
 * of the current video frame is taken with [PixelCopy] (API 24+), box-blurred and drawn behind each
 * glass shape at the matching place. When copying fails (DRM, no frame yet) glass falls back to a
 * plain translucent tint, which still reads well.
 *
 * Up to Android 13 (all Fire OS versions) PixelCopy copies synchronously on the calling thread, so
 * the copy and the blur run on a worker thread; only the finished frame is handed to the UI.
 * One capture is in flight at a time and the two bitmaps alternate, so the one being drawn is never
 * the one being written.
 */
@Stable
internal class GlassBackdrop {
    /** Blurred low-resolution copy of the video, or null when none could be taken. */
    var frame by mutableStateOf<ImageBitmap?>(null)
        private set

    /** Where the video surface sits in the window, in pixels. */
    var surfaceOffset by mutableStateOf(IntOffset.Zero)
        private set
    var surfaceSize by mutableStateOf(IntSize.Zero)
        private set

    /** Average brightness of the last frame, 0..1; glass gets darker over bright scenes. */
    var brightness by mutableFloatStateOf(0.35f)
        private set

    private val bitmaps = Array(2) { Bitmap.createBitmap(W, H, Bitmap.Config.ARGB_8888) }
    private val main = Handler(Looper.getMainLooper())
    private val worker = HandlerThread("cinebase-glass").apply { start() }
    private val workerHandler = Handler(worker.looper)
    private val location = IntArray(2)

    // Main thread only
    private var writeIndex = 0
    private var busy = false
    private var released = false
    private var failures = 0
    private var lastFailureAt = 0L

    // Worker thread only
    private val pixels = IntArray(W * H)
    private val scratch = IntArray(W * H)

    /** Takes one frame from [view] (the PlayerView's video surface). Call on the main thread. */
    fun capture(view: View?) {
        val surface = view as? SurfaceView ?: return
        if (busy || released || surface.width == 0 || !surface.holder.surface.isValid) return
        // After repeated real failures (DRM, a decoder that bypasses the surface) back off to one try every 5 s
        if (failures >= MAX_FAILURES && SystemClock.uptimeMillis() - lastFailureAt < 5_000) return
        busy = true
        surface.getLocationInWindow(location)
        val offset = IntOffset(location[0], location[1])
        val size = IntSize(surface.width, surface.height)
        val target = bitmaps[writeIndex]
        workerHandler.post {
            try {
                PixelCopy.request(surface, target, { result ->
                    // On the worker thread (the listener handler)
                    if (result == PixelCopy.SUCCESS) {
                        val light = blur(target)
                        main.post { onCaptured(target, offset, size, light) }
                    } else {
                        main.post { onFailed(result) }
                    }
                }, workerHandler)
            } catch (e: IllegalArgumentException) {
                main.post { onFailed(PixelCopy.ERROR_UNKNOWN) } // surface went away meanwhile
            }
        }
    }

    private fun onCaptured(target: Bitmap, offset: IntOffset, size: IntSize, light: Float) {
        busy = false
        failures = 0
        if (released) return
        surfaceOffset = offset
        surfaceSize = size
        brightness = light
        frame = target.asImageBitmap()
        writeIndex = 1 - writeIndex
    }

    private fun onFailed(result: Int) {
        busy = false
        // No frame yet (still loading) is not a failure, just too early
        if (result == PixelCopy.ERROR_SOURCE_NO_DATA) return
        failures++
        lastFailureAt = SystemClock.uptimeMillis()
    }

    fun clear() {
        frame = null
    }

    /** Stops the worker; the backdrop can't be used afterwards. */
    fun release() {
        released = true
        frame = null
        worker.quitSafely()
    }

    /** Box-blurs [bitmap] in place and returns its average brightness. Worker thread. */
    private fun blur(bitmap: Bitmap): Float {
        bitmap.getPixels(pixels, 0, W, 0, 0, W, H)
        repeat(2) {
            boxBlur(pixels, scratch, W, H, RADIUS, horizontal = true)
            boxBlur(scratch, pixels, W, H, RADIUS, horizontal = false)
        }
        var sum = 0L
        for (p in pixels) sum += ((p shr 16 and 0xFF) * 299 + (p shr 8 and 0xFF) * 587 + (p and 0xFF) * 114) / 1000
        bitmap.setPixels(pixels, 0, W, 0, 0, W, H)
        return (sum / pixels.size.toFloat() / 255f).coerceIn(0f, 1f)
    }

    private companion object {
        const val W = 128
        const val H = 72
        const val RADIUS = 4
        const val MAX_FAILURES = 5

        /** One pass of a running-sum box blur, [src] into [dst]; alpha is forced opaque. */
        fun boxBlur(src: IntArray, dst: IntArray, w: Int, h: Int, r: Int, horizontal: Boolean) {
            val lines = if (horizontal) h else w
            val length = if (horizontal) w else h
            val window = r * 2 + 1
            for (line in 0 until lines) {
                fun index(i: Int): Int {
                    val c = i.coerceIn(0, length - 1)
                    return if (horizontal) line * w + c else c * w + line
                }
                var rs = 0; var gs = 0; var bs = 0
                for (i in -r..r) {
                    val p = src[index(i)]
                    rs += p shr 16 and 0xFF; gs += p shr 8 and 0xFF; bs += p and 0xFF
                }
                for (i in 0 until length) {
                    dst[index(i)] = (0xFF shl 24) or ((rs / window) shl 16) or ((gs / window) shl 8) or (bs / window)
                    val out = src[index(i - r)]
                    val inn = src[index(i + r + 1)]
                    rs += (inn shr 16 and 0xFF) - (out shr 16 and 0xFF)
                    gs += (inn shr 8 and 0xFF) - (out shr 8 and 0xFF)
                    bs += (inn and 0xFF) - (out and 0xFF)
                }
            }
        }
    }
}

private val DefaultTint = Color(0xE0242428)
private val GlassEdge = Brush.verticalGradient(listOf(Color.White.copy(alpha = 0.24f), Color.White.copy(alpha = 0.06f)))
private val GlassSheen = Brush.verticalGradient(listOf(Color.White.copy(alpha = 0.07f), Color.Transparent))

/**
 * tvOS-style glass: the blurred video behind the shape, a dark tint for legibility, a faint top
 * sheen and a hairline edge. [tint] is used alone when no video frame is available.
 */
internal fun Modifier.glass(
    shape: Shape,
    backdrop: GlassBackdrop?,
    tint: Color = DefaultTint,
): Modifier = this
    .clip(shape)
    .then(GlassElement(backdrop, tint))
    .border(0.75.dp, GlassEdge, shape)

private data class GlassElement(val backdrop: GlassBackdrop?, val tint: Color) : ModifierNodeElement<GlassNode>() {
    override fun create() = GlassNode(backdrop, tint)
    override fun update(node: GlassNode) {
        node.backdrop = backdrop
        node.tint = tint
        node.invalidateDraw()
    }
}

/** Draws the glass; keeps its own window position, so moving it only redraws, never recomposes. */
private class GlassNode(var backdrop: GlassBackdrop?, var tint: Color) :
    Modifier.Node(), DrawModifierNode, GlobalPositionAwareModifierNode {

    private var origin = Offset.Zero

    override fun onGloballyPositioned(coordinates: LayoutCoordinates) {
        val position = coordinates.positionInWindow()
        if (position != origin) {
            origin = position
            invalidateDraw()
        }
    }

    override fun ContentDrawScope.draw() {
        val backdrop = backdrop
        val frame = backdrop?.frame
        if (frame != null && backdrop.surfaceSize.width > 0) {
            drawRect(Color.Black)
            drawImage(
                image = frame,
                dstOffset = IntOffset(
                    (backdrop.surfaceOffset.x - origin.x).roundToInt(),
                    (backdrop.surfaceOffset.y - origin.y).roundToInt(),
                ),
                dstSize = backdrop.surfaceSize,
                filterQuality = FilterQuality.Low,
            )
            // Over bright scenes the glass darkens so white text keeps its contrast
            drawRect(Color(0xFF1B1B1F).copy(alpha = 0.34f + backdrop.brightness * 0.36f))
            drawRect(Color.White.copy(alpha = 0.07f))
        } else {
            drawRect(tint)
        }
        drawRect(GlassSheen)
        drawContent()
    }
}
