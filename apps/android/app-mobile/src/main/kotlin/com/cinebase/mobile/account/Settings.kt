package com.cinebase.mobile.account

import androidx.compose.animation.core.*
import androidx.compose.foundation.*
import androidx.compose.foundation.layout.*
import androidx.compose.foundation.lazy.*
import androidx.compose.foundation.lazy.grid.*
import androidx.compose.foundation.shape.*
import androidx.compose.foundation.text.*
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.automirrored.rounded.*
import androidx.compose.material.icons.rounded.*
import androidx.compose.material3.*
import androidx.compose.runtime.*
import androidx.compose.runtime.saveable.*
import androidx.compose.ui.*
import androidx.compose.ui.draw.*
import androidx.compose.ui.graphics.*
import androidx.compose.ui.graphics.vector.ImageVector
import androidx.compose.ui.layout.*
import androidx.compose.ui.platform.*
import androidx.compose.ui.semantics.*
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.input.*
import androidx.compose.ui.text.style.*
import androidx.compose.ui.unit.*
import androidx.lifecycle.ViewModel
import androidx.lifecycle.compose.collectAsStateWithLifecycle
import androidx.lifecycle.viewModelScope
import androidx.lifecycle.viewmodel.compose.viewModel
import com.cinebase.core.data.*
import com.cinebase.core.model.*
import com.cinebase.core.network.*
import com.cinebase.mobile.*
import com.cinebase.mobile.R
import com.cinebase.mobile.ui.*
import kotlinx.coroutines.*
import androidx.compose.foundation.selection.selectable

@Composable
fun SettingsScreen() {
    val app = LocalApp.current
    val container = app.container
    val session = app.session
    val kids = session.profile.isKids
    val theme = LocalCineTheme.current
    val autoNext by container.prefs.autoNext.collectAsStateWithLifecycle()
    val calm by container.mobile.calm.collectAsStateWithLifecycle()
    val snow by container.mobile.snow.collectAsStateWithLifecycle()
    // Null until the server has told
    val christmas = viewModel { Loader { container.api.isChristmas() } }
    LaunchedEffect(Unit) { christmas.load() }
    var signingOut by rememberSaveable { mutableStateOf(false) }

    PageFrame("Settings") {
        Column(Modifier.fillMaxSize().verticalScroll(rememberScrollState()).wrapContentWidth().widthIn(max = 640.dp).padding(bottom = LocalBottomBar.current + 24.dp)) {
            Part("Colours")
            Row(Modifier.horizontalScroll(rememberScrollState()).padding(horizontal = 20.dp), Arrangement.spacedBy(10.dp)) {
                CineTheme.entries.forEach { t -> Swatch(t, t == theme) { container.mobile.setTheme(t) } }
            }
            Part("Playing")
            SwitchLine("Play the next episode by itself", autoNext, container.prefs::setAutoNext)
            Part("Display")
            SwitchLine("Fewer animations", calm, container.mobile::setCalm, "The slideshow on Home stays still.")
            val on = christmas.state.data
            if (on == true) SwitchLine("Christmas snow", snow, container.mobile::setSnow, "Only on this phone.")
            if (session.user.role == "admin" && !kids) {
                Part("Admin")
                SwitchLine("Christmas look for everybody", on == true, { new ->
                    christmas.change { new }
                    christmas.act(app::say, undo = { christmas.change { !new } }) { container.api.setChristmas(new); container.session.refreshBootstrap() }
                }, "Also switches it on or off on the website.", enabled = on != null)
            }
            Part("Account")
            if (!kids) Line("Edit profiles", { container.session.showProfilePicker(manage = true) }, icon = Icons.Rounded.Edit)
            Line("Switch profile", { container.session.showProfilePicker() }, icon = Icons.Rounded.SwitchAccount)
            if (!kids) Line("Sign out", { signingOut = true }, icon = Icons.AutoMirrored.Rounded.Logout, note = "Signed in as ${session.user.name.ifBlank { session.user.username }}")
            Text(
                "CineBase ${BuildConfig.VERSION_NAME}\n${container.baseUrl.substringAfter("://").substringBefore('?').trimEnd('/')}",
                Modifier.padding(horizontal = 24.dp, vertical = 20.dp), style = MaterialTheme.typography.bodySmall, color = Tones.Dim,
            )
        }
    }
    if (signingOut) SignOut(container) { signingOut = false }
}

@Composable
private fun Part(title: String) = Text(title, Modifier.padding(start = 24.dp, end = 24.dp, top = 22.dp, bottom = 8.dp).semantics { heading() }, style = MaterialTheme.typography.titleSmall, color = Tones.Muted)

@Composable
private fun Swatch(t: CineTheme, on: Boolean, onClick: () -> Unit) {
    Column(
        Modifier.width(92.dp).clip(RoundedCornerShape(14.dp)).selectable(on, role = Role.RadioButton, onClick = onClick).padding(4.dp),
        Arrangement.spacedBy(6.dp), Alignment.CenterHorizontally,
    ) {
        val shape = RoundedCornerShape(12.dp)
        Box(Modifier.fillMaxWidth().height(58.dp).clip(shape).background(t.background).border(if (on) 2.5.dp else 1.dp, if (on) t.accent else Color.White.copy(alpha = .24f), shape), Alignment.Center) {
            Row(horizontalArrangement = Arrangement.spacedBy(6.dp), verticalAlignment = Alignment.CenterVertically) {
                Box(Modifier.size(22.dp).clip(CircleShape).background(t.accent), Alignment.Center) { if (on) Icon(Icons.Rounded.Check, null, Modifier.size(16.dp), tint = t.ink) }
                Box(Modifier.size(28.dp, 14.dp).clip(CircleShape).background(t.surface))
            }
        }
        Text(t.label, style = MaterialTheme.typography.labelMedium, color = if (on) Color.White else Tones.Muted, textAlign = TextAlign.Center, maxLines = 2)
    }
}
