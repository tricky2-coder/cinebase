package com.cinebase.feature.auth

import androidx.compose.foundation.background
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.layout.width
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.rememberCoroutineScope
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.focus.FocusRequester
import androidx.compose.ui.focus.focusRequester
import androidx.compose.ui.layout.ContentScale
import androidx.compose.ui.text.style.TextAlign
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.dp
import androidx.tv.material3.Card
import androidx.tv.material3.CardDefaults
import androidx.tv.material3.MaterialTheme
import androidx.tv.material3.OutlinedButton
import androidx.tv.material3.Text
import com.cinebase.core.data.SessionRepository
import com.cinebase.core.data.SessionState
import com.cinebase.core.model.Profile
import com.cinebase.core.network.ApiException
import com.cinebase.core.ui.CineColors
import com.cinebase.core.ui.ErrorView
import com.cinebase.core.ui.PinPad
import com.cinebase.core.ui.RemoteImage
import com.cinebase.core.ui.cardBorder
import com.cinebase.core.ui.cardScale
import com.cinebase.core.ui.userMessage
import kotlinx.coroutines.launch

/**
 * Who's Watching. Picking a PIN-locked profile (or leaving a Kids profile for an adult one)
 * opens the PIN pad; the server decides, so the rules always match the website.
 */
@Composable
fun ProfilesScreen(
    state: SessionState.ChooseProfile,
    session: SessionRepository,
    resolveUrl: (String?) -> String?,
) {
    val scope = rememberCoroutineScope()
    var pinFor by remember { mutableStateOf<Profile?>(null) }
    var pinTitle by remember { mutableStateOf("") }
    var pin by remember { mutableStateOf("") }
    var message by remember { mutableStateOf<String?>(null) }
    var busy by remember { mutableStateOf(false) }

    fun choose(profile: Profile, typedPin: String?) {
        if (busy) return
        busy = true
        message = null
        scope.launch {
            try {
                session.switchProfile(profile, typedPin)
            } catch (e: ApiException) {
                pin = ""
                when {
                    e.body.pinRequired -> {
                        pinFor = profile
                        pinTitle = if (profile.hasPin) "Enter ${profile.name}'s PIN" else "Enter an adult profile's PIN to leave Kids"
                    }
                    e.body.incorrectPin -> message = "Incorrect PIN. Try again."
                    e.status == 401 -> session.signOut()
                    e.status == 429 -> { message = "Too many incorrect PINs. Try again in 10 minutes."; pinFor = null }
                    else -> message = e.userMessage()
                }
            } catch (e: Exception) {
                message = e.userMessage()
            } finally {
                busy = false
            }
        }
    }

    Box(Modifier.fillMaxSize().background(CineColors.Background), contentAlignment = Alignment.Center) {
        val target = pinFor
        when {
            target != null -> Column(horizontalAlignment = Alignment.CenterHorizontally, verticalArrangement = Arrangement.spacedBy(20.dp)) {
                Text(pinTitle, style = MaterialTheme.typography.headlineSmall)
                message?.let { Text(it, color = CineColors.Accent) }
                PinPad(pin = pin, onPinChange = { pin = it }, onComplete = { choose(target, it) })
                OutlinedButton(onClick = { pinFor = null; pin = ""; message = null }) { Text("Back") }
            }

            state.profiles.isEmpty() -> ErrorView(
                message = if (state.offline) "Can't reach the CineBase server." else "No profiles found.",
                onRetry = { scope.launch { session.reloadProfiles() } },
            )

            else -> Column(horizontalAlignment = Alignment.CenterHorizontally, verticalArrangement = Arrangement.spacedBy(32.dp)) {
                Text("Who's watching?", style = MaterialTheme.typography.displaySmall)
                if (state.offline) Text("Offline — showing saved profiles", color = CineColors.Muted)
                message?.let { Text(it, color = CineColors.Accent) }
                val initial = remember { FocusRequester() }
                Row(horizontalArrangement = Arrangement.spacedBy(32.dp)) {
                    val focusIndex = state.profiles.indexOfFirst { it.id == state.lastProfileId }.coerceAtLeast(0)
                    state.profiles.forEachIndexed { i, p ->
                        ProfileTile(
                            profile = p,
                            avatarUrl = resolveUrl(p.avatar),
                            onClick = { if (p.hasPin) { pinFor = p; pinTitle = "Enter ${p.name}'s PIN"; pin = "" } else choose(p, null) },
                            modifier = if (i == focusIndex) Modifier.focusRequester(initial) else Modifier,
                        )
                    }
                }
                LaunchedEffect(state.profiles) { runCatching { initial.requestFocus() } }
                OutlinedButton(onClick = { scope.launch { session.signOut() } }) { Text("Sign out") }
            }
        }
    }
}

@Composable
private fun ProfileTile(profile: Profile, avatarUrl: String?, onClick: () -> Unit, modifier: Modifier = Modifier) {
    Column(Modifier.width(140.dp), horizontalAlignment = Alignment.CenterHorizontally, verticalArrangement = Arrangement.spacedBy(10.dp)) {
        Card(
            onClick = onClick,
            modifier = modifier.size(128.dp),
            shape = CardDefaults.shape(RoundedCornerShape(12.dp)),
            scale = cardScale(),
            border = cardBorder(),
        ) {
            Box(Modifier.fillMaxSize().background(CineColors.SurfaceRaised)) {
                RemoteImage(avatarUrl, profile.name, Modifier.fillMaxSize(), ContentScale.Fit)
                if (profile.hasPin) {
                    Text(
                        "🔒",
                        modifier = Modifier.align(Alignment.BottomEnd).padding(6.dp)
                            .background(CineColors.Background, CircleShape).padding(4.dp),
                    )
                }
            }
        }
        Text(profile.name, maxLines = 1, overflow = TextOverflow.Ellipsis, textAlign = TextAlign.Center)
        if (profile.isKids) Text("Kids", style = MaterialTheme.typography.labelSmall, color = CineColors.Muted)
    }
}
