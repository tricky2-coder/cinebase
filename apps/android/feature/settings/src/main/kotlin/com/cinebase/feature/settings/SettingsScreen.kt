package com.cinebase.feature.settings

import androidx.compose.foundation.background
import androidx.compose.foundation.verticalScroll
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.width
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.rememberCoroutineScope
import androidx.compose.runtime.setValue
import androidx.compose.ui.Modifier
import androidx.compose.ui.unit.dp
import androidx.lifecycle.compose.collectAsStateWithLifecycle
import androidx.tv.material3.ListItem
import androidx.tv.material3.MaterialTheme
import androidx.tv.material3.Text
import com.cinebase.core.data.AppPreferences
import com.cinebase.core.data.PreferredServer
import com.cinebase.core.data.QualityTier
import com.cinebase.core.data.SessionRepository
import com.cinebase.core.model.Profile
import com.cinebase.core.model.User
import com.cinebase.core.ui.CineColors
import kotlinx.coroutines.delay
import kotlinx.coroutines.launch

@Composable
fun SettingsScreen(
    user: User,
    profile: Profile,
    prefs: AppPreferences,
    session: SessionRepository,
    serverUrl: String,
    appVersion: String,
    reducedMotion: Boolean,
    onMotionChange: (Boolean) -> Unit,
    updateStatus: String? = null,
    hasUpdateBadge: Boolean = false,
    onCheckUpdates: (() -> Unit)? = null,
) {
    val serverKey by prefs.preferredServerKey.collectAsStateWithLifecycle()
    val customServerKey = remember { serverKey.takeIf { PreferredServer.fromStored(it) == null } }
    val serverOptions = remember(customServerKey) {
        buildList {
            addAll(PreferredServer.entries.map { it.key to it.label })
            if (customServerKey != null) add(customServerKey to PreferredServer.labelForKey(customServerKey))
        }
    }
    val autoNext by prefs.autoNext.collectAsStateWithLifecycle()
    val quality by prefs.defaultQuality.collectAsStateWithLifecycle()
    val scope = rememberCoroutineScope()
    var confirmSignOut by remember { mutableStateOf(false) }
    // "Press again to sign out" only stays armed for a moment, so a later stray OK can't sign out
    LaunchedEffect(confirmSignOut) {
        if (confirmSignOut) {
            delay(3000)
            confirmSignOut = false
        }
    }

    Column(
        Modifier.fillMaxSize().background(CineColors.Background).verticalScroll(rememberScrollState()).padding(horizontal = 48.dp, vertical = 32.dp),
        verticalArrangement = Arrangement.spacedBy(8.dp),
    ) {
        Text("Settings", style = MaterialTheme.typography.headlineMedium, modifier = Modifier.padding(bottom = 16.dp))
        Column(Modifier.width(640.dp), verticalArrangement = Arrangement.spacedBy(8.dp)) {
            ListItem(
                selected = false,
                onClick = { session.showProfilePicker() },
                headlineContent = { Text("Switch profile") },
                supportingContent = { Text("Watching as ${profile.name}${if (profile.isKids) " (Kids)" else ""}") },
            )
            ListItem(
                selected = false,
                onClick = {
                    val idx = serverOptions.indexOfFirst { it.first.equals(serverKey, ignoreCase = true) }
                    val next = serverOptions[(idx + 1) % serverOptions.size]
                    prefs.setPreferredServerKey(next.first)
                },
                headlineContent = { Text("Default server") },
                supportingContent = { Text("Tried first when you press Play. Press to change.") },
                trailingContent = { Text(PreferredServer.labelForKey(serverKey)) },
            )
            ListItem(
                selected = false,
                // 4K → 1080p → 720p → 4K: the order the player's Quality menu lists them in
                onClick = { prefs.setDefaultQuality(QualityTier.entries[(quality.ordinal + 1) % QualityTier.entries.size]) },
                headlineContent = { Text("Default resolution") },
                supportingContent = { Text("Videos start at this size, or the best below it. Press to change.") },
                trailingContent = { Text(quality.label) },
            )
            ListItem(
                selected = false,
                onClick = { prefs.setAutoNext(!autoNext) },
                headlineContent = { Text("Play next episode automatically") },
                trailingContent = { Text(if (autoNext) "On" else "Off") },
            )
            ListItem(
                selected = false,
                onClick = { onMotionChange(!reducedMotion) },
                headlineContent = { Text("Reduce motion") },
                supportingContent = { Text("Pause featured rotation and skip page transitions.") },
                trailingContent = { Text(if (reducedMotion) "On" else "Off") },
            )
            if (onCheckUpdates != null) {
                ListItem(
                    selected = false,
                    onClick = onCheckUpdates,
                    headlineContent = { Text("Check for updates") },
                    supportingContent = { Text(if (hasUpdateBadge) "Update available" else (updateStatus ?: "Tap to check")) },
                    trailingContent = {
                        if (hasUpdateBadge) {
                            Text("Update available", color = CineColors.Accent)
                        } else {
                            Text("Check")
                        }
                    },
                )
            }
            // Kids profiles can't sign the device out (a parent would have to pair it again)
            if (!profile.isKids) {
                ListItem(
                    selected = false,
                    onClick = {
                        if (confirmSignOut) scope.launch { session.signOut() } else confirmSignOut = true
                    },
                    headlineContent = { Text(if (confirmSignOut) "Press again to sign out" else "Sign out of this TV") },
                    supportingContent = { Text("Signed in as ${user.name.ifBlank { user.username }}") },
                )
            }
        }
        Text(
            "Server: $serverUrl",
            color = CineColors.Muted,
            style = MaterialTheme.typography.labelSmall,
            modifier = Modifier.padding(top = 24.dp),
        )
    }
}
