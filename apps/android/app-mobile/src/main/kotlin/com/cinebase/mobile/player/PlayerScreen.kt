package com.cinebase.mobile.player

import android.graphics.Rect
import androidx.activity.compose.BackHandler
import androidx.compose.animation.AnimatedContent
import androidx.compose.animation.AnimatedVisibility
import androidx.compose.animation.animateContentSize
import androidx.compose.animation.fadeIn
import androidx.compose.animation.fadeOut
import androidx.compose.animation.togetherWith
import androidx.compose.foundation.background
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.ExperimentalLayoutApi
import androidx.compose.foundation.layout.FlowRow
import androidx.compose.foundation.layout.WindowInsets
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.safeDrawing
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.layout.widthIn
import androidx.compose.foundation.layout.windowInsetsPadding
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.foundation.verticalScroll
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.automirrored.rounded.ArrowBack
import androidx.compose.material.icons.rounded.CloudOff
import androidx.compose.material.icons.rounded.LockOpen
import androidx.compose.material.icons.rounded.Replay
import androidx.compose.material.icons.rounded.SmartDisplay
import androidx.compose.material.icons.rounded.VideocamOff
import androidx.compose.material3.CircularProgressIndicator
import androidx.compose.material3.Icon
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableIntStateOf
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.saveable.rememberSaveable
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.alpha
import androidx.compose.ui.graphics.Brush
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.graphics.vector.ImageVector
import androidx.compose.ui.layout.boundsInWindow
import androidx.compose.ui.layout.onGloballyPositioned
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.platform.LocalView
import androidx.compose.ui.semantics.LiveRegionMode
import androidx.compose.ui.semantics.heading
import androidx.compose.ui.semantics.liveRegion
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.text.style.TextAlign
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.dp
import androidx.compose.ui.viewinterop.AndroidView
import androidx.lifecycle.compose.LifecycleStartEffect
import androidx.lifecycle.createSavedStateHandle
import androidx.lifecycle.viewmodel.compose.viewModel
import com.cinebase.core.model.TitleRef
import com.cinebase.mobile.LocalApp
import com.cinebase.mobile.title.openVideo
import com.cinebase.mobile.ui.Corners
import com.cinebase.mobile.ui.MainButton
import com.cinebase.mobile.ui.Motion
import com.cinebase.mobile.ui.Picture
import com.cinebase.mobile.ui.Pictures
import com.cinebase.mobile.ui.RoundButton
import com.cinebase.mobile.ui.SideButton
import com.cinebase.mobile.ui.Tones
import kotlinx.coroutines.delay

/** What is open beside the picture. */
enum class Panel(val title: String) { EPISODES("Episodes"), TRACKS("Subtitles & audio"), SPEED("Speed"), PARTY("Watch party") }

@Composable
fun PlayerScreen(ref: TitleRef, season: Int?, episode: Int?) {
    val app = LocalApp.current
    val context = LocalContext.current
    val view = LocalView.current
    val activity = remember(context) { context.activity() }
    val vm = viewModel { PhonePlayerViewModel(context.applicationContext, app.container, app.session.profile.id, createSavedStateHandle()) }
    LaunchedEffect(ref, season, episode) { vm.open(ref, season, episode) }

    var controls by rememberSaveable { mutableStateOf(true) }
    var panel by rememberSaveable { mutableStateOf<Panel?>(null) }
    var locked by rememberSaveable { mutableStateOf(false) }
    var unlock by remember { mutableStateOf(false) }
    var fill by rememberSaveable { mutableStateOf(false) }
    var dragging by remember { mutableStateOf(false) }
    /** Every touch of a button makes the buttons stay a little longer. */
    var touches by remember { mutableIntStateOf(0) }
    var bounds by remember { mutableStateOf<Rect?>(null) }
    val explores = touchExploration()
    val plays = vm.phase == Phase.PLAYING
    /** The film can be seen; until then the waiting page lies over it. */
    val shows = plays && vm.hasPicture

    FullScreen(activity)
    val small = pictureInPicture(activity, wanted = plays && vm.isGoing, size = vm.videoSize, bounds = { bounds })
    LifecycleStartEffect(vm) {
        vm.onStart()
        onStopOrDispose { if (activity?.isChangingConfigurations != true) vm.onStop() }
    }
    LaunchedEffect(vm.isFinished, small) { if (vm.isFinished && !small) app.nav.back() }
    LaunchedEffect(small) { if (small) { panel = null; controls = false } }
    // Paused for long: the screen may go off
    val awake = vm.phase == Phase.FINDING || (plays && vm.isGoing)
    LaunchedEffect(awake) { view.keepScreenOn = awake }
    androidx.compose.runtime.DisposableEffect(view) { onDispose { view.keepScreenOn = false } }

    LaunchedEffect(controls, vm.isGoing, dragging, panel, explores, touches, shows) {
        if (controls && shows && vm.isGoing && !dragging && panel == null && !explores) { delay(3_500); controls = false }
    }
    // Paused from outside (headset, a call): show that it stands still
    LaunchedEffect(vm.isGoing) { if (plays && !vm.isGoing && !small && !locked) controls = true }
    LaunchedEffect(unlock, touches) { if (unlock && !explores) { delay(3_000); unlock = false } }
    // Whatever happens next, begin with the buttons
    LaunchedEffect(vm.phase) { if (!plays) { panel = null; locked = false } else if (!small) controls = true }

    BackHandler(locked) { unlock = true; touches++ }

    Box(
        Modifier.fillMaxSize().background(Color.Black).onGloballyPositioned { val b = it.boundsInWindow(); bounds = Rect(b.left.toInt(), b.top.toInt(), b.right.toInt(), b.bottom.toInt()) },
    ) {
        // Also while it looks: the first picture is drawn before the waiting page goes
        if (plays || vm.phase == Phase.FINDING) {
            AndroidView(
                factory = ::VideoView, modifier = Modifier.fillMaxSize(),
                update = { it.attach(vm.player); it.cover(!vm.hasPicture); it.fill(fill && !small); it.raise(shows && controls && panel == null && !small) },
                onRelease = { it.detach() },
            )
        }
        AnimatedVisibility(!shows && !small, enter = fadeIn(Motion.quick()), exit = fadeOut(Motion.page())) { Waiting(vm) { app.nav.back() } }
        if (shows) {
            if (!small) {
                Gestures(
                    vm, activity, locked = locked, fill = fill, onFill = { fill = it },
                    onTap = { touches++; if (locked) unlock = !unlock else if (panel != null) panel = null else controls = !controls },
                )
                val open = controls && !locked && panel == null
                AnimatedVisibility(open, enter = fadeIn(Motion.normal()), exit = fadeOut(Motion.normal())) {
                    Controls(
                        vm, onBack = { vm.pause(); app.nav.back() }, onTouch = { touches++ }, onDragging = { dragging = it },
                        onLock = { locked = true; unlock = true; controls = false; touches++ }, onPanel = { panel = it },
                    )
                }
                Buffering(vm.isBuffering && !open, 52.dp, Modifier.align(Alignment.Center))
                if (panel == null && !locked) Offers(vm, controls, Modifier.align(Alignment.BottomEnd))
                AnimatedVisibility(locked && unlock, Modifier.align(Alignment.BottomCenter), enter = fadeIn(Motion.normal()), exit = fadeOut(Motion.normal())) {
                    Column(Modifier.fillMaxWidth().background(foot).windowInsetsPadding(WindowInsets.safeDrawing).padding(start = 20.dp, top = 40.dp, end = 20.dp, bottom = 20.dp), Arrangement.spacedBy(8.dp), Alignment.CenterHorizontally) {
                        RoundButton(Icons.Rounded.LockOpen, "Unlock", { locked = false; unlock = false; controls = true; touches++ }, size = 56.dp, back = Color.White, tint = Color.Black)
                        Text("Screen locked. Tap to unlock.", style = MaterialTheme.typography.labelLarge, color = Color.White)
                    }
                }
            }
        }

        if (!small) {
            SidePanel(panel.takeIf { shows }, onClose = { panel = null; controls = true }) { p ->
                when (p) {
                    Panel.EPISODES -> EpisodesPanel(vm) { s, e -> panel = null; vm.play(s, e) }
                    Panel.TRACKS -> TracksPanel(vm)
                    Panel.SPEED -> SpeedPanel(vm)
                    Panel.PARTY -> PartyPanel(vm)
                }
            }
            val note = vm.party.notice ?: vm.party.waitingFor
            AnimatedVisibility(note != null, Modifier.align(Alignment.TopCenter), enter = fadeIn(Motion.normal()), exit = fadeOut(Motion.normal())) {
                val shown = remember { mutableStateOf("") }.apply { if (note != null) value = note }
                Text(
                    shown.value, Modifier.windowInsetsPadding(WindowInsets.safeDrawing).padding(top = 64.dp, start = 16.dp, end = 16.dp).widthIn(max = 480.dp)
                        .background(Tones.Panel, RoundedCornerShape(Corners.Sheet)).padding(horizontal = 18.dp, vertical = 10.dp).semantics { liveRegion = LiveRegionMode.Polite },
                    style = MaterialTheme.typography.titleSmall, color = Color.White, textAlign = TextAlign.Center,
                )
            }
        }
    }
}

/** Everything that is not the film: looking for it, or why there is none. */
@Composable
private fun Waiting(vm: PhonePlayerViewModel, onBack: () -> Unit) {
    val app = LocalApp.current
    val context = LocalContext.current
    val item = vm.detail?.item
    val trailer: (() -> Unit)? = vm.trailer?.let { key -> { openVideo(context, key) { app.say(it) } } }
    Box(Modifier.fillMaxSize().background(Color.Black)) {
        (item?.backdropUrl ?: item?.posterUrl)?.let { Picture(app.container.resolve(Pictures.hero(it)), null, Modifier.fillMaxSize().alpha(.5f), ghost = false) }
        Box(Modifier.fillMaxSize().background(dusk))
        AnimatedContent(if (vm.phase == Phase.PLAYING) Phase.FINDING else vm.phase, Modifier.fillMaxSize(), { fadeIn(Motion.normal()) togetherWith fadeOut(Motion.quick()) }, Alignment.Center, label = "waiting") { phase -> when (phase) {
            Phase.NO_STREAM -> Trouble(Icons.Rounded.VideocamOff, "No stream for this title yet", "The CineBase server has no direct source for ${listOfNotNull(item?.title ?: "it", vm.placeLabel?.replace(' ', '\u00A0')).joinToString(", ")}.", vm::retry, onBack, trailer)
            Phase.LOST -> Trouble(Icons.Rounded.CloudOff, "Connection lost", if (vm.position >= 5_000) "Check your internet connection. It goes on where you left off, at ${clock(vm.position)}." else "Check your internet connection.", vm::retry, onBack)
            Phase.TROUBLE -> Trouble(Icons.Rounded.CloudOff, "This isn’t playing", vm.trouble, vm::retry, onBack, trailer)
            else -> Column(Modifier.fillMaxSize().windowInsetsPadding(WindowInsets.safeDrawing).padding(32.dp), Arrangement.spacedBy(4.dp, Alignment.CenterVertically), Alignment.CenterHorizontally) {
                CircularProgressIndicator(Modifier.padding(bottom = 16.dp).size(44.dp), color = Color.White, strokeWidth = 3.dp)
                Text(vm.detail?.item?.title ?: "Getting ready…", style = MaterialTheme.typography.titleLarge, color = Color.White, textAlign = TextAlign.Center, maxLines = 2, overflow = TextOverflow.Ellipsis)
                vm.subtitle?.let { Text(it, style = MaterialTheme.typography.bodyMedium, color = Tones.Muted, textAlign = TextAlign.Center) }
            }
        } }
        RoundButton(Icons.AutoMirrored.Rounded.ArrowBack, "Back", onBack, Modifier.windowInsetsPadding(WindowInsets.safeDrawing).padding(8.dp), back = Color.Transparent)
    }
}

private val foot = Brush.verticalGradient(listOf(Color.Transparent, Color.Black.copy(alpha = .7f)))
private val dusk = Brush.verticalGradient(listOf(Color.Black.copy(alpha = .5f), Color.Black.copy(alpha = .45f), Color.Black.copy(alpha = .9f)))

@OptIn(ExperimentalLayoutApi::class)
@Composable
private fun Trouble(icon: ImageVector, title: String, text: String?, onRetry: () -> Unit, onBack: () -> Unit, onTrailer: (() -> Unit)? = null) {
    Column(
        Modifier.fillMaxSize().windowInsetsPadding(WindowInsets.safeDrawing).verticalScroll(rememberScrollState()).padding(horizontal = 32.dp, vertical = 56.dp),
        Arrangement.spacedBy(10.dp, Alignment.CenterVertically), Alignment.CenterHorizontally,
    ) {
        Icon(icon, null, Modifier.size(44.dp), tint = Tones.Muted)
        Text(title, Modifier.semantics { heading() }, style = MaterialTheme.typography.titleLarge, color = Color.White, textAlign = TextAlign.Center)
        if (text != null) Text(text, Modifier.widthIn(max = 440.dp), style = MaterialTheme.typography.bodyMedium, color = Tones.Muted, textAlign = TextAlign.Center)
        FlowRow(Modifier.padding(top = 10.dp).animateContentSize(Motion.normal()), Arrangement.spacedBy(10.dp, Alignment.CenterHorizontally), Arrangement.spacedBy(8.dp)) {
            MainButton("Try again", onRetry, icon = Icons.Rounded.Replay)
            if (onTrailer != null) SideButton("Watch trailer", onTrailer, icon = Icons.Rounded.SmartDisplay)
            SideButton("Back", onBack)
        }
    }
}
