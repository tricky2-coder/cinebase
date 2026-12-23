package com.cinebase.feature.player

import android.app.Application
import android.view.KeyEvent as AndroidKeyEvent
import android.view.ViewGroup
import androidx.activity.compose.BackHandler
import androidx.compose.foundation.background
import androidx.compose.foundation.focusable
import androidx.compose.foundation.layout.requiredSize
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.fillMaxHeight
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.width
import androidx.compose.foundation.lazy.LazyColumn
import androidx.compose.foundation.lazy.itemsIndexed
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableIntStateOf
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.focus.FocusRequester
import androidx.compose.ui.focus.focusRequester
import androidx.compose.ui.focus.onFocusChanged
import androidx.compose.ui.graphics.Brush
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.input.key.KeyEvent
import androidx.compose.ui.input.key.KeyEventType
import androidx.compose.ui.input.key.onKeyEvent
import androidx.compose.ui.input.key.onPreviewKeyEvent
import androidx.compose.ui.input.key.type
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.dp
import androidx.compose.ui.viewinterop.AndroidView
import androidx.lifecycle.Lifecycle
import androidx.lifecycle.compose.LifecycleEventEffect
import androidx.lifecycle.compose.collectAsStateWithLifecycle
import androidx.lifecycle.viewmodel.compose.viewModel
import androidx.media3.common.C
import androidx.media3.ui.PlayerView
import androidx.tv.material3.Button
import androidx.tv.material3.ListItem
import androidx.tv.material3.MaterialTheme
import androidx.tv.material3.OutlinedButton
import androidx.tv.material3.Text
import com.cinebase.core.model.PlayRequest
import com.cinebase.core.presentation.PlayerDeps
import com.cinebase.core.presentation.PlayerUiState
import com.cinebase.core.presentation.PlayerViewModel
import com.cinebase.core.presentation.Stage
import com.cinebase.core.player.MediaSniffer
import com.cinebase.core.player.PlaybackSource
import com.cinebase.core.player.ShieldedWebPlayer
import com.cinebase.core.ui.CineColors
import kotlinx.coroutines.delay

private enum class Menu { SUBTITLES, AUDIO, SERVER, SPEED }

private class OptionRow(val label: String, val selected: Boolean, val action: () -> Unit)

private val SPEEDS = listOf(0.5f, 0.75f, 1f, 1.25f, 1.5f, 2f)

@Composable
fun PlayerScreen(request: PlayRequest, deps: PlayerDeps, onExit: () -> Unit) {
    val app = LocalContext.current.applicationContext as Application
    val vm = viewModel(key = "player-${request.ref.key}") { PlayerViewModel(app, deps, request) }
    val state by vm.state.collectAsStateWithLifecycle()

    LaunchedEffect(state.finished) { if (state.finished) onExit() }
    // Home button / screensaver: pause and save the position
    LifecycleEventEffect(Lifecycle.Event.ON_STOP) { vm.onAppBackgrounded() }

    Box(Modifier.fillMaxSize().background(Color.Black)) {
        when (val stage = state.stage) {
            Stage.Native -> NativePlayer(vm, state, onExit)
            is Stage.Web -> WebPlayer(vm, stage, state, onExit)
            is Stage.Sniffing -> {
                SnifferHost(stage, vm)
                StatusScreen(state, "Loading ${stage.sourceLabel}…", onExit)
            }
            is Stage.Loading -> StatusScreen(state, stage.message, onExit)
            is Stage.Failed -> FailedScreen(state, stage.message, vm, onExit)
        }
        if (state.nextOffered) {
            NextEpisodeCard(state, onPlay = vm::playNext, onCancel = vm::dismissNext, modifier = Modifier.align(Alignment.BottomEnd))
        }
    }
}

// ---------------------------------------------------------------- Stage A host

/** Hidden full-size WebView behind the loading screen; reports the sniffed stream (or none). */
@Composable
private fun SnifferHost(stage: Stage.Sniffing, vm: PlayerViewModel) {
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

// ---------------------------------------------------------------- native player + OSD

@Composable
private fun NativePlayer(vm: PlayerViewModel, state: PlayerUiState, onExit: () -> Unit) {
    var osdVisible by remember { mutableStateOf(true) }
    var seekPreview by remember { mutableStateOf(false) }
    var menu by remember { mutableStateOf<Menu?>(null) }
    var interaction by remember { mutableIntStateOf(0) }
    var seekTick by remember { mutableIntStateOf(0) }
    val rootFocus = remember { FocusRequester() }
    val playFocus = remember { FocusRequester() }

    fun poke() { osdVisible = true; interaction++ }

    // Hide the controls 5 s after the last key while playing
    LaunchedEffect(interaction, state.isPlaying, menu) {
        if (menu == null && state.isPlaying) {
            delay(5_000)
            osdVisible = false
        }
    }
    LaunchedEffect(seekTick) {
        if (seekTick > 0) { delay(1_500); seekPreview = false }
    }
    // Keys must keep arriving with the controls hidden: park focus on the root then
    LaunchedEffect(osdVisible, menu, state.nextOffered) {
        if (state.nextOffered) return@LaunchedEffect
        if (!osdVisible) runCatching { rootFocus.requestFocus() }
        else if (menu == null) runCatching { playFocus.requestFocus() }
    }

    BackHandler {
        when {
            menu != null -> menu = null
            osdVisible -> osdVisible = false
            else -> onExit()
        }
    }

    fun seek(event: KeyEvent, forward: Boolean) {
        // Holding the button speeds up: 10 s steps, then 30 s after about a second
        val step = if (event.nativeKeyEvent.repeatCount >= 10) 30_000L else 10_000L
        vm.seekBy(if (forward) step else -step)
        if (!osdVisible) { seekPreview = true; seekTick++ } else interaction++
    }

    fun onKey(event: KeyEvent): Boolean {
        if (event.type != KeyEventType.KeyDown) return false
        when (event.nativeKeyEvent.keyCode) {
            AndroidKeyEvent.KEYCODE_MEDIA_PLAY_PAUSE -> { vm.togglePlay(); poke(); return true }
            AndroidKeyEvent.KEYCODE_MEDIA_PLAY -> { vm.play(); poke(); return true }
            AndroidKeyEvent.KEYCODE_MEDIA_PAUSE -> { vm.pause(); poke(); return true }
            AndroidKeyEvent.KEYCODE_MEDIA_FAST_FORWARD -> { seek(event, true); return true }
            AndroidKeyEvent.KEYCODE_MEDIA_REWIND -> { seek(event, false); return true }
            AndroidKeyEvent.KEYCODE_MEDIA_NEXT -> { if (state.next != null) vm.playNext(); return true }
        }
        // With a menu, the controls or the next-episode card showing, the D-pad moves focus
        if (menu != null || osdVisible || state.nextOffered) {
            if (osdVisible) interaction++
            return false
        }
        when (event.nativeKeyEvent.keyCode) {
            AndroidKeyEvent.KEYCODE_DPAD_CENTER, AndroidKeyEvent.KEYCODE_ENTER, AndroidKeyEvent.KEYCODE_NUMPAD_ENTER -> { vm.togglePlay(); poke(); return true }
            AndroidKeyEvent.KEYCODE_DPAD_LEFT -> { seek(event, false); return true }
            AndroidKeyEvent.KEYCODE_DPAD_RIGHT -> { seek(event, true); return true }
            AndroidKeyEvent.KEYCODE_DPAD_UP, AndroidKeyEvent.KEYCODE_DPAD_DOWN, AndroidKeyEvent.KEYCODE_MENU -> { poke(); return true }
        }
        return false
    }

    Box(
        Modifier
            .fillMaxSize()
            .focusRequester(rootFocus)
            .focusable()
            .onPreviewKeyEvent(::onKey)
    ) {
        AndroidView(
            factory = { ctx ->
                PlayerView(ctx).apply {
                    layoutParams = ViewGroup.LayoutParams(ViewGroup.LayoutParams.MATCH_PARENT, ViewGroup.LayoutParams.MATCH_PARENT)
                    useController = false
                    player = vm.exoPlayer
                    keepScreenOn = true
                    isFocusable = false
                    descendantFocusability = ViewGroup.FOCUS_BLOCK_DESCENDANTS
                }
            },
            onRelease = { it.player = null },
            modifier = Modifier.fillMaxSize(),
        )

        if (state.buffering) {
            Text("Buffering…", modifier = Modifier.align(Alignment.Center), style = MaterialTheme.typography.titleMedium)
        }

        if (osdVisible) {
            Osd(
                state = state,
                playFocus = playFocus,
                onTogglePlay = { vm.togglePlay(); interaction++ },
                onSeek = { delta -> vm.seekBy(delta); interaction++ },
                onMenu = { menu = it },
                onNext = vm::playNext,
            )
        } else if (seekPreview) {
            Column(Modifier.align(Alignment.BottomCenter).fillMaxWidth().padding(horizontal = 48.dp, vertical = 32.dp)) {
                ProgressLine(state.positionMs, state.durationMs, focused = true)
                Text("${formatTime(state.positionMs)} / ${formatTime(state.durationMs)}", modifier = Modifier.padding(top = 8.dp))
            }
        }

        menu?.let { m ->
            OptionsPanel(
                menu = m,
                state = state,
                modifier = Modifier.align(Alignment.CenterEnd),
                onSelectTrack = { type, id -> vm.selectTrack(type, id); menu = null },
                onSelectSource = { vm.switchSource(it); menu = null },
                onSelectSpeed = { vm.setSpeed(it); menu = null },
            )
        }
    }
}

@Composable
private fun Osd(
    state: PlayerUiState,
    playFocus: FocusRequester,
    onTogglePlay: () -> Unit,
    onSeek: (Long) -> Unit,
    onMenu: (Menu) -> Unit,
    onNext: () -> Unit,
) {
    Box(Modifier.fillMaxSize()) {
        Column(
            Modifier.fillMaxWidth().background(Brush.verticalGradient(listOf(Color(0xE60B0B0E), Color.Transparent))).padding(48.dp)
        ) {
            Text(state.title, style = MaterialTheme.typography.headlineSmall, maxLines = 1, overflow = TextOverflow.Ellipsis)
            val sub = listOfNotNull(state.episodeLabel, state.current?.label).joinToString(" · ")
            if (sub.isNotEmpty()) Text(sub, color = CineColors.Muted)
        }
        Column(
            Modifier
                .align(Alignment.BottomCenter)
                .fillMaxWidth()
                .background(Brush.verticalGradient(listOf(Color.Transparent, Color(0xF70B0B0E))))
                .padding(horizontal = 48.dp, vertical = 32.dp),
            verticalArrangement = Arrangement.spacedBy(12.dp),
        ) {
            SeekBar(state, onSeek)
            Row(horizontalArrangement = Arrangement.spacedBy(12.dp), verticalAlignment = Alignment.CenterVertically) {
                Button(onClick = onTogglePlay, modifier = Modifier.focusRequester(playFocus)) {
                    Text(if (state.isPlaying) "❚❚  Pause" else "▶  Play")
                }
                OutlinedButton(onClick = { onSeek(-10_000) }) { Text("−10s") }
                OutlinedButton(onClick = { onSeek(10_000) }) { Text("+10s") }
                OutlinedButton(onClick = { onMenu(Menu.SUBTITLES) }) { Text("Subtitles") }
                if (state.audioTracks.size > 1) OutlinedButton(onClick = { onMenu(Menu.AUDIO) }) { Text("Audio") }
                OutlinedButton(onClick = { onMenu(Menu.SERVER) }) { Text("Server") }
                OutlinedButton(onClick = { onMenu(Menu.SPEED) }) { Text(if (state.speed == 1f) "Speed" else "${state.speed}×") }
                if (state.next != null) OutlinedButton(onClick = onNext) { Text("Next ▸") }
            }
        }
    }
}

/** Focusable progress bar: Left/Right seek 10 s while it has focus. */
@Composable
private fun SeekBar(state: PlayerUiState, onSeek: (Long) -> Unit) {
    var focused by remember { mutableStateOf(false) }
    Column(
        Modifier
            .fillMaxWidth()
            .onFocusChanged { focused = it.isFocused }
            .onKeyEvent { e ->
                if (e.type != KeyEventType.KeyDown) return@onKeyEvent false
                val step = if (e.nativeKeyEvent.repeatCount >= 10) 30_000L else 10_000L
                when (e.nativeKeyEvent.keyCode) {
                    AndroidKeyEvent.KEYCODE_DPAD_LEFT -> { onSeek(-step); true }
                    AndroidKeyEvent.KEYCODE_DPAD_RIGHT -> { onSeek(step); true }
                    else -> false
                }
            }
            .focusable(),
    ) {
        ProgressLine(state.positionMs, state.durationMs, focused)
        Row(Modifier.fillMaxWidth().padding(top = 6.dp), horizontalArrangement = Arrangement.SpaceBetween) {
            Text(formatTime(state.positionMs), style = MaterialTheme.typography.labelMedium)
            Text(
                if (state.durationMs > 0) "-${formatTime((state.durationMs - state.positionMs).coerceAtLeast(0))}" else "",
                style = MaterialTheme.typography.labelMedium,
            )
        }
    }
}

@Composable
private fun ProgressLine(positionMs: Long, durationMs: Long, focused: Boolean) {
    val fraction = if (durationMs > 0) (positionMs.toFloat() / durationMs).coerceIn(0f, 1f) else 0f
    Box(
        Modifier
            .fillMaxWidth()
            .height(if (focused) 8.dp else 4.dp)
            .background(Color(0x55FFFFFF), RoundedCornerShape(4.dp))
    ) {
        Box(Modifier.fillMaxWidth(fraction).fillMaxHeight().background(CineColors.Accent, RoundedCornerShape(4.dp))) {
            if (focused) Box(Modifier.align(Alignment.CenterEnd)
                .requiredSize(12.dp)
                .background(Color.White, RoundedCornerShape(50)))
        }
    }
}

@Composable
private fun OptionsPanel(
    menu: Menu,
    state: PlayerUiState,
    modifier: Modifier,
    onSelectTrack: (type: Int, id: String?) -> Unit,
    onSelectSource: (PlaybackSource) -> Unit,
    onSelectSpeed: (Float) -> Unit,
) {
    val (title, rows) = when (menu) {
        Menu.SUBTITLES -> "Subtitles" to (
            listOf(OptionRow("Off", state.textTracks.none { it.selected }) { onSelectTrack(C.TRACK_TYPE_TEXT, null) }) +
                state.textTracks.map { t -> OptionRow(t.label, t.selected) { onSelectTrack(C.TRACK_TYPE_TEXT, t.id) } }
            )
        Menu.AUDIO -> "Audio" to state.audioTracks.map { t -> OptionRow(t.label, t.selected) { onSelectTrack(C.TRACK_TYPE_AUDIO, t.id) } }
        Menu.SERVER -> "Server" to state.sources.map { s -> OptionRow(s.label, s == state.current) { onSelectSource(s) } }
        Menu.SPEED -> "Speed" to SPEEDS.map { sp -> OptionRow(if (sp == 1f) "Normal" else "$sp×", sp == state.speed) { onSelectSpeed(sp) } }
    }
    val first = remember(menu) { FocusRequester() }
    Column(
        modifier.width(360.dp).fillMaxHeight().background(Color(0xF2141418)).padding(24.dp),
        verticalArrangement = Arrangement.spacedBy(8.dp),
    ) {
        Text(title, style = MaterialTheme.typography.titleLarge, modifier = Modifier.padding(bottom = 8.dp))
        if (rows.isEmpty()) Text("Nothing to choose for this stream.", color = CineColors.Muted)
        LazyColumn(verticalArrangement = Arrangement.spacedBy(4.dp)) {
            itemsIndexed(rows) { i, row ->
                ListItem(
                    selected = row.selected,
                    onClick = row.action,
                    headlineContent = { Text(row.label) },
                    trailingContent = { if (row.selected) Text("✓") },
                    modifier = if (i == 0) Modifier.focusRequester(first) else Modifier,
                )
            }
        }
    }
    LaunchedEffect(menu) { runCatching { first.requestFocus() } }
}

// ---------------------------------------------------------------- Stage B: shielded WebView

@Composable
private fun WebPlayer(vm: PlayerViewModel, stage: Stage.Web, state: PlayerUiState, onExit: () -> Unit) {
    val context = LocalContext.current
    var menuOpen by remember { mutableStateOf(false) }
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
        modifier = Modifier.fillMaxSize(),
    )
    LaunchedEffect(stage.attempt) {
        web.load(stage.url)
        web.view.requestFocus()
    }
    // Back: first press opens the menu (the page itself has the remote otherwise), second closes it
    BackHandler {
        menuOpen = !menuOpen
        if (!menuOpen) web.view.requestFocus()
    }
    if (menuOpen) {
        WebMenu(
            state = state,
            onSource = { menuOpen = false; vm.switchSource(it) },
            onExit = onExit,
            onClose = { menuOpen = false; web.view.requestFocus() },
            modifier = Modifier.fillMaxSize(),
        )
    }
}

@Composable
private fun WebMenu(
    state: PlayerUiState,
    onSource: (PlaybackSource) -> Unit,
    onExit: () -> Unit,
    onClose: () -> Unit,
    modifier: Modifier,
) {
    val first = remember { FocusRequester() }
    Box(modifier.background(Color(0xB3000000))) {
        Column(
            Modifier.align(Alignment.CenterEnd).width(380.dp).fillMaxHeight().background(Color(0xF2141418)).padding(24.dp),
            verticalArrangement = Arrangement.spacedBy(8.dp),
        ) {
            Text(state.title, style = MaterialTheme.typography.titleLarge, maxLines = 2, overflow = TextOverflow.Ellipsis)
            state.episodeLabel?.let { Text(it, color = CineColors.Muted) }
            Text("Playing in the web player. Use the remote's arrows and OK on the page.", color = CineColors.Muted, style = MaterialTheme.typography.bodySmall)
            Button(onClick = onClose, modifier = Modifier.focusRequester(first)) { Text("Back to video") }
            state.current?.let { current ->
                OutlinedButton(onClick = { onClose(); onSource(current) }) { Text("Reload") }
            }
            Text("Server", style = MaterialTheme.typography.titleMedium, modifier = Modifier.padding(top = 8.dp))
            LazyColumn(verticalArrangement = Arrangement.spacedBy(4.dp), modifier = Modifier.weight(1f, fill = false)) {
                itemsIndexed(state.sources) { _, s ->
                    ListItem(
                        selected = s == state.current,
                        onClick = { onSource(s) },
                        headlineContent = { Text(s.label) },
                        trailingContent = { if (s == state.current) Text("✓") },
                    )
                }
            }
            OutlinedButton(onClick = onExit) { Text("Exit player") }
        }
    }
    LaunchedEffect(Unit) { runCatching { first.requestFocus() } }
}

// ---------------------------------------------------------------- loading / failure / next episode

@Composable
private fun StatusScreen(state: PlayerUiState, message: String, onExit: () -> Unit) {
    BackHandler(onBack = onExit)
    Box(Modifier.fillMaxSize().background(Color.Black), contentAlignment = Alignment.Center) {
        Column(horizontalAlignment = Alignment.CenterHorizontally, verticalArrangement = Arrangement.spacedBy(12.dp)) {
            Text(state.title, style = MaterialTheme.typography.headlineSmall)
            state.episodeLabel?.let { Text(it, color = CineColors.Muted) }
            Text(message, color = CineColors.Muted)
        }
    }
}

@Composable
private fun FailedScreen(state: PlayerUiState, message: String, vm: PlayerViewModel, onExit: () -> Unit) {
    val first = remember { FocusRequester() }
    BackHandler(onBack = onExit)
    Box(Modifier.fillMaxSize().background(Color.Black), contentAlignment = Alignment.Center) {
        Column(
            Modifier.width(560.dp),
            horizontalAlignment = Alignment.CenterHorizontally,
            verticalArrangement = Arrangement.spacedBy(12.dp),
        ) {
            Text(state.title, style = MaterialTheme.typography.headlineSmall)
            Text(message, color = CineColors.Muted)
            Button(onClick = vm::retry, modifier = Modifier.focusRequester(first)) { Text("Try again") }
            state.sources.filter { it != state.current }.forEach { s ->
                OutlinedButton(onClick = { vm.switchSource(s) }) { Text("Try ${s.label}") }
            }
            OutlinedButton(onClick = onExit) { Text("Back") }
        }
    }
    LaunchedEffect(Unit) { runCatching { first.requestFocus() } }
}

@Composable
private fun NextEpisodeCard(state: PlayerUiState, onPlay: () -> Unit, onCancel: () -> Unit, modifier: Modifier) {
    val playFocus = remember { FocusRequester() }
    BackHandler(onBack = onCancel)
    Column(
        modifier.padding(48.dp).width(360.dp).background(Color(0xF2141418), RoundedCornerShape(12.dp)).padding(20.dp),
        verticalArrangement = Arrangement.spacedBy(10.dp),
    ) {
        Text(
            if (state.countdown != null) "Next episode in ${state.countdown}s" else "Up next",
            style = MaterialTheme.typography.titleMedium,
        )
        state.nextLabel?.let { Text(it, color = CineColors.Muted) }
        Row(horizontalArrangement = Arrangement.spacedBy(12.dp)) {
            Button(onClick = onPlay, modifier = Modifier.focusRequester(playFocus)) { Text("▶  Play now") }
            OutlinedButton(onClick = onCancel) { Text("Cancel") }
        }
    }
    LaunchedEffect(Unit) { runCatching { playFocus.requestFocus() } }
}

internal fun formatTime(ms: Long): String {
    val total = (ms / 1000).coerceAtLeast(0)
    val h = total / 3600
    val m = (total % 3600) / 60
    val s = total % 60
    return if (h > 0) "%d:%02d:%02d".format(h, m, s) else "%d:%02d".format(m, s)
}
