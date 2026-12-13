package com.cinebase.mobile.ui

import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.darkColorScheme
import androidx.compose.runtime.Composable
import androidx.compose.ui.graphics.Color

object MobileColors {
    val Background = Color(0xFF0B0B0E)
    val Surface = Color(0xFF16161C)
    val SurfaceRaised = Color(0xFF1F1F27)
    val Accent = Color(0xFFE50914)
    val OnBackground = Color(0xFFF3F3F6)
    val Muted = Color(0xFFA0A0AE)
}

private val scheme = darkColorScheme(
    primary = MobileColors.Accent,
    onPrimary = Color.White,
    secondary = MobileColors.SurfaceRaised,
    onSecondary = MobileColors.OnBackground,
    background = MobileColors.Background,
    onBackground = MobileColors.OnBackground,
    surface = MobileColors.Surface,
    onSurface = MobileColors.OnBackground,
    surfaceVariant = MobileColors.SurfaceRaised,
    onSurfaceVariant = MobileColors.Muted,
    surfaceContainer = MobileColors.Surface,
)

@Composable
fun CineMobileTheme(content: @Composable () -> Unit) {
    MaterialTheme(colorScheme = scheme, content = content)
}
