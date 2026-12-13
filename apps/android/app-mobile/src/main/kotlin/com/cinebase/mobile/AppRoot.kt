package com.cinebase.mobile

import androidx.compose.foundation.background
import androidx.compose.foundation.clickable
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.aspectRatio
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.imePadding
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.systemBarsPadding
import androidx.compose.foundation.layout.widthIn
import androidx.compose.foundation.lazy.grid.GridCells
import androidx.compose.foundation.lazy.grid.LazyVerticalGrid
import androidx.compose.foundation.lazy.grid.items
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.foundation.text.KeyboardActions
import androidx.compose.foundation.text.KeyboardOptions
import androidx.compose.material3.AlertDialog
import androidx.compose.material3.Button
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.OutlinedTextField
import androidx.compose.material3.Text
import androidx.compose.material3.TextButton
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.rememberCoroutineScope
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.layout.ContentScale
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.input.ImeAction
import androidx.compose.ui.text.input.KeyboardType
import androidx.compose.ui.text.input.PasswordVisualTransformation
import androidx.compose.ui.text.style.TextAlign
import androidx.compose.ui.unit.dp
import androidx.lifecycle.compose.collectAsStateWithLifecycle
import com.cinebase.core.data.SessionState
import com.cinebase.core.model.Profile
import com.cinebase.core.network.ApiException
import com.cinebase.mobile.ui.ErrorBox
import com.cinebase.mobile.ui.Loading
import com.cinebase.mobile.ui.MobileColors
import com.cinebase.mobile.ui.NetImage
import com.cinebase.mobile.ui.friendly
import kotlinx.coroutines.launch

/** Which part of the app shows follows the session state (same states as the TV app). */
@Composable
fun AppRoot(container: MobileContainer) {
    val state by container.session.state.collectAsStateWithLifecycle()
    LaunchedEffect(Unit) { container.session.restore() }

    Box(Modifier.fillMaxSize().background(MobileColors.Background)) {
        when (val s = state) {
            SessionState.Starting -> Loading()
            SessionState.SignedOut -> SignInScreen(container)
            is SessionState.ChooseProfile -> ProfilesScreen(s, container)
            is SessionState.Ready -> androidx.compose.runtime.key(s.profile.id) { MainScreen(container, s) }
        }
    }
}

@Composable
private fun SignInScreen(container: MobileContainer) {
    var username by remember { mutableStateOf("") }
    var password by remember { mutableStateOf("") }
    var busy by remember { mutableStateOf(false) }
    var error by remember { mutableStateOf<String?>(null) }
    val scope = rememberCoroutineScope()

    fun submit() {
        if (busy || username.isBlank() || password.isEmpty()) return
        busy = true
        error = null
        scope.launch {
            try {
                container.session.login(username, password)
            } catch (e: ApiException) {
                error = when (e.status) {
                    401 -> "Wrong username or password."
                    429 -> "Too many attempts. Try again in 15 minutes."
                    else -> e.friendly()
                }
            } catch (e: Exception) {
                error = e.friendly()
            } finally {
                busy = false
            }
        }
    }

    Column(
        Modifier.fillMaxSize().systemBarsPadding().imePadding().padding(24.dp),
        verticalArrangement = Arrangement.spacedBy(14.dp, Alignment.CenterVertically),
        horizontalAlignment = Alignment.CenterHorizontally,
    ) {
        Text("CINEBASE", style = MaterialTheme.typography.headlineLarge, color = MobileColors.Accent, fontWeight = FontWeight.Bold)
        Text("Sign in to watch. Accounts are created by the site admin.", color = MobileColors.Muted, textAlign = TextAlign.Center)
        OutlinedTextField(
            value = username, onValueChange = { username = it }, label = { Text("Username") }, singleLine = true,
            keyboardOptions = KeyboardOptions(imeAction = ImeAction.Next, autoCorrectEnabled = false),
            modifier = Modifier.fillMaxWidth().widthIn(max = 420.dp),
        )
        OutlinedTextField(
            value = password, onValueChange = { password = it }, label = { Text("Password") }, singleLine = true,
            visualTransformation = PasswordVisualTransformation(),
            keyboardOptions = KeyboardOptions(keyboardType = KeyboardType.Password, imeAction = ImeAction.Done),
            keyboardActions = KeyboardActions(onDone = { submit() }),
            modifier = Modifier.fillMaxWidth().widthIn(max = 420.dp),
        )
        error?.let { Text(it, color = MaterialTheme.colorScheme.error) }
        Button(onClick = ::submit, enabled = !busy, modifier = Modifier.fillMaxWidth().widthIn(max = 420.dp)) {
            Text(if (busy) "Signing in…" else "Sign in")
        }
    }
}

@Composable
private fun ProfilesScreen(state: SessionState.ChooseProfile, container: MobileContainer) {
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
                container.session.switchProfile(profile, typedPin)
            } catch (e: ApiException) {
                pin = ""
                when {
                    e.body.pinRequired -> {
                        pinFor = profile
                        pinTitle = if (profile.hasPin) "Enter ${profile.name}'s PIN" else "Enter an adult profile's PIN to leave Kids"
                    }
                    e.body.incorrectPin -> message = "Incorrect PIN. Try again."
                    e.status == 429 -> { message = "Too many incorrect PINs. Try again in 10 minutes."; pinFor = null }
                    else -> message = e.friendly()
                }
            } catch (e: Exception) {
                message = e.friendly()
            } finally {
                busy = false
            }
        }
    }

    if (state.profiles.isEmpty()) {
        ErrorBox(
            if (state.offline) "Can't reach the CineBase server." else "No profiles found.",
            onRetry = { scope.launch { container.session.reloadProfiles() } },
            modifier = Modifier.systemBarsPadding(),
        )
        return
    }

    Column(Modifier.fillMaxSize().systemBarsPadding().padding(24.dp), horizontalAlignment = Alignment.CenterHorizontally) {
        Text("Who's watching?", style = MaterialTheme.typography.headlineMedium, modifier = Modifier.padding(vertical = 24.dp))
        if (state.offline) Text("Offline — showing saved profiles", color = MobileColors.Muted)
        message?.takeIf { pinFor == null }?.let { Text(it, color = MaterialTheme.colorScheme.error) }
        LazyVerticalGrid(
            columns = GridCells.Adaptive(120.dp),
            horizontalArrangement = Arrangement.spacedBy(16.dp),
            verticalArrangement = Arrangement.spacedBy(20.dp),
            modifier = Modifier.padding(top = 16.dp),
        ) {
            items(state.profiles, key = { it.id }) { p ->
                Column(
                    Modifier.clip(RoundedCornerShape(12.dp)).clickable {
                        if (p.hasPin) { pinFor = p; pinTitle = "Enter ${p.name}'s PIN"; pin = "" } else choose(p, null)
                    }.padding(8.dp),
                    horizontalAlignment = Alignment.CenterHorizontally,
                ) {
                    NetImage(
                        container.resolve(p.avatar), p.name,
                        Modifier.fillMaxWidth().aspectRatio(1f).clip(RoundedCornerShape(12.dp)).background(MobileColors.SurfaceRaised),
                        ContentScale.Fit,
                    )
                    Text(if (p.hasPin) "🔒 ${p.name}" else p.name, modifier = Modifier.padding(top = 8.dp), maxLines = 1)
                    if (p.isKids) Text("Kids", style = MaterialTheme.typography.labelSmall, color = MobileColors.Muted)
                }
            }
        }
    }

    pinFor?.let { target ->
        AlertDialog(
            onDismissRequest = { pinFor = null; pin = ""; message = null },
            title = { Text(pinTitle) },
            text = {
                Column(verticalArrangement = Arrangement.spacedBy(8.dp)) {
                    OutlinedTextField(
                        value = pin,
                        onValueChange = { v ->
                            val digits = v.filter(Char::isDigit).take(4)
                            pin = digits
                            if (digits.length == 4) choose(target, digits)
                        },
                        label = { Text("4-digit PIN") },
                        singleLine = true,
                        visualTransformation = PasswordVisualTransformation(),
                        keyboardOptions = KeyboardOptions(keyboardType = KeyboardType.NumberPassword),
                    )
                    message?.let { Text(it, color = MaterialTheme.colorScheme.error) }
                }
            },
            confirmButton = { TextButton(onClick = { if (pin.length == 4) choose(target, pin) }, enabled = pin.length == 4 && !busy) { Text("OK") } },
            dismissButton = { TextButton(onClick = { pinFor = null; pin = ""; message = null }) { Text("Cancel") } },
        )
    }
}
