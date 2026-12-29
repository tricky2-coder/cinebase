package com.cinebase.feature.player

import android.app.Application
import android.view.KeyEvent as AndroidKeyEvent
import android.view.ViewGroup
import android.view.accessibility.CaptioningManager
import androidx.activity.compose.BackHandler
import androidx.compose.animation.AnimatedVisibility
import androidx.compose.animation.core.tween
import androidx.compose.animation.fadeIn
import androidx.compose.animation.fadeOut
import androidx.compose.foundation.background
import androidx.compose.foundation.focusable
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.heightIn
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.width
import androidx.compose.foundation.lazy.LazyColumn
import androidx.compose.foundation.lazy.itemsIndexed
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
import androidx.compose.ui.graphics.Brush
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.input.key.KeyEvent
import androidx.compose.ui.input.key.KeyEventType
import androidx.compose.ui.input.key.onPreviewKeyEvent
import androidx.compose.ui.input.key.type
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.platform.LocalDensity
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.dp
import androidx.compose.ui.viewinterop.AndroidView
import androidx.lifecycle.Lifecycle
import androidx.lifecycle.compose.LifecycleEventEffect
import androidx.lifecycle.compose.collectAsStateWithLifecycle
import androidx.lifecycle.viewmodel.compose.viewModel
import androidx.media3.ui.PlayerView
import androidx.media3.ui.SubtitleView
import androidx.tv.material3.Button
import androidx.tv.material3.ListItem
import androidx.tv.material3.MaterialTheme
import androidx.tv.material3.OutlinedButton
import androidx.tv.material3.Text
import com.cinebase.core.model.PlayRequest
import com.cinebase.core.player.MediaSniffer
import com.cinebase.core.player.PlaybackSource
import com.cinebase.core.player.ShieldedWebPlayer
import com.cinebase.core.player.SniffRules
import com.cinebase.core.presentation.PlayerDeps
import com.cinebase.core.presentation.PlayerUiState
import com.cinebase.core.presentation.PlayerViewModel
import com.cinebase.core.presentation.Stage
import com.cinebase.core.ui.CineColors
import com.cinebase.core.ui.Images
import com.cinebase.core.ui.ReduceMotion
import com.cinebase.core.ui.RemoteImage
import kotlinx.coroutines.delay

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
                StatusScreen(state, request.detail.item.backdropUrl, onExit)
            }
            is Stage.Loading -> StatusScreen(state, request.detail.item.backdropUrl, onExit)
            is Stage.Failed -> FailedScreen(state, stage.message, vm, onExit)
        }
        if (state.stage is Stage.Web && state.nextOffered) UpNext(vm, state)
    }
}

@Composable
private fun androidx.compose.foundation.layout.BoxScope.UpNext(vm: PlayerViewModel, state: PlayerUiState) {
    BackHandler(onBack = vm::dismissNext)
    NextEpisodeCard(state, onPlay = vm::playNext, onCancel = vm::dismissNext, modifier = Modifier.align(Alignment.TopEnd))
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
        val result = sniffer.sniff(stage.url, referer = stage.referer)
        // Seek-preview indexes also use WebVTT. Never show sprite coordinates as captions.
        val video = result?.copy(subtitles = result.subtitles.filterNot { url ->
            SniffRules.isPreviewSubtitle(url, "")
        })
        vm.onSniffed(stage.attempt, video?.let(sniffer::toStream))
    }
}

private val okKeys = setOf(AndroidKeyEvent.KEYCODE_DPAD_CENTER, AndroidKeyEvent.KEYCODE_ENTER, AndroidKeyEvent.KEYCODE_NUMPAD_ENTER)

// ---------------------------------------------------------------- native player + OSD

@Composable
private fun NativePlayer(vm: PlayerViewModel, state: PlayerUiState, onExit: () -> Unit) {
    var osdVisible by remember { mutableStateOf(true) }
    var seekSeconds by remember { mutableIntStateOf(0) }
    var timelineFocused by remember { mutableStateOf(false) }
    val actionsFocus = remember { FocusRequester() }
    val fadeMs = if (ReduceMotion.current) 0 else 150
    var menu by remember { mutableStateOf<Menu?>(null) }
    // The OK press that brought the controls up: its release must not click the control that just got focus
    var openingOk by remember { mutableStateOf(false) }
    var interaction by remember { mutableIntStateOf(0) }
    var seekTick by remember { mutableIntStateOf(0) }
    val rootFocus = remember { FocusRequester() }
    val playFocus = remember { FocusRequester() }

    fun poke() { osdVisible = true; interaction++ }
    fun closeMenu() { menu = null; poke() }
    fun toggle() { vm.togglePlay(); poke() }

    // Hide the controls 4 s after the last key while playing
    LaunchedEffect(interaction, state.isPlaying, menu) {
        if (menu == null && state.isPlaying) {
            delay(4_000)
            osdVisible = false
        }
    }
    LaunchedEffect(seekTick) {
        if (seekTick > 0) { delay(950); seekSeconds = 0 }
    }
    // Keys must keep arriving with the controls hidden: park focus on the root then
    LaunchedEffect(osdVisible, menu, state.nextOffered) {
        if (state.nextOffered) {
            menu = null
            osdVisible = false
            return@LaunchedEffect
        }
        if (!osdVisible) rootFocus.requestFocus()
    }

    fun back() {
        when {
            menu != null -> closeMenu()
            osdVisible -> osdVisible = false
            else -> onExit()
        }
    }
    BackHandler(onBack = ::back)

    fun seek(event: KeyEvent, forward: Boolean) {
        // Holding the button speeds up: 10 s steps, then 30 s after about a second
        val step = if (event.nativeKeyEvent.repeatCount >= 10) 30 else 10
        seekSeconds = if (forward) step else -step
        vm.seekBy(seekSeconds * 1000L)
        seekTick++
        interaction++
    }

    fun onKey(event: KeyEvent): Boolean {
        // Compose otherwise moves focus to the parent first on a TV Back key.
        if (event.nativeKeyEvent.keyCode == AndroidKeyEvent.KEYCODE_BACK && !state.nextOffered) {
            if (event.type == KeyEventType.KeyUp && !event.nativeKeyEvent.isCanceled) back()
            return true
        }
        if (openingOk && event.nativeKeyEvent.keyCode in okKeys) {
            if (event.type == KeyEventType.KeyUp) { openingOk = false; return true }
            if (event.nativeKeyEvent.repeatCount > 0) return true
            openingOk = false // a new press: the last release never arrived
        }
        if (event.type != KeyEventType.KeyDown) return false
        when (event.nativeKeyEvent.keyCode) {
            AndroidKeyEvent.KEYCODE_MEDIA_PLAY_PAUSE -> { toggle(); return true }
            AndroidKeyEvent.KEYCODE_MEDIA_PLAY -> { vm.play(); poke(); return true }
            AndroidKeyEvent.KEYCODE_MEDIA_PAUSE -> { vm.pause(); poke(); return true }
            AndroidKeyEvent.KEYCODE_MEDIA_FAST_FORWARD -> { seek(event, true); return true }
            AndroidKeyEvent.KEYCODE_MEDIA_REWIND -> { seek(event, false); return true }
            AndroidKeyEvent.KEYCODE_MEDIA_NEXT -> { if (state.next != null) vm.playNext(); return true }
        }
        if (menu != null || state.nextOffered) return false
        if (event.nativeKeyEvent.keyCode == AndroidKeyEvent.KEYCODE_CAPTIONS &&
            (hasLanguageOptions(state) || state.stage == Stage.Native)) {
            poke()
            menu = Menu.LANGUAGES
            return true
        }
        if (osdVisible) {
            if (event.nativeKeyEvent.keyCode == AndroidKeyEvent.KEYCODE_MENU) {
                menu = Menu.SETTINGS
                return true
            }
            if (timelineFocused) when (event.nativeKeyEvent.keyCode) {
                AndroidKeyEvent.KEYCODE_DPAD_LEFT -> { seek(event, false); return true }
                AndroidKeyEvent.KEYCODE_DPAD_RIGHT -> { seek(event, true); return true }
            }
            interaction++
            return false
        }
        when (event.nativeKeyEvent.keyCode) {
            in okKeys -> { openingOk = true; toggle(); return true }
            AndroidKeyEvent.KEYCODE_DPAD_LEFT -> { seek(event, false); return true }
            AndroidKeyEvent.KEYCODE_DPAD_RIGHT -> { seek(event, true); return true }
            AndroidKeyEvent.KEYCODE_DPAD_UP, AndroidKeyEvent.KEYCODE_DPAD_DOWN -> { poke(); return true }
            AndroidKeyEvent.KEYCODE_MENU -> { poke(); menu = Menu.SETTINGS; return true }
        }
        return false
    }

    val dockVisible = osdVisible && menu == null && !state.nextOffered
    val dockHeight = with(LocalDensity.current) { DOCK_HEIGHT.roundToPx() }
    Box(
        Modifier
            .fillMaxSize()
            .onPreviewKeyEvent { event -> onKey(event) }
            .focusRequester(rootFocus)
            // Keep the parent in the focus tree while its children fade in and out.
            .focusable()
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
                    // Same text size as before, but measured on the whole screen, so the lift below doesn't shrink it
                    val captions = ctx.getSystemService(CaptioningManager::class.java)
                    val scale = if (captions?.isEnabled == true) captions.fontScale else 1f
                    subtitleView?.setFractionalTextSize(SubtitleView.DEFAULT_TEXT_SIZE_FRACTION * scale, true)
                }
            },
            // Subtitles move up while the controls are showing
            update = { it.subtitleView?.setPadding(0, 0, 0, if (dockVisible) dockHeight else 0) },
            onRelease = { it.player = null },
            modifier = Modifier.fillMaxSize(),
        )

        if (state.buffering && menu == null && seekSeconds == 0) {
            Text("Buffering…", modifier = Modifier.align(Alignment.Center), style = MaterialTheme.typography.titleMedium)
        }

        AnimatedVisibility(
            visible = dockVisible,
            modifier = Modifier.align(Alignment.BottomCenter),
            enter = fadeIn(tween(fadeMs)),
            exit = fadeOut(tween(fadeMs)),
        ) {
            LaunchedEffect(osdVisible, menu) {
                if (osdVisible && menu == null && !state.nextOffered) playFocus.requestFocus()
            }
            PlaybackDock(
                state, playFocus, actionsFocus,
                onTimelineFocus = { timelineFocused = it },
                onToggle = ::toggle,
                onMenu = { menu = it },
                onNext = vm::playNext,
            )
        }
        if (seekSeconds != 0 && menu == null && !state.nextOffered) {
            Box(Modifier.align(if (osdVisible) Alignment.Center else Alignment.BottomCenter)) {
                SeekFeedback(state, seekSeconds, showTimeline = !osdVisible)
            }
        }

        // Keep the focused offer inside the native remote handler for pause and rewind.
        if (state.nextOffered) UpNext(vm, state)
        menu?.let { m ->
            OptionsPanel(
                menu = m,
                state = state,
                onSelectTrack = { type, id -> vm.selectTrack(type, id); closeMenu() },
                onSelectServerAudio = { code -> vm.selectServerAudio(code); closeMenu() },
                onSelectAnimeAudio = { audio -> vm.selectAnimeAudio(audio); closeMenu() },
                onSelectQuality = { id -> vm.selectQuality(id); closeMenu() },
                onFindOnlineSubtitles = vm::findOnlineSubtitles,
                onSelectSource = { vm.switchSource(it); closeMenu() },
                onSelectSpeed = { vm.setSpeed(it); closeMenu() },
                onClose = ::closeMenu,
            )
        }
    }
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
        web.load(stage.url, referer = stage.referer)
        web.view.requestFocus()
    }
    // Back: first press opens the menu (the page itself has the remote otherwise), second closes it
    BackHandler {
        menuOpen = !menuOpen
        if (!menuOpen) web.view.requestFocus()
    }
    if (menuOpen && !state.nextOffered) {
        WebMenu(
            state = state,
            onSource = { menuOpen = false; vm.switchSource(it) },
            onSelectAnimeAudio = { menuOpen = false; vm.selectAnimeAudio(it) },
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
    onSelectAnimeAudio: (String) -> Unit,
    onExit: () -> Unit,
    onClose: () -> Unit,
    modifier: Modifier,
) {
    val first = remember { FocusRequester() }
    var servers by remember { mutableStateOf(false) }
    BackHandler(servers) { servers = false }
    Box(modifier.background(Brush.verticalGradient(listOf(Color.Transparent, Color(0xED000000))))) {
        if (servers) {
            ServerPicker(state, onSource, Modifier.align(Alignment.BottomCenter))
        } else {
            Column(Modifier.align(Alignment.BottomStart).padding(44.dp),
                verticalArrangement = Arrangement.spacedBy(14.dp)) {
                Text(listOfNotNull(state.title, state.episodeLabel).joinToString("  ·  "),
                    style = MaterialTheme.typography.headlineSmall, maxLines = 1, overflow = TextOverflow.Ellipsis)
                Row(horizontalArrangement = Arrangement.spacedBy(12.dp)) {
                    Button(onClick = onClose, modifier = Modifier.focusRequester(first)) { Text("Back to video") }
                    if (state.animeAudioOptions.isNotEmpty()) {
                        val currentAnime = state.animeAudioOptions.firstOrNull { it.selected }?.audio ?: PlaybackSource.AUDIO_SUB
                        val nextAnime = if (currentAnime == PlaybackSource.AUDIO_DUB) PlaybackSource.AUDIO_SUB else PlaybackSource.AUDIO_DUB
                        val label = if (nextAnime == PlaybackSource.AUDIO_DUB) "Switch to Dub" else "Switch to Sub"
                        OutlinedButton(onClick = { onSelectAnimeAudio(nextAnime) }) { Text(label) }
                    }
                    state.current?.let { current ->
                        OutlinedButton(onClick = { onSource(current) }) { Text("Reload") }
                    }
                    if (state.sources.size > 1) OutlinedButton(onClick = { servers = true }) { Text("Change server") }
                    OutlinedButton(onClick = onExit) { Text("Exit player") }
                }
            }
            LaunchedEffect(Unit) { first.requestFocus() }
        }
    }
}

@Composable
private fun ServerPicker(state: PlayerUiState, onSource: (PlaybackSource) -> Unit, modifier: Modifier) {
    val first = remember { FocusRequester() }
    Column(modifier.fillMaxWidth().background(CineColors.Background).padding(horizontal = 44.dp, vertical = 26.dp)) {
        Text("Change server", style = MaterialTheme.typography.titleLarge, modifier = Modifier.padding(bottom = 10.dp))
        LazyColumn(Modifier.heightIn(max = 260.dp), verticalArrangement = Arrangement.spacedBy(4.dp)) {
            itemsIndexed(state.sources) { i, source ->
                val selected = source.id == state.current?.id
                ListItem(selected = selected, onClick = { onSource(source) },
                    headlineContent = { Text(source.label) },
                    trailingContent = { if (selected) Text("✓") },
                    modifier = if (i == 0) Modifier.focusRequester(first) else Modifier)
            }
        }
    }
    LaunchedEffect(Unit) { first.requestFocus() }
}

// ---------------------------------------------------------------- loading / failure / next episode

@Composable
private fun StatusScreen(state: PlayerUiState, backdrop: String?, onExit: () -> Unit) {
    BackHandler(onBack = onExit)
    Box(Modifier.fillMaxSize().background(Color.Black)) {
        if (backdrop != null) RemoteImage(Images.hero(backdrop), null, Modifier.fillMaxSize())
        Column(Modifier.align(Alignment.BottomStart).fillMaxWidth()
            .background(Brush.verticalGradient(listOf(Color.Transparent, Color.Black)))
            .padding(start = 44.dp, end = 44.dp, top = 160.dp, bottom = 42.dp),
            verticalArrangement = Arrangement.spacedBy(8.dp)) {
            Text(listOfNotNull(state.title, state.episodeLabel).joinToString("  ·  "),
                style = MaterialTheme.typography.headlineSmall, maxLines = 2, overflow = TextOverflow.Ellipsis)
            Text((state.stage as? Stage.Loading)?.message ?: "Loading…", color = Color.LightGray)
        }
    }
}

@Composable
private fun FailedScreen(state: PlayerUiState, message: String, vm: PlayerViewModel, onExit: () -> Unit) {
    val first = remember { FocusRequester() }
    var servers by remember { mutableStateOf(false) }
    BackHandler { if (servers) servers = false else onExit() }
    Box(Modifier.fillMaxSize().background(Color.Black), contentAlignment = Alignment.Center) {
        if (servers) {
            ServerPicker(state, vm::switchSource, Modifier.align(Alignment.BottomCenter))
        } else {
            Column(Modifier.width(560.dp), horizontalAlignment = Alignment.CenterHorizontally,
                verticalArrangement = Arrangement.spacedBy(14.dp)) {
                Text(state.title, style = MaterialTheme.typography.headlineSmall)
                Text(message, color = CineColors.Muted)
                Row(horizontalArrangement = Arrangement.spacedBy(12.dp)) {
                    Button(onClick = vm::retry, modifier = Modifier.focusRequester(first)) { Text("Try again") }
                    if (state.sources.size > 1) OutlinedButton(onClick = { servers = true }) { Text("Change server") }
                    OutlinedButton(onClick = onExit) { Text("Back") }
                }
            }
            LaunchedEffect(Unit) { first.requestFocus() }
        }
    }
}

internal fun formatTime(ms: Long): String {
    val total = (ms / 1000).coerceAtLeast(0)
    val h = total / 3600
    val m = (total % 3600) / 60
    val s = total % 60
    return if (h > 0) "%d:%02d:%02d".format(h, m, s) else "%d:%02d".format(m, s)
}
