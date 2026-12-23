package com.cinebase.feature.auth

import androidx.compose.foundation.Canvas
import androidx.compose.foundation.background
import androidx.compose.foundation.layout.*
import androidx.compose.runtime.Composable
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.drawBehind
import androidx.compose.ui.geometry.Offset
import androidx.compose.ui.graphics.*
import androidx.compose.ui.graphics.drawscope.Stroke
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.unit.*
import androidx.tv.material3.Text
import com.cinebase.core.ui.CineColors

@Composable
internal fun AccountStage(content: @Composable BoxScope.() -> Unit) {
    Box(Modifier.fillMaxSize().background(Color(0xff09090d)).drawBehind {
        drawRect(Brush.radialGradient(listOf(Color(0xff50111f), Color.Transparent),
            Offset(size.width * .23f, -size.height * .35f), size.width * .76f))
        drawRect(Brush.radialGradient(listOf(Color(0xff202339), Color.Transparent),
            Offset(size.width, size.height * .84f), size.width * .6f))
    }, contentAlignment = Alignment.Center) {
        Row(Modifier.align(Alignment.TopStart).padding(start = 48.dp, top = 32.dp),
            verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(9.dp)) {
            Canvas(Modifier.size(24.dp)) {
                drawArc(CineColors.Accent, 41f, 278f, false,
                    style = Stroke(4.dp.toPx(), cap = StrokeCap.Round))
                drawPath(Path().apply {
                    moveTo(size.width * .42f, size.height * .29f)
                    lineTo(size.width * .76f, center.y)
                    lineTo(size.width * .42f, size.height * .71f)
                    close()
                }, Color.White)
            }
            Text("CINEBASE", fontWeight = FontWeight.Black, letterSpacing = 1.6.sp, fontSize = 17.sp)
        }
        content()
    }
}

@Composable
internal fun AccountHeading(title: String) {
    Text(title, fontSize = 36.sp, lineHeight = 41.sp, letterSpacing = (-1).sp, fontWeight = FontWeight.Bold)
}