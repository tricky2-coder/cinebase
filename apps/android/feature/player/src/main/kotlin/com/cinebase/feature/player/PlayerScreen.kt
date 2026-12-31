package com.cinebase.feature.player

import android.app.Application
import android.view.KeyEvent as AndroidKeyEvent
import android.view.ViewGroup
import android.view.accessibility.CaptioningManager
import androidx.activity.compose.BackHandler
import androidx.compose.animation.AnimatedVisibility
import androidx.compose.animation.core.Animatable
import androidx.compose.animation.core.tween
import androidx.compose.animation.fadeIn
import androidx.compose.animation.fadeOut
import androidx.compose.animation.scaleIn
import androidx.compose.animation.scaleOut
import androidx.compose.foundation.background
import androidx.compose.foundation.focusable
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.BoxScope
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.heightIn
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.layout.width
import androidx.compose.foundation.lazy.LazyColumn
import androidx.compose.foundation.lazy.itemsIndexed
import androidx.compose.runtime.Composable
import androidx.compose.runtime.CompositionLocalProvider
import androidx.compose.runtime.DisposableEffect
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.SideEffect
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableIntStateOf
import androidx.compose.runtime.mutableStateMapOf
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.rememberUpdatedState
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.focus.FocusRequester
import androidx.compose.ui.focus.focusRequester
import androidx.compose.ui.geometry.Offset
import androidx.compose.ui.geometry.Rect
import androidx.compose.ui.graphics.Brush
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.graphics.TransformOrigin
import androidx.compose.ui.graphics.graphicsLayer
import androidx.compose.ui.input.key.KeyEvent
import androidx.compose.ui.input.key.KeyEventType
import androidx.compose.ui.input.key.onPreviewKeyEvent
import androidx.compose.ui.input.key.type
import androidx.compose.ui.layout.layout
import androidx.compose.ui.layout.onGloballyPositioned
import androidx.compose.ui.layout.positionInRoot
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.platform.LocalDensity
import androidx.compose.ui.platform.LocalLayoutDirection
import androidx.compose.ui.semantics.LiveRegionMode
import androidx.compose.ui.semantics.contentDescription
import androidx.compose.ui.semantics.liveRegion
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.Dp
import androidx.compose.ui.unit.LayoutDirection
import androidx.compose.ui.unit.dp
import androidx.compose.ui.viewinterop.AndroidView
import androidx.lifecycle.Lifecycle
import androidx.lifecycle.compose.LifecycleEventEffect
import androidx.lifecycle.compose.collectAsStateWithLifecycle
import androidx.lifecycle.viewmodel.compose.viewModel
import androidx.media3.common.Player
import androidx.media3.ui.PlayerView
import androidx.media3.ui.SubtitleView
import androidx.tv.material3.Button
import androidx.tv.material3.ListItem
import androidx.tv.material3.MaterialTheme
import androidx.tv.material3.OutlinedButton
import androidx.tv.material3.Text
import com.cinebase.core.model.PlayRequest
import com.cinebase.core.model.TitleDetail
import com.cinebase.core.player.EpisodeRef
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
import kotlin.math.max
import kotlin.math.roundToInt

@Composable
fun PlayerScreen(request: PlayRequest, deps: PlayerDeps, onExit: () -> Unit) {
    val app = LocalContext.current.applicationContext as Application
    val vm = viewModel(key = "player-${request.ref.key}") { PlayerViewModel(app, deps, request) }
    val state by vm.state.collectAsStateWithLifecycle()
    val actions = remember(vm) { ViewModelActions(vm) }

    LaunchedEffect(state.finished) { if (state.finished) onExit() }
    // Home button / screensaver: pause and save the position; nothing starts playing until we're back
    LifecycleEventEffect(Lifecycle.Event.ON_STOP) { vm.onAppBackgrounded() }
    LifecycleEventEffect(Lifecycle.Event.ON_START) { vm.onAppForegrounded() }

    // Laid out like tvOS in every language: the remote's arrows always move the way they point
    CompositionLocalProvider(LocalLayoutDirection provides LayoutDirection.Ltr) {
        Box(Modifier.fillMaxSize().background(Color.Black)) {
            when (val stage = state.stage) {
                Stage.Native -> TvPlayerControls(vm.exoPlayer, state, request.detail, actions, onExit)
                is Stage.Web -> WebPlayer(vm, stage, state, onExit)
                is Stage.Sniffing -> {
                    SnifferHost(stage, vm)
                    StatusScreen(state, request.detail.item.backdropUrl, onExit)
                }
                is Stage.Loading -> StatusScreen(state, request.detail.item.backdropUrl, onExit)
                is Stage.Failed -> FailedScreen(state, stage.message, vm, onExit)
            }
            if (state.stage is Stage.Web && state.nextOffered) UpNext(actions, state, null)
        }
    }
}

@Composable
private fun BoxScope.UpNext(actions: PlayerActions, state: PlayerUiState, backdrop: GlassBackdrop?) {
    BackHandler(onBack = actions::dismissNext)
    NextEpisodeCard(state, onPlay = actions::playNext, onCancel = actions::dismissNext,
        modifier = Modifier.align(Alignment.BottomEnd), backdrop = backdrop)
}

// ---------------------------------------------------------------- Stage A host

/** Hidden full-size WebView behind the loading screen; reports the sniffed stream (or none). */
@Composable
private fun SnifferHost(stage: Stage.Sniffing, vm: PlayerViewModel) {
    val context = LocalContext.current
    // Amazon WebView can be missing or mid-update; then embed servers are skipped instead of crashing
    val sniffer = remember { runCatching { MediaSniffer(context) }.getOrNull() }
    if (sniffer == null) {
        LaunchedEffect(Unit) { vm.onWebViewUnavailable() }
        return
    }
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
private val dpadKeys = okKeys + setOf(
    AndroidKeyEvent.KEYCODE_DPAD_UP, AndroidKeyEvent.KEYCODE_DPAD_DOWN,
    AndroidKeyEvent.KEYCODE_DPAD_LEFT, AndroidKeyEvent.KEYCODE_DPAD_RIGHT,
)
private val horizontalKeys = setOf(
    AndroidKeyEvent.KEYCODE_DPAD_LEFT, AndroidKeyEvent.KEYCODE_DPAD_RIGHT,
    AndroidKeyEvent.KEYCODE_MEDIA_FAST_FORWARD, AndroidKeyEvent.KEYCODE_MEDIA_REWIND,
)

// ---------------------------------------------------------------- native player + tvOS-style controls

/**
 * Remote model, after the tvOS player:
 *  - Controls hidden: OK plays/pauses and shows them; ◀ ▶ skip 10 s (hold to scrub); ▲ shows them;
 *    ▼ shows them with the Info panel.
 *  - Controls shown: focus starts on the progress bar (◀ ▶ skip, hold to scrub, OK plays/pauses);
 *    ▲ goes to the round buttons (Subtitles, Audio, Playback, Next), ▼ to the tabs and their panel.
 *  - Back steps out one level: menu page → menu → panel → tabs → controls → exit.
 *  - Menu (☰) and Captions open or close Subtitles. Rewind / Fast-forward skip and scrub like ◀ ▶.
 * Focus is tracked here rather than with Compose focus, so it can't be lost while layers fade.
 */
@Composable
fun TvPlayerControls(
    player: Player,
    state: PlayerUiState,
    detail: TitleDetail,
    controls: PlayerActions,
    onExit: () -> Unit,
) {
    CompositionLocalProvider(LocalLayoutDirection provides LayoutDirection.Ltr) {
        PlayerControlsContent(player, state, detail, controls, onExit)
    }
}

@Composable
private fun PlayerControlsContent(
    player: Player,
    state: PlayerUiState,
    detail: TitleDetail,
    controls: PlayerActions,
    onExit: () -> Unit,
) {
    val reduce = ReduceMotion.current
    val backdrop = remember { GlassBackdrop() }
    DisposableEffect(backdrop) { onDispose { backdrop.release() } }
    var playerView by remember { mutableStateOf<PlayerView?>(null) }

    var osdVisible by remember { mutableStateOf(true) }
    var zone by remember { mutableStateOf(Zone.BAR) }
    // Kept by identity: the Audio button comes and goes with the track list
    var focusedButton by remember { mutableStateOf(OsdButton.SUBTITLES) }
    var tabIndex by remember { mutableIntStateOf(0) }
    var episodeIndex by remember { mutableIntStateOf(0) }
    var menu by remember { mutableStateOf<MenuState?>(null) }
    var scrubTarget by remember { mutableStateOf<Long?>(null) }
    var skipForward by remember { mutableStateOf(true) }
    var skipSeconds by remember { mutableIntStateOf(0) }
    var skipTick by remember { mutableIntStateOf(0) }
    var interaction by remember { mutableIntStateOf(0) }
    var rootOrigin by remember { mutableStateOf(Offset.Zero) }
    val buttonBounds = remember { mutableStateMapOf<OsdButton, Rect>() }
    val rootFocus = remember { FocusRequester() }
    val keys = remember { KeyRoute() }

    val buttons = buildList {
        add(OsdButton.SUBTITLES)
        if (hasAudioOptions(state)) add(OsdButton.AUDIO)
        if (state.sources.isNotEmpty()) add(OsdButton.SERVER)
        add(OsdButton.PLAYBACK)
        if (state.next != null) add(OsdButton.NEXT)
    }
    val tabs = buildList {
        add(InfoTab.INFO)
        if (detail.isSeries) add(InfoTab.EPISODES)
    }
    val currentButton = buttons.indexOf(focusedButton).let { if (it >= 0) it else 0 }
    val currentTab = tabIndex.coerceIn(0, tabs.lastIndex)

    val menuActions = remember(controls) {
        MenuActions(
            selectTrack = controls::selectTrack,
            selectServerAudio = controls::selectServerAudio,
            selectAnimeAudio = controls::selectAnimeAudio,
            selectQuality = controls::selectQuality,
            findOnlineSubtitles = controls::findOnlineSubtitles,
            selectSource = controls::switchSource,
            selectSpeed = controls::setSpeed,
            searchAllSources = controls::searchAllSources,
        )
    }
    val menuItemsNow = menu?.let { menuItems(it.page, state, menuActions) }

    fun touch() { interaction++ }
    fun showOsd(at: Zone = Zone.BAR) { osdVisible = true; zone = at; touch() }
    fun hideOsd() { osdVisible = false; menu = null; zone = Zone.BAR; scrubTarget = null }
    fun toggle() { controls.togglePlay(); osdVisible = true; touch() }

    fun openMenu(button: OsdButton) {
        val page = when (button) {
            OsdButton.SUBTITLES -> MenuPage.SUBTITLES
            OsdButton.AUDIO -> MenuPage.AUDIO
            OsdButton.SERVER -> MenuPage.SERVER
            OsdButton.PLAYBACK -> MenuPage.PLAYBACK
            OsdButton.NEXT -> { controls.playNext(); hideOsd(); return }
        }
        focusedButton = button
        osdVisible = true
        zone = Zone.BUTTONS
        scrubTarget = null
        menu = MenuState(page)
        touch()
    }

    fun moveButton(step: Int) {
        val from = buttons.indexOf(focusedButton).takeIf { it >= 0 } ?: 0
        buttons.getOrNull((from + step).coerceIn(0, buttons.lastIndex))?.let { focusedButton = it }
    }

    fun skip(forward: Boolean) {
        skipSeconds = if (skipSeconds != 0 && skipForward == forward) skipSeconds + 10 else 10
        skipForward = forward
        controls.seekBy(if (forward) 10_000L else -10_000L)
        skipTick++
        showOsd(Zone.BAR)
    }

    fun scrub(forward: Boolean, repeat: Int) {
        // Held: 10 s steps, then 30 s, then 90 s (about 0.4 s and 1.2 s into the hold)
        val step = when {
            repeat < 8 -> 10_000L
            repeat < 24 -> 30_000L
            else -> 90_000L
        }
        val end = if (state.durationMs > 0) (state.durationMs - 1_000).coerceAtLeast(0) else Long.MAX_VALUE
        val base = scrubTarget ?: state.positionMs
        scrubTarget = (base + if (forward) step else -step).coerceIn(0, end)
        skipSeconds = 0
        showOsd(Zone.BAR)
    }

    fun commitScrub(play: Boolean = false) {
        scrubTarget?.let(controls::seekTo)
        scrubTarget = null
        if (play) controls.play()
        touch()
    }

    /** ◀ ▶, Rewind, Fast-forward: a tap skips 10 s while playing; holding (or any press while paused) scrubs. */
    fun horizontal(event: KeyEvent, forward: Boolean) {
        val repeat = event.nativeKeyEvent.repeatCount
        if (scrubTarget == null && repeat == 0 && state.playWhenReady) skip(forward) else scrub(forward, repeat)
    }

    fun back() {
        val m = menu
        when {
            m != null -> { if (!m.pop()) menu = null; touch() }
            scrubTarget != null -> { scrubTarget = null; touch() }
            osdVisible && zone == Zone.PANEL -> { zone = Zone.TABS; touch() }
            osdVisible && zone == Zone.TABS -> { zone = Zone.BAR; touch() }
            osdVisible -> hideOsd()
            else -> onExit()
        }
    }
    BackHandler(onBack = ::back)

    fun onZoneKey(code: Int, event: KeyEvent) {
        val firstPress = event.nativeKeyEvent.repeatCount == 0
        when (zone) {
            Zone.BAR -> when (code) {
                AndroidKeyEvent.KEYCODE_DPAD_LEFT -> horizontal(event, false)
                AndroidKeyEvent.KEYCODE_DPAD_RIGHT -> horizontal(event, true)
                AndroidKeyEvent.KEYCODE_DPAD_UP -> if (scrubTarget == null) zone = Zone.BUTTONS
                AndroidKeyEvent.KEYCODE_DPAD_DOWN -> if (scrubTarget == null) zone = Zone.TABS
                in okKeys -> if (firstPress) { if (scrubTarget != null) commitScrub(play = true) else toggle() }
            }
            Zone.BUTTONS -> when (code) {
                AndroidKeyEvent.KEYCODE_DPAD_LEFT -> moveButton(-1)
                AndroidKeyEvent.KEYCODE_DPAD_RIGHT -> moveButton(1)
                AndroidKeyEvent.KEYCODE_DPAD_DOWN -> zone = Zone.BAR
                in okKeys -> if (firstPress) buttons.getOrNull(currentButton)?.let(::openMenu)
            }
            Zone.TABS -> when (code) {
                // Read the state itself, not this frame's copy: two presses can arrive before a redraw
                AndroidKeyEvent.KEYCODE_DPAD_LEFT -> tabIndex = (tabIndex.coerceIn(0, tabs.lastIndex) - 1).coerceAtLeast(0)
                AndroidKeyEvent.KEYCODE_DPAD_RIGHT -> tabIndex = (tabIndex.coerceIn(0, tabs.lastIndex) + 1).coerceAtMost(tabs.lastIndex)
                AndroidKeyEvent.KEYCODE_DPAD_UP -> zone = Zone.BAR
                AndroidKeyEvent.KEYCODE_DPAD_DOWN, in okKeys -> {
                    if (tabs[tabIndex.coerceIn(0, tabs.lastIndex)] == InfoTab.EPISODES && state.episodes.isNotEmpty()) {
                        episodeIndex = currentEpisode(state)?.let(state.episodes::indexOf)?.coerceAtLeast(0) ?: 0
                        zone = Zone.PANEL
                    }
                }
            }
            Zone.PANEL -> when (code) {
                AndroidKeyEvent.KEYCODE_DPAD_LEFT -> episodeIndex = (episodeIndex - 1).coerceAtLeast(0)
                AndroidKeyEvent.KEYCODE_DPAD_RIGHT -> episodeIndex = (episodeIndex + 1).coerceAtMost(state.episodes.lastIndex)
                AndroidKeyEvent.KEYCODE_DPAD_UP -> zone = Zone.TABS
                in okKeys -> if (firstPress) {
                    val episode = state.episodes.getOrNull(episodeIndex)
                    if (episode != null && episode.aired) {
                        controls.playEpisode(EpisodeRef(state.episodesSeason ?: state.season, episode.n))
                        hideOsd()
                    }
                }
            }
        }
    }

    /** Key down; true when the controls used it. */
    fun onKeyDown(code: Int, event: KeyEvent): Boolean {
        // Back acts on release (below); taking the press too stops Compose moving focus on it
        if (code == AndroidKeyEvent.KEYCODE_BACK) return true
        when (code) {
            AndroidKeyEvent.KEYCODE_MEDIA_PLAY_PAUSE -> { if (scrubTarget != null) commitScrub(play = true) else toggle(); return true }
            AndroidKeyEvent.KEYCODE_MEDIA_PLAY -> { if (scrubTarget != null) commitScrub(play = true) else controls.play(); showOsd(); return true }
            AndroidKeyEvent.KEYCODE_MEDIA_PAUSE -> { controls.pause(); showOsd(); return true }
            AndroidKeyEvent.KEYCODE_MEDIA_FAST_FORWARD -> { menu = null; horizontal(event, true); return true }
            AndroidKeyEvent.KEYCODE_MEDIA_REWIND -> { menu = null; horizontal(event, false); return true }
            AndroidKeyEvent.KEYCODE_MEDIA_NEXT -> { if (state.next != null) controls.playNext(); return true }
        }
        // The Up Next card uses real focus for its two buttons
        if (state.nextOffered) return false

        if (code == AndroidKeyEvent.KEYCODE_CAPTIONS || code == AndroidKeyEvent.KEYCODE_MENU) {
            // Fire TV's ☰ toggles subtitles, like Prime Video
            if (menu?.stack?.firstOrNull() == MenuPage.SUBTITLES) { menu = null; zone = Zone.BUTTONS; touch() }
            else openMenu(OsdButton.SUBTITLES)
            return true
        }
        menu?.let { m ->
            val used = handleMenuKey(code, m, menuItemsNow ?: menuItems(m.page, state, menuActions)) {
                menu = null
                zone = Zone.BUTTONS
            }
            touch()
            return used || code in dpadKeys
        }
        if (code !in dpadKeys) return false
        if (!osdVisible) {
            when (code) {
                in okKeys -> if (event.nativeKeyEvent.repeatCount == 0) { toggle(); showOsd() }
                AndroidKeyEvent.KEYCODE_DPAD_LEFT -> horizontal(event, false)
                AndroidKeyEvent.KEYCODE_DPAD_RIGHT -> horizontal(event, true)
                AndroidKeyEvent.KEYCODE_DPAD_UP -> showOsd(Zone.BAR)
                AndroidKeyEvent.KEYCODE_DPAD_DOWN -> { tabIndex = 0; showOsd(Zone.TABS) } // ▼ opens Info, like a swipe down
            }
            return true
        }
        touch()
        onZoneKey(code, event)
        return true
    }

    /** Key up; true when the controls used it. */
    fun onKeyUp(code: Int, event: KeyEvent): Boolean {
        if (code == AndroidKeyEvent.KEYCODE_BACK) {
            if (!event.nativeKeyEvent.isCanceled) {
                // One press closes the Up Next card (as Cancel would), else steps back a level
                if (state.nextOffered) controls.dismissNext() else back()
            }
            return true
        }
        // Releasing a held ◀ ▶ while playing jumps to where the scrub got to
        if (code in horizontalKeys && scrubTarget != null && state.playWhenReady && menu == null) commitScrub()
        return !state.nextOffered && (code in dpadKeys || code in horizontalKeys)
    }

    fun onKey(event: KeyEvent): Boolean {
        val code = event.nativeKeyEvent.keyCode
        if (event.type == KeyEventType.KeyDown) {
            val used = onKeyDown(code, event)
            if (used) keys.pressed += code
            return used
        }
        if (event.type != KeyEventType.KeyUp) return false
        // The release of a press the controls used is theirs too, even if focus moved meanwhile: an OK
        // that resumed playback must not click the Up Next card that appeared before it was let go.
        val ours = keys.pressed.remove(code)
        return onKeyUp(code, event) || ours
    }
    // Two references to a local function compare equal, so Modifier.onPreviewKeyEvent(::onKey) would
    // keep the first composition's handler and its stale values. Route keys through a holder instead.
    SideEffect { keys.handler = ::onKey }

    // Hide the controls after a quiet spell while playing (longer while browsing Info / Episodes)
    LaunchedEffect(osdVisible, interaction, state.isPlaying, menu, zone, scrubTarget) {
        if (!osdVisible || menu != null || scrubTarget != null || !state.isPlaying) return@LaunchedEffect
        delay(if (zone == Zone.BAR || zone == Zone.BUTTONS) 5_000 else 12_000)
        hideOsd()
    }
    LaunchedEffect(skipTick) {
        if (skipTick > 0) { delay(900); skipSeconds = 0 }
    }
    // The Up Next card takes over; give focus back to the root once it goes
    LaunchedEffect(state.nextOffered) {
        if (state.nextOffered) hideOsd() else runCatching { rootFocus.requestFocus() }
    }
    // A new episode (from the tabs or Up Next) starts with fresh controls
    LaunchedEffect(state.season, state.episode) { episodeIndex = 0 }

    // Frosted glass: refresh the blurred video copy while any glass is on screen
    val glassOn = osdVisible || menu != null || skipSeconds != 0 || state.nextOffered
    val playing by rememberUpdatedState(state.isPlaying)
    LaunchedEffect(glassOn, playerView) {
        if (!glassOn) return@LaunchedEffect
        while (true) {
            backdrop.capture(playerView?.videoSurfaceView)
            delay(if (playing) 300 else 800)
        }
    }

    val panelOpen = osdVisible && (zone == Zone.TABS || zone == Zone.PANEL)
    val density = LocalDensity.current
    val liftPx = with(density) {
        when {
            panelOpen -> (OSD_HEIGHT + TvDims.PanelHeight + 14.dp).roundToPx()
            osdVisible -> OSD_HEIGHT.roundToPx()
            else -> 0
        }
    }
    // The screensaver may start while paused (Fire TV starts it after a few idle minutes)
    val keepAwake = state.playWhenReady
    val fadeMs = if (reduce) 0 else 180

    // TalkBack / VoiceView: the controls draw their own focus, so say where it is
    val spoken: String? = when {
        !osdVisible || state.nextOffered -> null
        menu != null -> {
            val m = menu!!
            val items = menuItemsNow.orEmpty()
            val option = items.getOrNull(m.focusedIndex(items)) as? MenuItem.Option
            listOfNotNull(m.page.title, option?.label, if (option?.selected == true) "selected" else null).joinToString(", ")
        }
        scrubTarget != null -> "Go to ${formatTime(scrubTarget!!)}"
        zone == Zone.BAR -> if (state.playWhenReady) "Progress bar, playing" else "Progress bar, paused"
        zone == Zone.BUTTONS -> "${focusedButton.label} button"
        zone == Zone.TABS -> "${tabs[currentTab].label} tab"
        else -> state.episodes.getOrNull(episodeIndex)?.let { e ->
            listOfNotNull("Episode ${e.n}", e.displayName()).joinToString(", ")
        }
    }

    Box(
        Modifier
            .fillMaxSize()
            .onGloballyPositioned { rootOrigin = it.positionInRoot() }
            .onPreviewKeyEvent { keys.handler(it) }
            .focusRequester(rootFocus)
            // Keep the parent in the focus tree while its children fade in and out.
            .focusable()
            .semantics { spoken?.let { contentDescription = it; liveRegion = LiveRegionMode.Polite } }
    ) {
        AndroidView(
            factory = { ctx ->
                PlayerView(ctx).apply {
                    layoutParams = ViewGroup.LayoutParams(ViewGroup.LayoutParams.MATCH_PARENT, ViewGroup.LayoutParams.MATCH_PARENT)
                    useController = false
                    this.player = player
                    isFocusable = false
                    descendantFocusability = ViewGroup.FOCUS_BLOCK_DESCENDANTS
                    // Same text size as before, but measured on the whole screen, so the lift below doesn't shrink it
                    val captions = ctx.getSystemService(CaptioningManager::class.java)
                    val scale = if (captions?.isEnabled == true) captions.fontScale else 1f
                    subtitleView?.setFractionalTextSize(SubtitleView.DEFAULT_TEXT_SIZE_FRACTION * scale, true)
                }.also { playerView = it }
            },
            update = {
                // Subtitles move up while the controls are showing
                it.subtitleView?.setPadding(0, 0, 0, liftPx)
                it.keepScreenOn = keepAwake
            },
            onRelease = { it.player = null; backdrop.clear() },
            modifier = Modifier.fillMaxSize(),
        )

        if (state.buffering && scrubTarget == null && menu == null && !panelOpen) {
            Spinner(Modifier.align(Alignment.Center).size(44.dp))
        }

        AnimatedVisibility(
            visible = osdVisible && !state.nextOffered,
            modifier = Modifier.fillMaxSize(),
            enter = fadeIn(tween(fadeMs)),
            exit = fadeOut(tween(fadeMs)),
        ) {
            TransportOverlay(
                state = state,
                detail = detail,
                zone = zone,
                buttons = buttons,
                buttonIndex = currentButton,
                menuOpen = menu != null,
                tabs = tabs,
                tabIndex = currentTab,
                episodeIndex = episodeIndex,
                scrubTarget = scrubTarget,
                backdrop = backdrop,
                onButtonBounds = { b, r -> buttonBounds[b] = r },
            )
        }

        // Where the focused button is; read while laying out, so moving buttons don't recompose this
        val anchor: () -> Rect? = { buttonBounds[focusedButton]?.translate(-rootOrigin) }

        // Name of the focused button, floating above it
        if (osdVisible && zone == Zone.BUTTONS && menu == null && !state.nextOffered) {
            Text(
                focusedButton.label, style = TvType.Caption, color = TvColors.Primary,
                modifier = Modifier.anchoredAbove(anchor, gap = 12.dp, alignEnd = false),
            )
        }

        val shownMenu = menu
        if (shownMenu != null && menuItemsNow != null) {
            val appear = remember(shownMenu) { Animatable(if (reduce) 1f else 0f) }
            LaunchedEffect(shownMenu) { appear.animateTo(1f, tween(170)) }
            GlassMenu(
                menu = shownMenu,
                items = menuItemsNow,
                backdrop = backdrop,
                modifier = Modifier
                    .anchoredAbove(anchor, gap = 14.dp, alignEnd = true)
                    .graphicsLayer {
                        alpha = appear.value
                        val s = 0.94f + 0.06f * appear.value
                        scaleX = s; scaleY = s
                        transformOrigin = TransformOrigin(1f, 1f)
                    },
            )
        }

        AnimatedVisibility(
            visible = skipSeconds != 0 && menu == null && !state.nextOffered,
            modifier = Modifier.align(if (skipForward) Alignment.CenterEnd else Alignment.CenterStart)
                .padding(horizontal = 110.dp),
            enter = fadeIn(tween(if (reduce) 0 else 90)) + scaleIn(tween(if (reduce) 0 else 140), initialScale = 0.85f),
            exit = fadeOut(tween(if (reduce) 0 else 220)) + scaleOut(tween(if (reduce) 0 else 220), targetScale = 1.08f),
        ) {
            SkipIndicator(skipForward, skipSeconds.coerceAtLeast(10), backdrop)
        }

        // Keep the focused offer inside the native remote handler for pause and rewind.
        if (state.nextOffered) UpNext(controls, state, backdrop)
    }
    LaunchedEffect(Unit) { runCatching { rootFocus.requestFocus() } }
}

/** Holds the latest key handler (so the root's modifier never needs replacing) and the keys it took. */
private class KeyRoute {
    var handler: (KeyEvent) -> Boolean = { false }
    /** Key codes whose press the controls used; their release is consumed too. */
    val pressed = HashSet<Int>()
}

/**
 * Lays a child out at its natural size, just above [anchor] (in this box's coordinates): either
 * centred on it or with its right edge on the anchor's right edge, kept inside the safe area.
 * [anchor] is read during layout; with no anchor yet, nothing is placed.
 */
private fun Modifier.anchoredAbove(anchor: () -> Rect?, gap: Dp, alignEnd: Boolean, margin: Dp = TvDims.SideMargin) =
    layout { measurable, constraints ->
        val placeable = measurable.measure(constraints.copy(minWidth = 0, minHeight = 0))
        val rect = anchor()
        layout(constraints.maxWidth, constraints.maxHeight) {
            if (rect == null) return@layout
            val m = margin.roundToPx()
            val rawX = if (alignEnd) rect.right.roundToInt() + 6.dp.roundToPx() - placeable.width
            else (rect.center.x - placeable.width / 2f).roundToInt()
            val x = rawX.coerceIn(m, max(m, constraints.maxWidth - m - placeable.width))
            val y = (rect.top - gap.toPx() - placeable.height).roundToInt().coerceAtLeast(24.dp.roundToPx())
            placeable.place(x, y)
        }
    }

// ---------------------------------------------------------------- Stage B: shielded WebView

@Composable
private fun WebPlayer(vm: PlayerViewModel, stage: Stage.Web, state: PlayerUiState, onExit: () -> Unit) {
    val context = LocalContext.current
    var menuOpen by remember { mutableStateOf(false) }
    val web = remember {
        runCatching {
            ShieldedWebPlayer(context, object : ShieldedWebPlayer.Listener {
                override fun onProgress(positionSeconds: Double, durationSeconds: Double) = vm.onWebProgress(positionSeconds, durationSeconds)
                override fun onEnded() = vm.onWebEnded()
                override fun onRendererGone() = vm.onWebRendererGone()
            })
        }.getOrNull()
    }
    if (web == null) {
        LaunchedEffect(Unit) { vm.onWebViewUnavailable() }
        return
    }
    // Home pressed: the page's video pauses with the app
    LifecycleEventEffect(Lifecycle.Event.ON_STOP) { web.onHostPaused() }
    LifecycleEventEffect(Lifecycle.Event.ON_START) { web.onHostResumed() }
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
    // Back: first press opens the menu (the page itself has the remote otherwise)
    BackHandler(enabled = !menuOpen) { menuOpen = true }
    if (menuOpen && !state.nextOffered) {
        WebMenu(
            state = state,
            onSource = { menuOpen = false; vm.switchSource(it) },
            onSelectAnimeAudio = { menuOpen = false; vm.selectAnimeAudio(it) },
            onExit = onExit,
            onClose = { menuOpen = false; web.view.requestFocus() },
        )
    }
}

/** The embed page's menu, in the same glass style as the native player's popovers. */
@Composable
private fun WebMenu(
    state: PlayerUiState,
    onSource: (PlaybackSource) -> Unit,
    onSelectAnimeAudio: (String) -> Unit,
    onExit: () -> Unit,
    onClose: () -> Unit,
) {
    val focus = remember { FocusRequester() }
    val menu = remember { MenuState(MenuPage.WEB) }
    val serverActions = remember(onSource) {
        MenuActions({ _, _ -> }, {}, {}, {}, {}, onSource, {})
    }
    val items: List<MenuItem> = when (menu.page) {
        MenuPage.WEB -> buildList {
            add(MenuItem.Header("PLAYER"))
            add(MenuItem.Option("Back to Video"))
            if (state.animeAudioOptions.isNotEmpty()) {
                val current = state.animeAudioOptions.firstOrNull { it.selected }?.audio ?: PlaybackSource.AUDIO_SUB
                val next = if (current == PlaybackSource.AUDIO_DUB) PlaybackSource.AUDIO_SUB else PlaybackSource.AUDIO_DUB
                add(MenuItem.Option(if (next == PlaybackSource.AUDIO_DUB) "Switch to Dub" else "Switch to Sub", id = "anime-audio") {
                    onSelectAnimeAudio(next)
                })
            }
            state.current?.let { current -> add(MenuItem.Option("Reload") { onSource(current) }) }
            if (state.sources.size > 1) add(MenuItem.Option("Server", detail = state.current?.label, opens = MenuPage.WEB_SERVERS))
            add(MenuItem.Divider)
            add(MenuItem.Option("Exit Player", action = onExit))
        }
        else -> menuItems(menu.page, state, serverActions)
    }
    Box(
        Modifier.fillMaxSize()
            .background(Brush.verticalGradient(0f to Color.Transparent, 0.45f to Color.Transparent, 1f to Color.Black.copy(alpha = 0.8f)))
            .onPreviewKeyEvent { event ->
                val code = event.nativeKeyEvent.keyCode
                if (code == AndroidKeyEvent.KEYCODE_BACK) {
                    if (event.type == KeyEventType.KeyUp && !event.nativeKeyEvent.isCanceled) {
                        handleMenuKey(code, menu, items, onClose)
                    }
                    return@onPreviewKeyEvent true
                }
                if (event.type != KeyEventType.KeyDown) return@onPreviewKeyEvent code in dpadKeys
                handleMenuKey(code, menu, items, onClose) || code in dpadKeys
            }
            .focusRequester(focus)
            .focusable(),
    ) {
        Column(
            Modifier.align(Alignment.BottomStart).padding(start = TvDims.SideMargin, bottom = TvDims.BottomMargin)
                .fillMaxWidth(0.55f),
        ) {
            state.episodeLabel?.let { Text(it, style = TvType.Subtitle, color = TvColors.Secondary) }
            Text(state.title, style = TvType.Title, color = TvColors.Primary, maxLines = 2, overflow = TextOverflow.Ellipsis)
        }
        GlassMenu(
            menu = menu,
            items = items,
            backdrop = null,
            modifier = Modifier.align(Alignment.BottomEnd).padding(end = TvDims.SideMargin, bottom = TvDims.BottomMargin),
        )
    }
    LaunchedEffect(Unit) { runCatching { focus.requestFocus() } }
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
    LaunchedEffect(Unit) { runCatching { first.requestFocus() } }
}

// ---------------------------------------------------------------- loading / failure

@Composable
private fun StatusScreen(state: PlayerUiState, backdrop: String?, onExit: () -> Unit) {
    BackHandler(onBack = onExit)
    Box(Modifier.fillMaxSize().background(Color.Black)) {
        if (backdrop != null) RemoteImage(Images.hero(backdrop), null, Modifier.fillMaxSize())
        Box(Modifier.fillMaxSize().background(Brush.verticalGradient(
            0f to Color.Black.copy(alpha = 0.25f), 0.5f to Color.Black.copy(alpha = 0.35f), 1f to Color.Black.copy(alpha = 0.92f),
        )))
        Spinner(Modifier.align(Alignment.Center).size(44.dp))
        Column(
            Modifier.align(Alignment.BottomStart).fillMaxWidth()
                .padding(start = TvDims.SideMargin, end = TvDims.SideMargin, bottom = TvDims.BottomMargin + 12.dp),
            verticalArrangement = Arrangement.spacedBy(4.dp),
        ) {
            state.episodeLabel?.let { Text(it, style = TvType.Subtitle, color = TvColors.Secondary) }
            Text(state.title, style = TvType.Title, color = TvColors.Primary, maxLines = 2, overflow = TextOverflow.Ellipsis)
            Text((state.stage as? Stage.Loading)?.message ?: "Loading…", style = TvType.Caption, color = TvColors.Secondary)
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
                Text(state.title, style = TvType.Headline, color = TvColors.Primary)
                Text(message, style = TvType.Body, color = CineColors.Muted)
                Row(horizontalArrangement = Arrangement.spacedBy(12.dp)) {
                    Button(onClick = vm::retry, modifier = Modifier.focusRequester(first)) { Text("Try again") }
                    if (state.sources.size > 1) OutlinedButton(onClick = { servers = true }) { Text("Change server") }
                    OutlinedButton(onClick = onExit) { Text("Back") }
                }
            }
            LaunchedEffect(Unit) { runCatching { first.requestFocus() } }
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
