package com.cinebase.tv

import androidx.compose.ui.graphics.Color
import androidx.compose.ui.graphics.SolidColor
import androidx.compose.ui.graphics.vector.ImageVector
import androidx.compose.ui.graphics.vector.PathParser
import androidx.compose.ui.unit.dp

private fun glyph(name: String, path: String) =
    ImageVector.Builder(name, 24.dp, 24.dp, 24f, 24f).apply {
        addPath(PathParser().parsePathString(path).toNodes(), fill = SolidColor(Color.White),
            pathFillType = androidx.compose.ui.graphics.PathFillType.EvenOdd)
    }.build()

internal val MovieIcon = glyph("Clapperboard",
    "M2 4H6L9 8H12L9 4H13L16 8H19L16 4H22V20H2Z M4 10V18H20V10Z M10 11L15 14L10 17Z")
internal val TelevisionIcon = glyph("Television",
    "M3 3H21Q23 3 23 5V17Q23 19 21 19H3Q1 19 1 17V5Q1 3 3 3Z M3 5V17H21V5Z M7 20H17V22H7Z")
internal val AnimeIcon = glyph("Straw hat",
    "M5 12Q5 4 12 4Q19 4 19 12Q12 14 5 12Z M5 13.5Q12 15.5 19 13.5Q23 14 23 16Q23 19 12 19Q1 19 1 16Q1 14 5 13.5Z")
