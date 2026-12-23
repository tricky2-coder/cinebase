package com.cinebase.mobile.ui

import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.Typography
import androidx.compose.material3.darkColorScheme
import androidx.compose.runtime.Composable
import androidx.compose.runtime.CompositionLocalProvider
import androidx.compose.runtime.Immutable
import androidx.compose.runtime.remember
import androidx.compose.runtime.staticCompositionLocalOf
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.platform.LocalConfiguration
import androidx.compose.ui.text.TextStyle
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.unit.Dp
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp

/** The website's five themes, with the same names and colours (public/css/cinejoy.css). */
enum class CineTheme(val id: String, val label: String, val background: Color, val accent: Color, val ink: Color, val surface: Color) {
    MIDNIGHT("default", "Midnight", Color(0xFF050505), Color(0xFF95FF50), Color(0xFF071400), Color(0xFF15151A)),
    GOLD("gold", "Cinema Gold", Color(0xFF0B0701), Color(0xFFF5B301), Color(0xFF1A1200), Color(0xFF1D1509)),
    OCEAN("ocean", "Deep Ocean", Color(0xFF01070F), Color(0xFF38BDF8), Color(0xFF04131C), Color(0xFF0A1724)),
    EMERALD("emerald", "Forest Night", Color(0xFF010A06), Color(0xFF34D399), Color(0xFF00150C), Color(0xFF0A1C14)),
    PURPLE("purple", "Amethyst", Color(0xFF070311), Color(0xFFB69CFF), Color(0xFF10062B), Color(0xFF170F29));

    companion object { fun of(id: String?) = entries.firstOrNull { it.id == id } ?: MIDNIGHT }
}

object Tones {
    val Muted = Color.White.copy(alpha = .66f)
    val Dim = Color.White.copy(alpha = .48f)
    val Line = Color.White.copy(alpha = .12f)
    /** Chips, round buttons, fields. */
    val Fill = Color.White.copy(alpha = .10f)
    val Star = Color(0xFFFACC15)
    val Main = Color(0xFFF4F4F5)
    val OnMain = Color(0xFF050506)
}

/** Card sizes follow the window's width, so small phones, foldables and split screen all get what fits. */
@Immutable
data class Sizes(val width: Dp, val height: Dp) {
    val isWide: Boolean = width >= 700.dp
    val margin: Dp = if (isWide) 28.dp else 16.dp
    val gap: Dp = if (isWide) 12.dp else 8.dp
    val radius: Dp = if (isWide) 10.dp else 8.dp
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

private fun type(size: Int, line: Int, weight: FontWeight, spacing: Float = 0f) =
    TextStyle(fontSize = size.sp, lineHeight = line.sp, fontWeight = weight, letterSpacing = spacing.sp)

private val typography = Typography(
    headlineLarge = type(30, 36, FontWeight.Bold, -.4f),
    headlineMedium = type(26, 32, FontWeight.Bold, -.3f),
    headlineSmall = type(22, 28, FontWeight.Bold, -.2f),
    titleLarge = type(20, 26, FontWeight.Bold, -.2f),
    titleMedium = type(17, 22, FontWeight.SemiBold),
    titleSmall = type(15, 20, FontWeight.SemiBold),
    bodyLarge = type(16, 24, FontWeight.Normal),
    bodyMedium = type(14, 20, FontWeight.Normal),
    bodySmall = type(13, 18, FontWeight.Normal),
    labelLarge = type(15, 20, FontWeight.SemiBold),
    labelMedium = type(12, 16, FontWeight.Medium),
    labelSmall = type(11, 14, FontWeight.Medium),
)

@Composable
fun CineMobileTheme(theme: CineTheme, content: @Composable () -> Unit) {
    val c = LocalConfiguration.current
    val sizes = remember(c.screenWidthDp, c.screenHeightDp) { Sizes(c.screenWidthDp.dp, c.screenHeightDp.dp) }
    val scheme = remember(theme) {
        darkColorScheme(
            primary = theme.accent, onPrimary = theme.ink,
            secondary = theme.accent, onSecondary = theme.ink,
            secondaryContainer = Color.White.copy(alpha = .14f), onSecondaryContainer = Color.White,
            background = theme.background, onBackground = Color.White,
            surface = theme.background, onSurface = Color.White,
            surfaceVariant = theme.surface, onSurfaceVariant = Tones.Muted,
            surfaceContainerLowest = theme.background, surfaceContainerLow = theme.surface, surfaceContainer = theme.surface,
            surfaceContainerHigh = theme.surface, surfaceContainerHighest = theme.surface,
            // Short messages: white with black writing
            inverseSurface = Tones.Main, inverseOnSurface = Tones.OnMain, inversePrimary = Tones.OnMain,
            outline = Color.White.copy(alpha = .24f), outlineVariant = Tones.Line, error = Color(0xFFFF8A8A),
        )
    }
    // Without a Surface around everything, Material writes in black
    CompositionLocalProvider(LocalCineTheme provides theme, LocalSizes provides sizes, androidx.compose.material3.LocalContentColor provides Color.White) {
        MaterialTheme(colorScheme = scheme, typography = typography, content = content)
    }
}
