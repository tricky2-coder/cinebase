@file:androidx.annotation.OptIn(androidx.media3.common.util.UnstableApi::class)

package com.cinebase.mobile.player

import android.animation.ValueAnimator
import android.app.Activity
import android.app.PictureInPictureParams
import android.content.Context
import android.content.ContextWrapper
import android.content.pm.ActivityInfo
import android.content.pm.PackageManager
import android.graphics.Color
import android.graphics.Rect
import android.media.AudioManager
import android.os.Build
import android.provider.Settings
import android.util.Rational
import android.util.TypedValue
import android.view.Gravity
import android.view.SurfaceView
import android.view.View
import android.view.WindowManager
import android.view.accessibility.AccessibilityManager
import android.view.accessibility.CaptioningManager
import android.view.animation.PathInterpolator
import android.widget.FrameLayout
import androidx.activity.ComponentActivity
import androidx.compose.runtime.Composable
import androidx.compose.runtime.DisposableEffect
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.rememberUpdatedState
import androidx.compose.runtime.setValue
import androidx.compose.ui.platform.LocalContext
import androidx.core.content.res.ResourcesCompat
import androidx.core.app.PictureInPictureModeChangedInfo
import androidx.core.util.Consumer
import androidx.core.view.WindowCompat
import androidx.core.view.WindowInsetsCompat
import androidx.core.view.WindowInsetsControllerCompat
import androidx.lifecycle.compose.LifecycleResumeEffect
import androidx.media3.common.Player
import androidx.media3.common.VideoSize
import androidx.media3.common.text.CueGroup
import androidx.media3.exoplayer.ExoPlayer
import androidx.media3.ui.AspectRatioFrameLayout
import androidx.media3.ui.CaptionStyleCompat
import androidx.media3.ui.SubtitleView
import com.cinebase.mobile.R
import com.cinebase.mobile.ui.Motion
import kotlin.math.roundToInt

tailrec fun Context.activity(): ComponentActivity? = when (this) {
    is ComponentActivity -> this
    is ContextWrapper -> baseContext.activity()
    else -> null
}

/** Landscape without system bars while a player is on screen. Counted: a new player can appear before the old one has gone. */
private object Stage {
    private var inside = 0
    private var cutout = 0

    fun enter(a: Activity) {
        val w = a.window
        if (inside++ == 0 && Build.VERSION.SDK_INT >= 28) cutout = w.attributes.layoutInDisplayCutoutMode
        // Tablets and unfolded phones are fine either way up
        if (a.resources.configuration.smallestScreenWidthDp < 600) a.requestedOrientation = ActivityInfo.SCREEN_ORIENTATION_SENSOR_LANDSCAPE
        if (Build.VERSION.SDK_INT >= 28) w.attributes = w.attributes.apply { layoutInDisplayCutoutMode = WindowManager.LayoutParams.LAYOUT_IN_DISPLAY_CUTOUT_MODE_SHORT_EDGES }
        hideBars(a)
    }

    fun hideBars(a: Activity) = WindowCompat.getInsetsController(a.window, a.window.decorView).run {
        systemBarsBehavior = WindowInsetsControllerCompat.BEHAVIOR_SHOW_TRANSIENT_BARS_BY_SWIPE
        hide(WindowInsetsCompat.Type.systemBars())
    }

    fun leave(a: Activity) {
        if (--inside > 0) return
        val w = a.window
        a.requestedOrientation = ActivityInfo.SCREEN_ORIENTATION_UNSPECIFIED
        w.attributes = w.attributes.apply {
            screenBrightness = WindowManager.LayoutParams.BRIGHTNESS_OVERRIDE_NONE
            if (Build.VERSION.SDK_INT >= 28) layoutInDisplayCutoutMode = cutout
        }
        WindowCompat.getInsetsController(w, w.decorView).show(WindowInsetsCompat.Type.systemBars())
    }
}

@Composable
fun FullScreen(activity: Activity?) {
    if (activity == null) return
    DisposableEffect(activity) { Stage.enter(activity); onDispose { Stage.leave(activity) } }
    LifecycleResumeEffect(activity) { Stage.hideBars(activity); onPauseOrDispose { } }
}

/** Going Home while something plays leaves it in a small window. Returns whether that is so now. */
@Composable
fun pictureInPicture(activity: ComponentActivity?, wanted: Boolean, size: VideoSize, bounds: () -> Rect?): Boolean {
    val able = remember(activity) { activity?.packageManager?.hasSystemFeature(PackageManager.FEATURE_PICTURE_IN_PICTURE) == true }
    var inside by remember { mutableStateOf(activity?.isInPictureInPictureMode == true) }
    if (activity == null || !able) return false

    fun params(auto: Boolean): PictureInPictureParams = PictureInPictureParams.Builder().apply {
        if (size.width > 0 && size.height > 0) {
            // The system refuses anything narrower or wider than this
            val shape = (size.width * size.pixelWidthHeightRatio / size.height).coerceIn(.42f, 2.38f)
            setAspectRatio(Rational((shape * 1000).roundToInt(), 1000))
        }
        bounds()?.let(::setSourceRectHint)
        if (Build.VERSION.SDK_INT >= 31) { setAutoEnterEnabled(auto); setSeamlessResizeEnabled(true) }
    }.build()

    val go by rememberUpdatedState { if (wanted) runCatching { activity.enterPictureInPictureMode(params(true)) } }
    DisposableEffect(activity) {
        val changed = Consumer<PictureInPictureModeChangedInfo> { inside = it.isInPictureInPictureMode }
        val leaving = Runnable { go() }
        activity.addOnPictureInPictureModeChangedListener(changed)
        if (Build.VERSION.SDK_INT < 31) activity.addOnUserLeaveHintListener(leaving)
        onDispose {
            activity.removeOnPictureInPictureModeChangedListener(changed)
            activity.removeOnUserLeaveHintListener(leaving)
            if (Build.VERSION.SDK_INT >= 31) runCatching { activity.setPictureInPictureParams(PictureInPictureParams.Builder().setAutoEnterEnabled(false).build()) }
        }
    }
    LaunchedEffect(wanted, size, inside) { if (Build.VERSION.SDK_INT >= 31) runCatching { activity.setPictureInPictureParams(params(wanted)) } }
    return inside
}

/** Somebody is finding their way with TalkBack: nothing may disappear by itself. */
@Composable
fun touchExploration(): Boolean {
    val manager = LocalContext.current.getSystemService(AccessibilityManager::class.java) ?: return false
    var on by remember { mutableStateOf(manager.isTouchExplorationEnabled) }
    DisposableEffect(manager) {
        val l = AccessibilityManager.TouchExplorationStateChangeListener { on = it }
        manager.addTouchExplorationStateChangeListener(l)
        onDispose { manager.removeTouchExplorationStateChangeListener(l) }
    }
    return on
}

/** Brightness of this window and the media volume, both 0..1, changed bit by bit by a finger. */
class Levels(private val activity: Activity?, context: Context) {
    private val audio = context.getSystemService(AudioManager::class.java)
    private var volume = 0f
    private var brightness = 0f

    fun begin() {
        val max = audio.getStreamMaxVolume(AudioManager.STREAM_MUSIC).coerceAtLeast(1)
        volume = audio.getStreamVolume(AudioManager.STREAM_MUSIC) / max.toFloat()
        val own = activity?.window?.attributes?.screenBrightness ?: -1f
        brightness = if (own >= 0) own else activity?.let { runCatching { Settings.System.getInt(it.contentResolver, Settings.System.SCREEN_BRIGHTNESS) / 255f }.getOrNull() } ?: .5f
    }

    fun brightness(by: Float): Float {
        brightness = (brightness + by).coerceIn(.01f, 1f)
        activity?.window?.let { it.attributes = it.attributes.apply { screenBrightness = brightness } }
        return brightness
    }

    fun volume(by: Float): Float {
        volume = (volume + by).coerceIn(0f, 1f)
        val max = audio.getStreamMaxVolume(AudioManager.STREAM_MUSIC)
        val step = (volume * max).roundToInt()
        // Refused in some do-not-disturb modes
        if (step != audio.getStreamVolume(AudioManager.STREAM_MUSIC)) runCatching { audio.setStreamVolume(AudioManager.STREAM_MUSIC, step, 0) }
        return volume
    }
}

/** The picture with its subtitles. The subtitles stay whole when the picture fills the screen. */
class VideoView(context: Context) : FrameLayout(context), Player.Listener {
    private val frame = AspectRatioFrameLayout(context)
    private val surface = SurfaceView(context)
    private val shutter = View(context).apply { setBackgroundColor(Color.BLACK) }
    private val words = SubtitleView(context)
    private var player: ExoPlayer? = null
    private var raised = false
    /** 0 = at the edge, 1 = above the buttons. */
    private var lift = 0f
    private var lifting: ValueAnimator? = null

    init {
        setBackgroundColor(Color.BLACK)
        val full = { LayoutParams(LayoutParams.MATCH_PARENT, LayoutParams.MATCH_PARENT, Gravity.CENTER) }
        frame.addView(surface, full())
        addView(frame, full()); addView(shutter, full()); addView(words, full().apply { gravity = Gravity.TOP }) // centred, its margins would count twice
        val captions = context.getSystemService(CaptioningManager::class.java)
        if (captions?.isEnabled == true) words.setUserDefaultStyle()
        else words.setStyle(CaptionStyleCompat(Color.WHITE, Color.TRANSPARENT, Color.TRANSPARENT, CaptionStyleCompat.EDGE_TYPE_OUTLINE, Color.BLACK, runCatching { ResourcesCompat.getFont(context, R.font.inter_semibold) }.getOrNull()))
        importantForAccessibility = IMPORTANT_FOR_ACCESSIBILITY_NO_HIDE_DESCENDANTS
    }

    fun attach(p: ExoPlayer) {
        if (player === p) return
        detach()
        player = p
        p.addListener(this)
        p.setVideoSurfaceView(surface)
        onVideoSizeChanged(p.videoSize)
        words.setCues(p.currentCues.cues)
    }

    fun detach() {
        player?.let { it.removeListener(this); it.clearVideoSurfaceView(surface) }
        player = null
    }

    fun fill(on: Boolean) { frame.resizeMode = if (on) AspectRatioFrameLayout.RESIZE_MODE_ZOOM else AspectRatioFrameLayout.RESIZE_MODE_FIT }

    /** Above the buttons while they show. */
    fun raise(on: Boolean) {
        if (raised == on) return
        raised = on
        lifting?.cancel()
        lifting = ValueAnimator.ofFloat(lift, if (on) 1f else 0f).apply {
            duration = Motion.NORMAL.toLong()
            interpolator = PathInterpolator(.22f, 1f, .36f, 1f)
            addUpdateListener { lift = it.animatedValue as Float; place() }
            start()
        }
    }

    /** Black until the first picture: what the last film left behind must not show. */
    fun cover(on: Boolean) { shutter.visibility = if (on) VISIBLE else GONE }

    override fun onVideoSizeChanged(size: VideoSize) { if (size.width > 0 && size.height > 0) frame.setAspectRatio(size.width * size.pixelWidthHeightRatio / size.height) }
    override fun onCues(cues: CueGroup) = words.setCues(cues.cues)

    override fun onSizeChanged(w: Int, h: Int, oldW: Int, oldH: Int) { super.onSizeChanged(w, h, oldW, oldH); place() }

    private fun place() {
        if (width == 0 || height == 0) return
        val scale = context.resources.configuration.fontScale.coerceIn(.85f, 1.6f)
        // 5 % of the picture's height, but readable when it is a strip on an upright phone
        val picture = minOf(height.toFloat(), width * 9f / 16f)
        words.setFixedTextSize(TypedValue.COMPLEX_UNIT_PX, maxOf(picture * .052f, minOf(picture * .1f, 15 * resources.displayMetrics.density)) * scale)
        words.setBottomPaddingFraction(.03f)
        // Margins, not the padding above: WebVTT lines count from the edge of the view and ignore that
        val strip = if (height > width) ((height - picture) / 2).toInt() else 0
        (words.layoutParams as LayoutParams).let {
            val bottom = if (strip > 0) (strip - picture * .1f).toInt() else (height * .04f).let { low -> low + (maxOf(height * .25f, 116 * resources.displayMetrics.density) - low) * lift }.toInt()
            if (it.topMargin != strip || it.bottomMargin != bottom) { it.topMargin = strip; it.bottomMargin = bottom; words.post { words.requestLayout() } }
        }
    }
}
