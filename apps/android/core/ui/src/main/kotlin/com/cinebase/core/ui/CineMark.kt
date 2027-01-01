package com.cinebase.core.ui

import androidx.compose.foundation.Canvas
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.width
import androidx.compose.runtime.Composable
import androidx.compose.runtime.remember
import androidx.compose.ui.Modifier
import androidx.compose.ui.geometry.Offset
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.graphics.PathFillType
import androidx.compose.ui.graphics.StrokeJoin
import androidx.compose.ui.graphics.drawscope.Fill
import androidx.compose.ui.graphics.drawscope.Stroke
import androidx.compose.ui.graphics.drawscope.withTransform
import androidx.compose.ui.graphics.vector.PathParser
import androidx.compose.ui.unit.Dp

// The same shapes as the app icon (app-tv/src/main/res/drawable/ic_launcher_foreground.xml)
private const val C = "M45.5,11.5A27,27 0,1 0,45.5 52.5"
private const val PLAY = "M22.5,20.5L42.5,32L22.5,43.5Z"
private const val B = "M56,0H82A17.5,17.5 0,0 1,95.5 29.6A19,19 0,0 1,84 64H56Z" +
    "M71,13.5V25H80.5A5.75,5.75 0,0 0,80.5 13.5ZM71,38V50.5H82.5A6.25,6.25 0,0 0,82.5 38Z"
private const val LEFT = -4.2f
private const val WIDTH = 107.7f
private const val HEIGHT = 64f

/** The CB logo with the play button in its C. */
@Composable
fun CineMark(height: Dp, modifier: Modifier = Modifier) {
    val paths = remember {
        listOf(C, PLAY, B).map { PathParser().parsePathString(it).toPath() }
            .also { it[2].fillType = PathFillType.EvenOdd }
    }
    Canvas(modifier.height(height).width(height * (WIDTH / HEIGHT))) {
        val s = size.height / HEIGHT
        withTransform({ scale(s, s, Offset.Zero); translate(-LEFT, 0f) }) {
            drawPath(paths[0], CineColors.Accent, style = Stroke(10f))
            drawPath(paths[1], Color.White, style = Fill)
            drawPath(paths[1], Color.White, style = Stroke(4f, join = StrokeJoin.Round))
            drawPath(paths[2], CineColors.Accent)
        }
    }
}
