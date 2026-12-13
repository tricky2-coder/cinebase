package com.cinebase.mobile

import android.app.Activity
import android.app.Application
import android.content.Context
import android.content.ContextWrapper
import android.content.pm.ActivityInfo
import android.view.View
import android.view.ViewGroup
import androidx.activity.compose.BackHandler
import androidx.annotation.OptIn
import androidx.compose.foundation.background
import androidx.compose.foundation.clickable
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.width
import androidx.compose.foundation.lazy.LazyColumn
import androidx.compose.foundation.lazy.items
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.automirrored.filled.ArrowBack
import androidx.compose.material3.AlertDialog
import androidx.compose.material3.Button
import androidx.compose.material3.CircularProgressIndicator
import androidx.compose.material3.Icon
import androidx.compose.material3.IconButton
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.OutlinedButton
import androidx.compose.material3.Text
import androidx.compose.material3.TextButton
import androidx.compose.runtime.Composable
import androidx.compose.runtime.DisposableEffect
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.graphics.Brush
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.dp
import androidx.compose.ui.viewinterop.AndroidView
import androidx.core.view.WindowCompat
import androidx.core.view.WindowInsetsCompat
import androidx.core.view.WindowInsetsControllerCompat
import androidx.lifecycle.Lifecycle
import androidx.lifecycle.compose.LifecycleEventEffect
import androidx.lifecycle.compose.collectAsStateWithLifecycle
import androidx.lifecycle.viewmodel.compose.viewModel
import androidx.media3.common.Player
import androidx.media3.common.util.UnstableApi
import androidx.media3.ui.PlayerView
import com.cinebase.core.model.PlayRequest
import com.cinebase.core.player.MediaSniffer
import com.cinebase.core.player.ShieldedWebPlayer
import com.cinebase.core.presentation.PlayerDeps
import com.cinebase.core.presentation.PlayerUiState
import com.cinebase.core.presentation.PlayerViewModel
import com.cinebase.core.presentation.Stage

/**
 * Phone player: the same hybrid engine as the TV (sniffed or direct streams in ExoPlayer, the
 * shielded WebView as fallback, progress sync, auto-next) with Media3's standard touch controls
 * (seek bar, ±10 s, subtitles, speed, audio). Full screen, landscape while open.
 */
@Composable
fun PhonePlayerScreen(request: PlayRequest, deps: PlayerDeps, onExit: () -> Unit) {
    val app = LocalContext.current.applicationContext as Application
    val vm = viewModel(key = "player-${request.ref.key}") { PlayerViewModel(app, deps, request) }
    val state by vm.state.collectAsStateWithLifecycle()
    var controlsVisible by remember { mutableStateOf(true) }
    var serverMenu by remember { mutableStateOf(false) }

    FullscreenLandscape()
    LaunchedEffect(state.finished) { if (state.finished) onExit() }
    // Home button / screen off: pause and save the position
    LifecycleEventEffect(Lifecycle.Event.ON_STOP) { vm.onAppBackgrounded() }
    BackHandler(onBack = onExit)

    Box(Modifier.fillMaxSize().background(Color.Black)) {
        when (val stage = state.stage) {
            Stage.Native -> AndroidView(
                factory = { ctx -> createPlayerView(ctx, vm.exoPlayer) { visible -> controlsVisible = visible } },
                onRelease = { it.player = null },
                modifier = Modifier.fillMaxSize(),
            )
            is Stage.Web -> WebPlayerHost(vm, stage)
            is Stage.Sniffing -> {
                SnifferHost(vm, stage)
                Status(state, "Loading ${stage.sourceLabel}…")
            }
            is Stage.Loading -> Status(state, stage.message)
            is Stage.Failed -> Failed(state, stage.message, onRetry = vm::retry, onServers = { serverMenu = true }, onExit = onExit)
        }

        if (controlsVisible || state.stage !is Stage.Native) {
            TopBar(state, onBack = onExit, onServers = { serverMenu = true }, onNext = vm::playNext)
        }
        if (state.nextOffered) {
            NextCard(state, onPlay = vm::playNext, onCancel = vm::dismissNext, modifier = Modifier.align(Alignment.BottomEnd))
        }
    }

    if (serverMenu) {
        AlertDialog(
            onDismissRequest = { serverMenu = false },
            title = { Text("Server") },
            text = {
                LazyColumn {
                    items(state.sources, key = { it.id }) { s ->
                        Text(
                            (if (s == state.current) "✓  " else "     ") + s.label,
                            modifier = Modifier.fillMaxWidth().clickable { serverMenu = false; vm.switchSource(s) }.padding(vertical = 12.dp),
                        )
                    }
                }
            },
            confirmButton = { TextButton(onClick = { serverMenu = false }) { Text("Close") } },
        )
    }
}

@OptIn(UnstableApi::class)
private fun createPlayerView(context: Context, player: Player, onControls: (Boolean) -> Unit): PlayerView =
    PlayerView(context).apply {
        layoutParams = ViewGroup.LayoutParams(ViewGroup.LayoutParams.MATCH_PARENT, ViewGroup.LayoutParams.MATCH_PARENT)
        useController = true
        this.player = player
        keepScreenOn = true
        setShowSubtitleButton(true)
        // Episodes are driven by the app (Next button / auto-next), not a playlist
        setShowNextButton(false)
        setShowPreviousButton(false)
        setControllerVisibilityListener(PlayerView.ControllerVisibilityListener { visibility -> onControls(visibility == View.VISIBLE) })
    }

/** Landscape + hidden system bars while the player is open; restored when it closes. */
@Composable
private fun FullscreenLandscape() {
    val context = LocalContext.current
    DisposableEffect(Unit) {
        val activity = context.findActivity()
        if (activity == null) {
            onDispose { }
        } else {
            val previous = activity.requestedOrientation
            activity.requestedOrientation = ActivityInfo.SCREEN_ORIENTATION_SENSOR_LANDSCAPE
            val controller = WindowCompat.getInsetsController(activity.window, activity.window.decorView)
            controller.systemBarsBehavior = WindowInsetsControllerCompat.BEHAVIOR_SHOW_TRANSIENT_BARS_BY_SWIPE
            controller.hide(WindowInsetsCompat.Type.systemBars())
            onDispose {
                controller.show(WindowInsetsCompat.Type.systemBars())
                activity.requestedOrientation = previous
            }
        }
    }
}

private fun Context.findActivity(): Activity? {
    var c: Context? = this
    while (c is ContextWrapper) {
        if (c is Activity) return c
        c = c.baseContext
    }
    return null
}

@Composable
private fun SnifferHost(vm: PlayerViewModel, stage: Stage.Sniffing) {
    val context = LocalContext.current
    val sniffer = remember { MediaSniffer(context) }
    AndroidView(
        factory = { sniffer.view.apply { layoutParams = ViewGroup.LayoutParams(ViewGroup.LayoutParams.MATCH_PARENT, ViewGroup.LayoutParams.MATCH_PARENT) } },
        onRelease = { sniffer.destroy() },
        modifier = Modifier.fillMaxSize(),
    )
    LaunchedEffect(stage.attempt) {
        val result = sniffer.sniff(stage.url)
        vm.onSniffed(stage.attempt, result?.let(sniffer::toStream))
    }
}

@Composable
private fun WebPlayerHost(vm: PlayerViewModel, stage: Stage.Web) {
    val context = LocalContext.current
    val web = remember {
        ShieldedWebPlayer(context, object : ShieldedWebPlayer.Listener {
            override fun onProgress(positionSeconds: Double, durationSeconds: Double) = vm.onWebProgress(positionSeconds, durationSeconds)
            override fun onEnded() = vm.onWebEnded()
        })
    }
    AndroidView(
        factory = {
            web.view.apply {
                layoutParams = ViewGroup.LayoutParams(ViewGroup.LayoutParams.MATCH_PARENT, ViewGroup.LayoutParams.MATCH_PARENT)
                keepScreenOn = true
            }
        },
        onRelease = { web.destroy() },
        // Leave the top bar's strip free so its buttons stay tappable above the page
        modifier = Modifier.fillMaxSize().padding(top = 56.dp),
    )
    LaunchedEffect(stage.attempt) { web.load(stage.url) }
}

@Composable
private fun TopBar(state: PlayerUiState, onBack: () -> Unit, onServers: () -> Unit, onNext: () -> Unit) {
    Row(
        Modifier.fillMaxWidth().background(Brush.verticalGradient(listOf(Color(0xCC000000), Color.Transparent))).padding(horizontal = 4.dp, vertical = 4.dp),
        verticalAlignment = Alignment.CenterVertically,
    ) {
        IconButton(onClick = onBack) { Icon(Icons.AutoMirrored.Filled.ArrowBack, contentDescription = "Back", tint = Color.White) }
        Column(Modifier.weight(1f)) {
            Text(state.title, color = Color.White, maxLines = 1, overflow = TextOverflow.Ellipsis, style = MaterialTheme.typography.titleMedium)
            val sub = listOfNotNull(state.episodeLabel, state.current?.label).joinToString(" · ")
            if (sub.isNotEmpty()) Text(sub, color = Color(0xFFCCCCCC), style = MaterialTheme.typography.labelSmall, maxLines = 1)
        }
        TextButton(onClick = onServers) { Text("Server", color = Color.White) }
        if (state.next != null) TextButton(onClick = onNext) { Text("Next ▸", color = Color.White) }
    }
}

@Composable
private fun Status(state: PlayerUiState, message: String) {
    Box(Modifier.fillMaxSize().background(Color.Black), contentAlignment = Alignment.Center) {
        Column(horizontalAlignment = Alignment.CenterHorizontally, verticalArrangement = Arrangement.spacedBy(12.dp)) {
            CircularProgressIndicator()
            Text(state.title, color = Color.White, style = MaterialTheme.typography.titleMedium)
            Text(message, color = Color(0xFFAAAAAA))
        }
    }
}

@Composable
private fun Failed(state: PlayerUiState, message: String, onRetry: () -> Unit, onServers: () -> Unit, onExit: () -> Unit) {
    Box(Modifier.fillMaxSize().background(Color.Black), contentAlignment = Alignment.Center) {
        Column(horizontalAlignment = Alignment.CenterHorizontally, verticalArrangement = Arrangement.spacedBy(12.dp)) {
            Text(state.title, color = Color.White, style = MaterialTheme.typography.titleMedium)
            Text(message, color = Color(0xFFAAAAAA))
            Row(horizontalArrangement = Arrangement.spacedBy(12.dp)) {
                Button(onClick = onRetry) { Text("Try again") }
                OutlinedButton(onClick = onServers) { Text("Other server") }
                OutlinedButton(onClick = onExit) { Text("Back") }
            }
        }
    }
}

@Composable
private fun NextCard(state: PlayerUiState, onPlay: () -> Unit, onCancel: () -> Unit, modifier: Modifier) {
    Column(
        modifier.padding(16.dp).width(280.dp).background(Color(0xF2141418), RoundedCornerShape(12.dp)).padding(16.dp),
        verticalArrangement = Arrangement.spacedBy(8.dp),
    ) {
        Text(if (state.countdown != null) "Next episode in ${state.countdown}s" else "Up next", color = Color.White, style = MaterialTheme.typography.titleSmall)
        state.nextLabel?.let { Text(it, color = Color(0xFFAAAAAA)) }
        Row(horizontalArrangement = Arrangement.spacedBy(8.dp)) {
            Button(onClick = onPlay) { Text("Play now") }
            OutlinedButton(onClick = onCancel) { Text("Cancel") }
        }
    }
}
