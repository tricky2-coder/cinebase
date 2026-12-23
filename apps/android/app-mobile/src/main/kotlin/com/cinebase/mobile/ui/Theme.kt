package com.cinebase.mobile.ui

import androidx.compose.animation.core.CubicBezierEasing
import androidx.compose.animation.core.tween
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.Typography
import androidx.compose.material3.darkColorScheme
import androidx.compose.runtime.Composable
import androidx.compose.runtime.CompositionLocalProvider
import androidx.compose.runtime.Immutable
import androidx.compose.runtime.ReadOnlyComposable
import androidx.compose.runtime.remember
import androidx.compose.runtime.staticCompositionLocalOf
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.graphics.compositeOver
import androidx.compose.ui.platform.LocalConfiguration
import androidx.compose.ui.text.TextStyle
import androidx.compose.ui.text.font.Font
import androidx.compose.ui.text.font.FontFamily
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.unit.Dp
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import com.cinebase.mobile.R

/** The website's five themes, with the same names and colours (public/css/cinejoy.css). */
enum class CineTheme(val id: String, val label: String, val background: Color, val accent: Color, val ink: Color, val surface: Color) {
    MIDNIGHT("default", "Midnight", Color(0xFF050505), Color(0xFF95FF50), Color(0xFF071400), Color(0xFF15151A)),
    GOLD("gold", "Cinema Gold", Color(0xFF0B0701), Color(0xFFF5B301), Color(0xFF1A1200), Color(0xFF1D1509)),
    OCEAN("ocean", "Deep Ocean", Color(0xFF01070F), Color(0xFF38BDF8), Color(0xFF04131C), Color(0xFF0A1724)),
    EMERALD("emerald", "Forest Night", Color(0xFF010A06), Color(0xFF34D399), Color(0xFF03150E), Color(0xFF0A1C14)),
    PURPLE("purple", "Amethyst", Color(0xFF070311), Color(0xFFB69CFF), Color(0xFF120924), Color(0xFF170F29));

    /** Main buttons and chosen things: white in Midnight, the theme's own colour in the others. */
    val main: Color get() = if (this == MIDNIGHT) Color(0xFFF4F4F5) else accent
    val onMain: Color get() = if (this == MIDNIGHT) Color(0xFF050506) else ink
    /** Chips, round buttons, fields. The coloured themes mix a little of their colour in (--mix: 13%). */
    val fill: Color = if (id == "default") Color.White.copy(alpha = .10f) else tint(.13f, .09f)
    val line: Color = if (id == "default") Color.White.copy(alpha = .12f) else tint(.24f, .10f)
    /** Menus, sheets and what floats over a page. */
    val panel: Color = if (id == "default") Color(0xFF17171B) else accent.copy(alpha = .05f).compositeOver(surface)

    private fun tint(mix: Float, white: Float): Color = accent.copy(alpha = mix * .6f).compositeOver(Color.White.copy(alpha = white))

    companion object { fun of(id: String?) = entries.firstOrNull { it.id == id } ?: MIDNIGHT }
}

object Tones {
    val Muted = Color.White.copy(alpha = .66f)
    val Dim = Color.White.copy(alpha = .48f)
    val Star = Color(0xFFFACC15)
    val Line: Color @Composable @ReadOnlyComposable get() = LocalCineTheme.current.line
    /** Chips, round buttons, fields. */
    val Fill: Color @Composable @ReadOnlyComposable get() = LocalCineTheme.current.fill
    /** Main buttons and the chosen one of several. */
    val Main: Color @Composable @ReadOnlyComposable get() = LocalCineTheme.current.main
    val OnMain: Color @Composable @ReadOnlyComposable get() = LocalCineTheme.current.onMain
    val Panel: Color @Composable @ReadOnlyComposable get() = LocalCineTheme.current.panel
}

/** The website's way of moving: quick off the mark, then easing to a stop. */
object Motion {
    val Ease = CubicBezierEasing(.22f, 1f, .36f, 1f)
    /** Things that leave. */
    val Out = CubicBezierEasing(.4f, 0f, .2f, 1f)
    const val QUICK = 180
    const val NORMAL = 240
    const val PAGE = 340
    fun <T> quick() = tween<T>(QUICK, easing = Ease)
    fun <T> normal() = tween<T>(NORMAL, easing = Ease)
    fun <T> page() = tween<T>(PAGE, easing = Ease)
}

/** Corners: small things (tags, pictures in a list), panels and fields, sheets. Cards use [Sizes.radius]. */
object Corners {
    val Small = 8.dp
    val Panel = 14.dp
    val Sheet = 24.dp
}

/** Card sizes follow the window's width, so small phones, foldables and split screen all get what fits. */
@Immutable
data class Sizes(val width: Dp, val height: Dp) {
    val isWide: Boolean = width >= 700.dp
    val margin: Dp = if (isWide) 28.dp else 16.dp
    val gap: Dp = if (isWide) 14.dp else 9.dp
    val radius: Dp = if (isWide) 12.dp else 9.dp
    // How many are in view: the cut-off one at the edge says "there is more"
    val poster: Dp = fit(when { width < 360.dp -> 2.7f; width < 500.dp -> 3.2f; width < 700.dp -> 4.2f; width < 900.dp -> 5.3f; else -> 6.3f })
    val wide: Dp = fit(when { width < 500.dp -> 1.45f; width < 700.dp -> 2.2f; width < 900.dp -> 2.6f; else -> 3.3f })
    val columns: Int = maxOf(3, ((width - margin * 2 + gap) / (poster * .96f + gap)).toInt())

    private fun fit(shown: Float): Dp = (width - margin - gap * shown.toInt()) / shown
}

val LocalCineTheme = staticCompositionLocalOf { CineTheme.MIDNIGHT }
val LocalSizes = staticCompositionLocalOf { Sizes(390.dp, 800.dp) }
/** Space the bottom bar takes (0 on pages without it). Every scrolling page adds it to its bottom content padding. */
val LocalBottomBar = staticCompositionLocalOf { 0.dp }

/** The website's letters. Bold is its SemiBold: heavier only looks louder on a small screen. */
val Inter = FontFamily(Font(R.font.inter_regular, FontWeight.Normal), Font(R.font.inter_semibold, FontWeight.SemiBold))

private fun type(size: Int, line: Int, weight: FontWeight, spacing: Float = 0f) =
    TextStyle(fontFamily = Inter, fontSize = size.sp, lineHeight = line.sp, fontWeight = weight, letterSpacing = spacing.sp)

private val typography = Typography(
    headlineLarge = type(30, 35, FontWeight.SemiBold, -.9f),
    headlineMedium = type(26, 31, FontWeight.SemiBold, -.65f),
    headlineSmall = type(23, 28, FontWeight.SemiBold, -.5f),
    titleLarge = type(19, 26, FontWeight.SemiBold, -.3f),
    titleMedium = type(16, 22, FontWeight.SemiBold, -.15f),
    titleSmall = type(14, 20, FontWeight.SemiBold, -.05f),
    bodyLarge = type(15, 23, FontWeight.Normal, -.1f),
    bodyMedium = type(14, 20, FontWeight.Normal),
    bodySmall = type(13, 18, FontWeight.Normal),
    labelLarge = type(15, 20, FontWeight.SemiBold, -.1f),
    labelMedium = type(12, 16, FontWeight.Normal),
    labelSmall = type(11, 14, FontWeight.Normal),
)

@Composable
fun CineMobileTheme(theme: CineTheme, content: @Composable () -> Unit) {
    val c = LocalConfiguration.current
    val sizes = remember(c.screenWidthDp, c.screenHeightDp) { Sizes(c.screenWidthDp.dp, c.screenHeightDp.dp) }
    val scheme = remember(theme) {
        darkColorScheme(
            primary = theme.accent, onPrimary = theme.ink,
            secondary = theme.accent, onSecondary = theme.ink,
            secondaryContainer = theme.fill, onSecondaryContainer = Color.White,
            background = theme.background, onBackground = Color.White,
            surface = theme.background, onSurface = Color.White,
            surfaceVariant = theme.surface, onSurfaceVariant = Tones.Muted,
            surfaceContainerLowest = theme.background, surfaceContainerLow = theme.panel, surfaceContainer = theme.panel,
            surfaceContainerHigh = theme.panel, surfaceContainerHighest = theme.panel,
            // Short messages: white with black writing
            inverseSurface = CineTheme.MIDNIGHT.main, inverseOnSurface = CineTheme.MIDNIGHT.onMain, inversePrimary = CineTheme.MIDNIGHT.onMain,
            outline = Color.White.copy(alpha = .24f), outlineVariant = theme.line, error = Color(0xFFFF8A8A),
        )
    }
    // Without a Surface around everything, Material writes in black
    CompositionLocalProvider(LocalCineTheme provides theme, LocalSizes provides sizes, androidx.compose.material3.LocalContentColor provides Color.White) {
        MaterialTheme(colorScheme = scheme, typography = typography, content = content)
    }
}
