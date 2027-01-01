package com.cinebase.core.ui

import androidx.compose.runtime.Composable
import androidx.compose.ui.graphics.Color
import androidx.tv.material3.MaterialTheme
import androidx.tv.material3.darkColorScheme

object CineColors {
    val Background = Color(0xFF0B0B0E)
    val Surface = Color(0xFF16161C)
    val SurfaceRaised = Color(0xFF1F1F27)
    val Accent = Color(0xFF95FF50)
    val OnAccent = Color(0xFF071400)
    val Error = Color(0xFFFF9198)
    val OnBackground = Color(0xFFF3F3F6)
    val Muted = Color(0xFFA0A0AE)
    val Focus = Color(0xFFFFFFFF)
}

private val scheme = darkColorScheme(
    primary = CineColors.Accent,
    onPrimary = CineColors.OnAccent,
    secondary = CineColors.SurfaceRaised,
    onSecondary = CineColors.OnBackground,
    background = CineColors.Background,
    onBackground = CineColors.OnBackground,
    surface = CineColors.Surface,
    onSurface = CineColors.OnBackground,
    surfaceVariant = CineColors.SurfaceRaised,
    onSurfaceVariant = CineColors.Muted,
    border = Color(0x33FFFFFF),
)

@Composable
fun CineTheme(content: @Composable () -> Unit) {
    MaterialTheme(colorScheme = scheme, content = content)
}
