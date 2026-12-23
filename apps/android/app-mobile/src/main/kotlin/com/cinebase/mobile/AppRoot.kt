package com.cinebase.mobile

import androidx.compose.foundation.background
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.material3.MaterialTheme
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.getValue
import androidx.compose.runtime.key
import androidx.compose.ui.Modifier
import androidx.lifecycle.compose.collectAsStateWithLifecycle
import com.cinebase.core.data.SessionState
import com.cinebase.mobile.account.SignInScreen
import com.cinebase.mobile.account.WhoIsWatchingScreen
import com.cinebase.mobile.ui.Loading

/** Which part of the app shows follows the session (same states as the TV app). */
@Composable
fun AppRoot(container: MobileContainer, resume: Boolean) {
    val state by container.session.state.collectAsStateWithLifecycle()
    // In the app's scope: rotating or folding the phone during the first second must not cancel it
    LaunchedEffect(Unit) { container.restoreOnce(resume) }
    Box(Modifier.fillMaxSize().background(MaterialTheme.colorScheme.background)) {
        when (val s = state) {
            SessionState.Starting -> Loading()
            SessionState.SignedOut -> SignInScreen(container)
            is SessionState.ChooseProfile -> WhoIsWatchingScreen(s, container)
            is SessionState.Ready -> key(s.profile.id) { MainScreen(container, s) }
        }
    }
}
