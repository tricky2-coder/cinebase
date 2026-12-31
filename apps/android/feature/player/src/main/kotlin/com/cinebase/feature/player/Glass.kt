package com.cinebase.feature.player

import android.graphics.Bitmap
import android.os.Handler
import android.os.Looper
import android.view.PixelCopy
import android.view.SurfaceView
import android.view.View
import androidx.compose.foundation.border
import androidx.compose.runtime.Stable
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableFloatStateOf
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.setValue
import androidx.compose.ui.Modifier
import androidx.compose.ui.composed
import androidx.compose.ui.draw.clip
import androidx.compose.ui.draw.drawBehind
import androidx.compose.ui.geometry.Offset
import androidx.compose.ui.graphics.Brush
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.graphics.FilterQuality
import androidx.compose.ui.graphics.ImageBitmap
import androidx.compose.ui.graphics.Shape
import androidx.compose.ui.graphics.asImageBitmap
import androidx.compose.ui.layout.onGloballyPositioned
import androidx.compose.ui.layout.positionInWindow
import androidx.compose.ui.unit.IntOffset
import androidx.compose.ui.unit.IntSize
import androidx.compose.ui.unit.dp
import kotlin.math.roundToInt

/**
 * Frosted glass behind the player's menus and buttons.
 *
 * Android can't blur what a video SurfaceView shows (RenderEffect needs API 31, Fire OS 8 is API 30,
 * and SurfaceView pixels never reach the view tree). Instead, while glass is on screen, a tiny copy
 * of the current video frame is taken with [PixelCopy] (API 24+), box-blurred on the CPU and drawn
 * behind each glass shape at the matching place. When copying fails (DRM, no frame yet) glass falls
 * back to a plain translucent tint, which still reads well.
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
    private var writeIndex = 0
    private var busy = false
    private var failures = 0
    private val pixels = IntArray(W * H)
    private val scratch = IntArray(W * H)
    private val handler = Handler(Looper.getMainLooper())
    private val location = IntArray(2)

    /** Takes one frame from [view] (the PlayerView's video surface). Cheap: about 30 KB, on the GPU. */
    fun capture(view: View?) {
        val surface = view as? SurfaceView ?: return
        if (busy || failures >= 5 || surface.width == 0 || !surface.holder.surface.isValid) return
        busy = true
        val target = bitmaps[writeIndex]
        try {
            PixelCopy.request(surface, target, { result ->
                busy = false
                if (result != PixelCopy.SUCCESS) {
                    failures++
                    return@request
                }
                failures = 0
                blur(target)
                surface.getLocationInWindow(location)
                surfaceOffset = IntOffset(location[0], location[1])
                surfaceSize = IntSize(surface.width, surface.height)
                frame = target.asImageBitmap()
                writeIndex = 1 - writeIndex
            }, handler)
        } catch (e: IllegalArgumentException) {
            busy = false
            failures++
        }
    }

    fun clear() {
        frame = null
    }

    private fun blur(bitmap: Bitmap) {
        bitmap.getPixels(pixels, 0, W, 0, 0, W, H)
        repeat(2) {
            boxBlur(pixels, scratch, W, H, RADIUS, horizontal = true)
            boxBlur(scratch, pixels, W, H, RADIUS, horizontal = false)
        }
        var sum = 0L
        for (p in pixels) sum += ((p shr 16 and 0xFF) * 299 + (p shr 8 and 0xFF) * 587 + (p and 0xFF) * 114) / 1000
        brightness = (sum / pixels.size.toFloat() / 255f).coerceIn(0f, 1f)
        bitmap.setPixels(pixels, 0, W, 0, 0, W, H)
    }

    private companion object {
        const val W = 128
        const val H = 72
        const val RADIUS = 4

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

/**
 * tvOS-style glass: the blurred video behind the shape, a dark tint for legibility, a faint top
 * sheen and a hairline edge. [tint] is used alone when no video frame is available.
 */
internal fun Modifier.glass(
    shape: Shape,
    backdrop: GlassBackdrop?,
    tint: Color = Color(0xE0242428),
): Modifier = composed {
    var origin by remember { mutableStateOf(Offset.Zero) }
    this
        .onGloballyPositioned { origin = it.positionInWindow() }
        .clip(shape)
        .drawBehind {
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
            drawRect(Brush.verticalGradient(listOf(Color.White.copy(alpha = 0.07f), Color.Transparent)))
        }
        .border(0.75.dp, Brush.verticalGradient(listOf(Color.White.copy(alpha = 0.24f), Color.White.copy(alpha = 0.06f))), shape)
}
