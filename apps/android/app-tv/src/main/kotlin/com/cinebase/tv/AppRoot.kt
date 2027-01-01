package com.cinebase.tv

import androidx.compose.foundation.background
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.getValue
import androidx.compose.runtime.saveable.rememberSaveable
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.setValue
import androidx.compose.ui.Modifier
import androidx.lifecycle.compose.collectAsStateWithLifecycle
import com.cinebase.core.data.SessionState
import com.cinebase.core.ui.CineColors
import com.cinebase.core.ui.LoadingView
import com.cinebase.feature.auth.LoginScreen
import com.cinebase.feature.auth.PairingScreen
import com.cinebase.feature.auth.ProfilesScreen

/** Top level: which part of the app to show follows the session state. */
@Composable
fun AppRoot(container: AppContainer) {
    val state by container.session.state.collectAsStateWithLifecycle()
    // Only on a cold start: a re-created activity (warm relaunch) keeps the active profile
    LaunchedEffect(Unit) {
        if (container.session.state.value == SessionState.Starting) container.session.restore()
    }

    androidx.compose.runtime.CompositionLocalProvider(androidx.tv.material3.LocalContentColor provides CineColors.OnBackground) {
        Box(Modifier.fillMaxSize().background(CineColors.Background)) {
            when (val s = state) {
                SessionState.Starting -> LoadingView(message = "")
                SessionState.SignedOut -> SignIn(container)
                is SessionState.ChooseProfile -> ProfilesScreen(s, container.session, container::resolve)
                // Re-keyed per profile so nothing (ViewModels, scroll positions) leaks between profiles
                is SessionState.Ready -> androidx.compose.runtime.key(s.profile.id) { MainShell(container, s) }
            }
            UpdateDialog(container.updater, container.baseUrl)
        }
    }
}

@Composable
private fun SignIn(container: AppContainer) {
    var usePassword by rememberSaveable { mutableStateOf(false) }
    if (usePassword) {
        androidx.activity.compose.BackHandler { usePassword = false }
        LoginScreen(container.session, onBack = { usePassword = false })
    } else {
        PairingScreen(container.session, onUsePassword = { usePassword = true })
    }
}