package com.cinebase.mobile

import androidx.compose.animation.core.Animatable
import androidx.compose.animation.core.tween
import androidx.compose.foundation.background
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.material3.MaterialTheme
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.SideEffect
import androidx.compose.runtime.getValue
import androidx.compose.runtime.key
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.setValue
import androidx.compose.ui.Modifier
import androidx.compose.ui.graphics.graphicsLayer
import androidx.lifecycle.compose.collectAsStateWithLifecycle
import com.cinebase.core.data.SessionState
import com.cinebase.mobile.account.SignInScreen
import com.cinebase.mobile.account.StartScreen
import com.cinebase.mobile.account.WhoIsWatchingScreen
import com.cinebase.mobile.ui.Motion

/** Which part of the app shows follows the session (same states as the TV app). */
@Composable
fun AppRoot(container: MobileContainer, resume: Boolean) {
    val state by container.session.state.collectAsStateWithLifecycle()
    // In the app's scope: rotating or folding the phone during the first second must not cancel it
    LaunchedEffect(Unit) { container.restoreOnce(resume) }
    // One part fades out before the next one fades in: two of them at once (the whole app twice, when
    // another profile is chosen) would be heavy, and both would listen to the back button
    var shown by remember { mutableStateOf(state) }
    val alpha = remember { Animatable(1f) }
    val now = if (shown.part == state.part) state else shown
    SideEffect { if (shown.part == state.part) shown = state }
    LaunchedEffect(state.part) {
        if (shown.part != state.part) {
            alpha.animateTo(0f, tween(110, easing = Motion.Out))
            shown = state
        }
        alpha.animateTo(1f, Motion.page())
    }
    Box(Modifier.fillMaxSize().background(MaterialTheme.colorScheme.background).graphicsLayer { this.alpha = alpha.value }) {
        key(now.part) {
            when (now) {
                SessionState.Starting -> StartScreen()
                SessionState.SignedOut -> SignInScreen(container)
                is SessionState.ChooseProfile -> WhoIsWatchingScreen(now, container)
                is SessionState.Ready -> MainScreen(container, now)
            }
        }
    }
    UpdateSheet(container.updater, container.baseUrl)
}

/** What has to start afresh when it changes. Every profile gets its own app: nothing of the last one stays. */
private val SessionState.part: Any
    get() = when (this) {
        SessionState.Starting -> "start"
        SessionState.SignedOut -> "sign in"
        is SessionState.ChooseProfile -> "who"
        is SessionState.Ready -> profile.id
    }
