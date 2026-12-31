package com.cinebase.feature.player

import androidx.compose.ui.graphics.Color
import androidx.compose.ui.text.TextStyle
import androidx.compose.ui.text.font.Font
import androidx.compose.ui.text.font.FontFamily
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp

/**
 * Player look, modelled on the tvOS system player (AVPlayerViewController, tvOS 15–18).
 * tvOS sizes are points on a 1920×1080 canvas; Android TV / Fire TV lay that out as 960×540 dp,
 * so every tvOS value is halved here.
 */
internal object TvType {
    /** Inter is the closest freely licensed face to SF Pro (OFL 1.1, see INTER-LICENSE.txt). */
    val Inter = FontFamily(
        Font(R.font.inter_regular, FontWeight.Normal),
        Font(R.font.inter_medium, FontWeight.Medium),
        Font(R.font.inter_semibold, FontWeight.SemiBold),
        Font(R.font.inter_bold, FontWeight.Bold),
    )

    /** Title above the transport bar (tvOS ~ 52 pt bold). */
    val Title = TextStyle(fontFamily = Inter, fontWeight = FontWeight.Bold, fontSize = 26.sp, lineHeight = 31.sp, letterSpacing = (-0.3).sp)

    /** "S1, E3 · Episode name" line above the title (tvOS Callout, 31 pt). */
    val Subtitle = TextStyle(fontFamily = Inter, fontWeight = FontWeight.SemiBold, fontSize = 14.sp, lineHeight = 18.sp)

    /** Elapsed / remaining time (tvOS Caption 1, 25 pt, tabular digits). */
    val Time = TextStyle(fontFamily = Inter, fontWeight = FontWeight.SemiBold, fontSize = 12.sp, lineHeight = 15.sp, fontFeatureSettings = "tnum")

    /** Info / Episodes tabs (tvOS Callout semibold). */
    val Tab = TextStyle(fontFamily = Inter, fontWeight = FontWeight.SemiBold, fontSize = 14.sp, lineHeight = 18.sp)

    /** Menu rows (tvOS Body, 29 pt). */
    val MenuRow = TextStyle(fontFamily = Inter, fontWeight = FontWeight.Medium, fontSize = 14.sp, lineHeight = 18.sp)

    /** "SUBTITLES" menu header (tvOS Caption 2, 23 pt, caps). */
    val MenuHeader = TextStyle(fontFamily = Inter, fontWeight = FontWeight.SemiBold, fontSize = 11.sp, lineHeight = 14.sp, letterSpacing = 0.6.sp)

    val Body = TextStyle(fontFamily = Inter, fontWeight = FontWeight.Normal, fontSize = 14.sp, lineHeight = 20.sp)
    val Caption = TextStyle(fontFamily = Inter, fontWeight = FontWeight.Medium, fontSize = 12.sp, lineHeight = 16.sp)
    val Headline = TextStyle(fontFamily = Inter, fontWeight = FontWeight.Bold, fontSize = 19.sp, lineHeight = 23.sp)
}

internal object TvColors {
    val Primary = Color.White
    val Secondary = Color.White.copy(alpha = 0.62f)
    val Tertiary = Color.White.copy(alpha = 0.42f)
    /** Unfilled part of the progress bar. */
    val Track = Color.White.copy(alpha = 0.28f)
    /** Played part of the progress bar. */
    val Fill = Color.White.copy(alpha = 0.92f)
    /** Text and glyphs on a focused (white) control. */
    val OnFocus = Color(0xFF111114)
}

internal object TvDims {
    /** tvOS keeps controls 90 pt from the sides and 60 pt from the bottom. */
    val SideMargin = 48.dp
    val BottomMargin = 30.dp
    val BarHeight = 5.dp
    val BarHeightFocused = 8.dp
    val IconButton = 38.dp
    val MenuWidth = 236.dp
    val MenuCorner = 18.dp
    val RowCorner = 10.dp
    val PanelHeight = 168.dp
}
