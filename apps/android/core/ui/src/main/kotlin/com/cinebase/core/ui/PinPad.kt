package com.cinebase.core.ui

import androidx.compose.foundation.background
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.remember
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.focus.FocusRequester
import androidx.compose.ui.focus.focusRequester
import androidx.compose.ui.input.key.Key
import androidx.compose.ui.input.key.KeyEventType
import androidx.compose.ui.input.key.key
import androidx.compose.ui.input.key.onPreviewKeyEvent
import androidx.compose.ui.input.key.type
import androidx.compose.ui.unit.dp
import androidx.tv.material3.Button
import androidx.tv.material3.MaterialTheme
import androidx.tv.material3.OutlinedButton
import androidx.tv.material3.Text

/**
 * 4-digit PIN entry for a TV remote: an on-screen keypad (D-pad) that also accepts the
 * remote's number keys. [onComplete] fires when the 4th digit is entered.
 */
@Composable
fun PinPad(
    pin: String,
    onPinChange: (String) -> Unit,
    onComplete: (String) -> Unit,
    modifier: Modifier = Modifier,
    length: Int = 4,
) {
    val first = remember { FocusRequester() }
    fun type(d: Char) {
        if (pin.length >= length) return
        val next = pin + d
        onPinChange(next)
        if (next.length == length) onComplete(next)
    }
    fun backspace() { if (pin.isNotEmpty()) onPinChange(pin.dropLast(1)) }

    Column(
        modifier.onPreviewKeyEvent { e ->
            if (e.type != KeyEventType.KeyDown) return@onPreviewKeyEvent false
            val digit = DIGIT_KEYS[e.key]
            when {
                digit != null -> { type(digit); true }
                e.key == Key.Backspace || e.key == Key.Delete -> { backspace(); true }
                else -> false
            }
        },
        horizontalAlignment = Alignment.CenterHorizontally,
        verticalArrangement = Arrangement.spacedBy(16.dp),
    ) {
        Row(horizontalArrangement = Arrangement.spacedBy(16.dp)) {
            repeat(length) { i ->
                Box(
                    Modifier
                        .size(18.dp)
                        .background(if (i < pin.length) CineColors.OnBackground else CineColors.SurfaceRaised, CircleShape)
                )
            }
        }
        val rows = listOf("123", "456", "789")
        rows.forEachIndexed { r, digits ->
            Row(horizontalArrangement = Arrangement.spacedBy(12.dp)) {
                digits.forEachIndexed { c, d ->
                    val mod = if (r == 0 && c == 0) Modifier.focusRequester(first) else Modifier
                    KeyButton(d.toString(), mod) { type(d) }
                }
            }
        }
        Row(horizontalArrangement = Arrangement.spacedBy(12.dp)) {
            OutlinedButton(onClick = { onPinChange("") }, modifier = Modifier.size(width = 72.dp, height = 56.dp)) { Text("Clear") }
            KeyButton("0") { type('0') }
            OutlinedButton(onClick = ::backspace, modifier = Modifier.size(width = 72.dp, height = 56.dp)) { Text("⌫") }
        }
    }
    LaunchedEffect(Unit) { runCatching { first.requestFocus() } }
}

@Composable
private fun KeyButton(label: String, modifier: Modifier = Modifier, onClick: () -> Unit) {
    Button(onClick = onClick, modifier = modifier.size(width = 72.dp, height = 56.dp)) {
        Text(label, style = MaterialTheme.typography.titleMedium)
    }
}

private val DIGIT_KEYS = mapOf(
    Key.Zero to '0', Key.One to '1', Key.Two to '2', Key.Three to '3', Key.Four to '4',
    Key.Five to '5', Key.Six to '6', Key.Seven to '7', Key.Eight to '8', Key.Nine to '9',
    Key.NumPad0 to '0', Key.NumPad1 to '1', Key.NumPad2 to '2', Key.NumPad3 to '3', Key.NumPad4 to '4',
    Key.NumPad5 to '5', Key.NumPad6 to '6', Key.NumPad7 to '7', Key.NumPad8 to '8', Key.NumPad9 to '9',
)
