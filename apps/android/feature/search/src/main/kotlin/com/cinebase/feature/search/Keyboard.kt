package com.cinebase.feature.search

import androidx.compose.foundation.ExperimentalFoundationApi
import androidx.compose.foundation.background
import androidx.compose.foundation.combinedClickable
import androidx.compose.foundation.focusGroup
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.runtime.Composable
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.focus.FocusRequester
import androidx.compose.ui.focus.focusRequester
import androidx.compose.ui.focus.focusRestorer
import androidx.compose.ui.focus.onFocusChanged
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.input.key.Key
import androidx.compose.ui.input.key.KeyEventType
import androidx.compose.ui.input.key.key
import androidx.compose.ui.input.key.onPreviewKeyEvent
import androidx.compose.ui.input.key.type
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.style.TextAlign
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import androidx.tv.material3.Text
import com.cinebase.core.ui.CineColors

private val OK = setOf(Key.DirectionCenter, Key.Enter, Key.NumPadEnter)
private val LETTERS = listOf("abcdef", "ghijkl", "mnopqr", "stuvwx", "yz1234", "567890")

/** Letters beside the results, so both stay in sight. [focus] goes to the key used last (first time: A). */
@Composable
internal fun Keyboard(
    focus: FocusRequester,
    onKey: (Char) -> Unit,
    onDelete: () -> Unit,
    onClear: () -> Unit,
    modifier: Modifier = Modifier,
) {
    Column(
        modifier.focusRequester(focus).focusRestorer().focusGroup(),
        verticalArrangement = Arrangement.spacedBy(5.dp),
    ) {
        LETTERS.forEach { line ->
            Row(Modifier.fillMaxWidth(), horizontalArrangement = Arrangement.spacedBy(5.dp)) {
                line.forEach { c -> KeyButton(c.uppercase(), Modifier.weight(1f)) { onKey(c) } }
            }
        }
        Row(Modifier.fillMaxWidth(), horizontalArrangement = Arrangement.spacedBy(5.dp)) {
            KeyButton("Space", Modifier.weight(1f)) { onKey(' ') }
            KeyButton("Delete", Modifier.weight(1f), onHold = onClear, onPress = onDelete)
            KeyButton("Clear", Modifier.weight(1f), onPress = onClear)
        }
    }
}

@OptIn(ExperimentalFoundationApi::class)
@Composable
internal fun KeyButton(label: String, modifier: Modifier = Modifier, onHold: (() -> Unit)? = null, onPress: () -> Unit) {
    var focused by remember { mutableStateOf(false) }
    var pressed by remember { mutableStateOf(false) }
    Box(
        modifier
            .height(36.dp)
            .onFocusChanged { focused = it.isFocused; if (!focused) pressed = false }
            // A press that began elsewhere (Search on the TV's keyboard, which then closed) is not for this key
            .onPreviewKeyEvent {
                if (it.key !in OK) return@onPreviewKeyEvent false
                if (it.type == KeyEventType.KeyDown) { pressed = true; false }
                else if (pressed) { pressed = false; false }
                else true
            }
            .clip(RoundedCornerShape(8.dp))
            .background(if (focused) CineColors.Focus else CineColors.SurfaceRaised)
            .combinedClickable(onLongClick = onHold, onClick = onPress),
        contentAlignment = Alignment.Center,
    ) {
        Text(
            label, color = if (focused) Color.Black else CineColors.OnBackground,
            fontSize = if (label.length == 1) 17.sp else 14.sp, fontWeight = FontWeight.SemiBold,
            textAlign = TextAlign.Center, maxLines = 1,
        )
    }
}
