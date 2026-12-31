package com.cinebase.feature.player

import androidx.compose.animation.animateColorAsState
import androidx.compose.animation.core.Animatable
import androidx.compose.animation.core.LinearEasing
import androidx.compose.animation.core.animateFloatAsState
import androidx.compose.animation.core.tween
import androidx.compose.foundation.Canvas
import androidx.compose.foundation.background
import androidx.compose.foundation.clickable
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.aspectRatio
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.layout.width
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.filled.Close
import androidx.compose.material.icons.filled.PlayArrow
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.focus.FocusRequester
import androidx.compose.ui.focus.focusRequester
import androidx.compose.ui.focus.onFocusChanged
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.graphics.graphicsLayer
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import androidx.tv.material3.Icon
import androidx.tv.material3.Text
import com.cinebase.core.presentation.PlayerUiState
import com.cinebase.core.ui.Images
import com.cinebase.core.ui.ReduceMotion
import com.cinebase.core.ui.RemoteImage

/** Focusable capsule button (real Compose focus), white when focused, glass otherwise. */
@Composable
internal fun PillButton(
    label: String,
    onClick: () -> Unit,
    modifier: Modifier = Modifier,
    backdrop: GlassBackdrop? = null,
    icon: (@Composable (Color) -> Unit)? = null,
) {
    var focused by remember { mutableStateOf(false) }
    val reduce = ReduceMotion.current
    val scale by animateFloatAsState(if (focused && !reduce) 1.06f else 1f, tween(if (reduce) 0 else 130), label = "pill")
    val background by animateColorAsState(if (focused) Color.White else Color.Transparent, tween(if (reduce) 0 else 130), label = "pillBg")
    val tint = if (focused) TvColors.OnFocus else TvColors.Primary
    Row(
        modifier
            .onFocusChanged { focused = it.isFocused }
            .graphicsLayer { scaleX = scale; scaleY = scale }
            .then(if (focused) Modifier else Modifier.glass(CircleShape, backdrop, tint = Color(0xA6303034)))
            .clip(CircleShape)
            .background(background)
            .clickable(interactionSource = null, indication = null, onClick = onClick)
            .padding(horizontal = 18.dp, vertical = 9.dp),
        verticalAlignment = Alignment.CenterVertically,
        horizontalArrangement = Arrangement.spacedBy(7.dp),
    ) {
        icon?.invoke(tint)
        Text(label, style = TvType.MenuRow.copy(fontSize = 13.sp), color = tint)
    }
}

/** tvOS "Up Next": glass card at the bottom right with the next episode's still and a countdown. */
@Composable
internal fun NextEpisodeCard(
    state: PlayerUiState,
    onPlay: () -> Unit,
    onCancel: () -> Unit,
    modifier: Modifier,
    backdrop: GlassBackdrop? = null,
) {
    val playFocus = remember { FocusRequester() }
    val shape = RoundedCornerShape(18.dp)
    // Only from the loaded list when it is the next episode's season: after a season finale the list
    // still holds the old season, whose "episode 1" is the wrong one.
    val nextEpisode = state.next?.let { ref ->
        if ((ref.season ?: state.season) != state.episodesSeason) null
        else state.episodes.firstOrNull { it.n == ref.episode }
    }
    val nextName = nextEpisode?.displayName()
    Column(
        modifier.padding(end = TvDims.SideMargin, bottom = TvDims.BottomMargin).width(340.dp)
            .glass(shape, backdrop).padding(14.dp),
        verticalArrangement = Arrangement.spacedBy(12.dp),
    ) {
        Row(horizontalArrangement = Arrangement.spacedBy(12.dp), verticalAlignment = Alignment.CenterVertically) {
            val still = Images.still(nextEpisode?.still)
            if (still != null) {
                RemoteImage(still, null, Modifier.width(112.dp).aspectRatio(16f / 9f).clip(RoundedCornerShape(8.dp)))
            }
            Column(Modifier.weight(1f), verticalArrangement = Arrangement.spacedBy(2.dp)) {
                Text("UP NEXT", style = TvType.MenuHeader, color = TvColors.Secondary)
                Text(nextName ?: state.nextLabel ?: "Next Episode",
                    style = TvType.MenuRow.copy(fontSize = 15.sp), color = TvColors.Primary,
                    maxLines = 2, overflow = TextOverflow.Ellipsis)
                if (nextName != null) state.nextLabel?.let {
                    Text(it, style = TvType.Caption, color = TvColors.Secondary, maxLines = 1)
                }
            }
        }
        state.countdown?.let { seconds ->
            val duration = remember { seconds.coerceAtLeast(1) }
            val progress = remember { Animatable(0f) }
            val reduce = ReduceMotion.current
            LaunchedEffect(seconds, reduce) {
                val target = (1f - (seconds - 1f) / duration).coerceIn(0f, 1f)
                progress.animateTo(target, tween(if (reduce) 0 else 1000, easing = LinearEasing))
            }
            Canvas(Modifier.fillMaxWidth().height(4.dp).clip(CircleShape).background(TvColors.Track)) {
                drawRect(TvColors.Fill, size = size.copy(width = size.width * progress.value))
            }
        }
        Row(horizontalArrangement = Arrangement.spacedBy(10.dp)) {
            PillButton(
                label = state.countdown?.let { "Play in ${it}s" } ?: "Play Now",
                onClick = onPlay,
                modifier = Modifier.focusRequester(playFocus),
                backdrop = backdrop,
            ) { Icon(Icons.Default.PlayArrow, null, Modifier.size(17.dp), it) }
            PillButton("Cancel", onCancel, backdrop = backdrop) { Icon(Icons.Default.Close, null, Modifier.size(15.dp), it) }
        }
    }
    LaunchedEffect(Unit) { playFocus.requestFocus() }
}

/** The round "10" that appears on the left or right when skipping (tvOS goforward.10 / gobackward.10). */
@Composable
internal fun SkipIndicator(forward: Boolean, seconds: Int, backdrop: GlassBackdrop?, modifier: Modifier = Modifier) {
    Box(modifier.size(84.dp).glass(CircleShape, backdrop), contentAlignment = Alignment.Center) {
        SkipArrow(forward, TvColors.Primary, Modifier.fillMaxSize().padding(10.dp))
        Text(seconds.toString(), style = TvType.Time.copy(fontSize = if (seconds >= 100) 15.sp else 18.sp, lineHeight = 22.sp),
            color = TvColors.Primary)
    }
}
