package com.cinebase.core.ui

import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.padding
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.remember
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.focus.FocusRequester
import androidx.compose.ui.focus.focusRequester
import androidx.compose.ui.text.style.TextAlign
import androidx.compose.ui.unit.dp
import androidx.tv.material3.Button
import androidx.tv.material3.MaterialTheme
import androidx.tv.material3.Text

@Composable
fun LoadingView(modifier: Modifier = Modifier, message: String = "Loading…") {
    Box(modifier.fillMaxSize(), contentAlignment = Alignment.Center) {
        Text(message, style = MaterialTheme.typography.titleMedium, color = CineColors.Muted)
    }
}

/** Full-screen error with a focused Retry button (D-pad users must always have something to press). */
@Composable
fun ErrorView(message: String, onRetry: (() -> Unit)?, modifier: Modifier = Modifier) {
    val focus = remember { FocusRequester() }
    Column(
        modifier.fillMaxSize().padding(48.dp),
        verticalArrangement = Arrangement.spacedBy(16.dp, Alignment.CenterVertically),
        horizontalAlignment = Alignment.CenterHorizontally,
    ) {
        Text(message, style = MaterialTheme.typography.titleMedium, textAlign = TextAlign.Center)
        if (onRetry != null) {
            Button(onClick = onRetry, modifier = Modifier.focusRequester(focus)) { Text("Retry") }
            LaunchedEffect(Unit) { runCatching { focus.requestFocus() } }
        }
    }
}

/** Human message for a failed call. */
fun Throwable.userMessage(): String = when {
    this is java.net.UnknownHostException || this is java.net.ConnectException ->
        "Can't reach the CineBase server. Check the TV's internet connection."
    this is java.net.SocketTimeoutException -> "The server took too long to answer. Try again."
    else -> message?.let { m ->
        when {
            "upstream_unavailable" in m -> "The catalogue is busy right now. Try again in a minute."
            "profile_required" in m -> "Pick a profile first."
            else -> "Something went wrong. Try again."
        }
    } ?: "Something went wrong. Try again."
}
