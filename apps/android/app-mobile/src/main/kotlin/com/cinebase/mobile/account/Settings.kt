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
import androidx.compose.foundation.selection.selectableGroup
import androidx.compose.animation.*
import androidx.compose.foundation.selection.selectable

@Composable
fun SettingsScreen() {
    val app = LocalApp.current
    val container = app.container
    val session = app.session
    val kids = session.profile.isKids
    val theme = LocalCineTheme.current
    val autoNext by container.prefs.autoNext.collectAsStateWithLifecycle()
    val serverKey by container.prefs.preferredServerKey.collectAsStateWithLifecycle()
    val calm by container.mobile.calm.collectAsStateWithLifecycle()
    val snow by container.mobile.snow.collectAsStateWithLifecycle()
    val hasUpdateBadge by container.updater.hasUpdateBadge.collectAsStateWithLifecycle()
    val lastCheckStatus by container.updater.lastCheckStatus.collectAsStateWithLifecycle()
    val updateState by container.updater.state.collectAsStateWithLifecycle()
    // Null until the server has told
    val christmas = viewModel { Loader { container.api.isChristmas() } }
    LaunchedEffect(Unit) { christmas.load() }
    var signingOut by rememberSaveable { mutableStateOf(false) }
    var pickingServer by rememberSaveable { mutableStateOf(false) }

    // The page in the old colours lies over the new ones and fades. Only one picture is drawn: fading the
    // colours themselves would build every line again for each frame
    val window = (LocalContext.current as? android.app.Activity)?.window
    val scope = rememberCoroutineScope()
    var old by remember { mutableStateOf<ImageBitmap?>(null) }
    val fade = remember { Animatable(0f) }
    fun pick(t: CineTheme) {
        if (t == container.mobile.theme.value) return
        photo(window) { picture ->
            container.mobile.setTheme(t)
            if (picture != null) scope.launch { fade.snapTo(1f); old = picture; fade.animateTo(0f, tween(320, easing = LinearOutSlowInEasing)); old = null }
        }
    }

    Box(Modifier.fillMaxSize()) {
        PageFrame("Settings") {
            Column(Modifier.fillMaxSize().verticalScroll(rememberScrollState()).wrapContentWidth().widthIn(max = 640.dp).padding(bottom = LocalBottomBar.current + 24.dp)) {
                Part("Colours", 8.dp)
                val inRow = if (LocalSizes.current.width < 600.dp) 3 else 5
                Column(Modifier.padding(horizontal = LocalSizes.current.margin).selectableGroup(), Arrangement.spacedBy(12.dp)) {
                    CineTheme.entries.chunked(inRow).forEach { row ->
                        Row(horizontalArrangement = Arrangement.spacedBy(10.dp)) {
                            row.forEach { t -> Swatch(t, t == theme, Modifier.weight(1f)) { pick(t) } }
                            repeat(inRow - row.size) { Spacer(Modifier.weight(1f)) }
                        }
                    }
                }
                Part("Playing")
                Group {
                    SwitchLine("Play the next episode by itself", autoNext, container.prefs::setAutoNext, inset = 16.dp)
                    Between()
                    Line("Default server", { pickingServer = true }, note = "Tried first when you press Play.", inset = 16.dp) {
                        Text(serverChoiceLabel(serverKey), style = MaterialTheme.typography.bodyMedium, color = Tones.Muted, maxLines = 1, overflow = TextOverflow.Ellipsis)
                    }
                }
                Part("Display")
                val on = christmas.state.data
                Group {
                    SwitchLine("Fewer animations", calm, container.mobile::setCalm, "The slideshow on Home stays still.", inset = 16.dp)
                    AnimatedVisibility(on == true) {
                        Column { Between(); SwitchLine("Christmas snow", snow, container.mobile::setSnow, "Only on this phone.", inset = 16.dp) }
                    }
                }
                if (session.user.role == "admin" && !kids) {
                    Part("Admin")
                    Group {
                        SwitchLine("Christmas look for everybody", on == true, { new ->
                            christmas.change { new }
                            christmas.act(app::say, undo = { christmas.change { !new } }) { container.api.setChristmas(new); container.session.refreshBootstrap() }
                        }, "Also switches it on or off on the website.", enabled = on != null, inset = 16.dp)
                    }
                }
                Part("Account")
                Group {
                    if (!kids) { Line("Edit profiles", { container.session.showProfilePicker(manage = true) }, icon = Icons.Rounded.Edit, inset = 16.dp); Between(58.dp) }
                    Line("Switch profile", { container.session.showProfilePicker() }, icon = Icons.Rounded.SwitchAccount, inset = 16.dp)
                    if (!kids) { Between(58.dp); Line("Sign out", { signingOut = true }, icon = Icons.AutoMirrored.Rounded.Logout, note = "Signed in as ${session.user.name.ifBlank { session.user.username }}", inset = 16.dp) }
                }
                val updateNote = when (updateState) {
                    UpdateState.Checking -> "Checking…"
                    UpdateState.UpToDate -> lastCheckStatus ?: "Up to date"
                    else -> if (hasUpdateBadge) "Update available" else (lastCheckStatus ?: "Tap to check")
                }
                Part("Updates")
                Group {
                    Line(
                        text = "Check for updates",
                        onClick = container.updater::checkNow,
                        icon = Icons.Rounded.SystemUpdate,
                        note = updateNote,
                        enabled = updateState !is UpdateState.Checking,
                        inset = 16.dp,
                    ) {
                        if (updateState is UpdateState.Checking) {
                            CircularProgressIndicator(Modifier.size(18.dp), color = theme.accent, strokeWidth = 2.dp)
                        } else if (hasUpdateBadge) {
                            Row(horizontalArrangement = Arrangement.spacedBy(6.dp), verticalAlignment = Alignment.CenterVertically) {
                                Box(Modifier.size(8.dp).clip(CircleShape).background(theme.accent))
                                Text("Update available", style = MaterialTheme.typography.labelMedium, color = theme.accent, fontWeight = FontWeight.SemiBold)
                            }
                        }
                    }
                }
                Text(
                    "CineBase\n${container.baseUrl.substringAfter("://").substringBefore('?').trimEnd('/')}",
                    Modifier.fillMaxWidth().padding(horizontal = LocalSizes.current.margin, vertical = 24.dp), style = MaterialTheme.typography.bodySmall, color = Tones.Dim, textAlign = TextAlign.Center,
                )
            }
        }
        old?.let { Canvas(Modifier.fillMaxSize()) { drawImage(it, alpha = fade.value) } }
    }
    if (signingOut) SignOut(container) { signingOut = false }
    if (pickingServer) {
        BottomSheet({ pickingServer = false }) { close ->
            Text("Default server", Modifier.padding(horizontal = 24.dp, vertical = 8.dp).semantics { heading() }, style = MaterialTheme.typography.titleLarge, color = Color.White)
            Text("Tried first when you press Play. If it doesn’t work, the app falls back through the others.", Modifier.padding(start = 24.dp, end = 24.dp, bottom = 8.dp), style = MaterialTheme.typography.bodySmall, color = Tones.Muted)
            DEFAULT_SERVER_CHOICES.forEach { choice ->
                val chosen = serverMatches(serverKey, choice.key)
                Row(
                    Modifier.fillMaxWidth().selectable(chosen, role = Role.RadioButton) {
                        container.prefs.setPreferredServerKey(choice.key)
                        close {}
                    }.heightIn(min = 52.dp).padding(horizontal = 24.dp, vertical = 8.dp),
                    Arrangement.spacedBy(16.dp), Alignment.CenterVertically,
                ) {
                    if (chosen) Icon(Icons.Rounded.Check, null, Modifier.size(22.dp), tint = theme.accent)
                    else Spacer(Modifier.size(22.dp))
                    Column(Modifier.weight(1f)) {
                        Text(choice.label, style = MaterialTheme.typography.bodyLarge, color = if (chosen) Color.White else Tones.Muted)
                        if (choice.note != null) Text(choice.note, style = MaterialTheme.typography.bodySmall, color = Tones.Dim)
                    }
                }
            }
        }
    }
}

/** What the window shows right now, or null when that can't be had. */
private fun photo(window: android.view.Window?, done: (ImageBitmap?) -> Unit) {
    val view = window?.decorView
    if (view == null || view.width <= 0 || view.height <= 0) return done(null)
    try {
        val picture = android.graphics.Bitmap.createBitmap(view.width, view.height, android.graphics.Bitmap.Config.ARGB_8888)
        android.view.PixelCopy.request(window, picture, { done(if (it == android.view.PixelCopy.SUCCESS) picture.asImageBitmap() else null) }, android.os.Handler(android.os.Looper.getMainLooper()))
    } catch (_: IllegalArgumentException) { done(null) }
}

@Composable
private fun Part(title: String, top: Dp = 26.dp) = Text(title, Modifier.padding(start = LocalSizes.current.margin, end = LocalSizes.current.margin, top = top, bottom = 10.dp).semantics { heading() }, style = MaterialTheme.typography.titleSmall, color = Tones.Muted)

/** A small page in the theme's own colours: its cards, how far you got, its main button and a grey one. */
@Composable
private fun Swatch(t: CineTheme, on: Boolean, modifier: Modifier, onClick: () -> Unit) {
    val touch = rememberTouch()
    val shape = RoundedCornerShape(Corners.Panel)
    Column(
        modifier.press(touch).selectable(on, touch, null, role = Role.RadioButton, onClick = onClick),
        Arrangement.spacedBy(8.dp), Alignment.CenterHorizontally,
    ) {
        Box(Modifier.fillMaxWidth().height(84.dp).clip(shape).background(t.background).indication(touch, ripple()).border(if (on) 2.5.dp else 1.dp, if (on) t.accent else Color.White.copy(alpha = .16f), shape)) {
            Column(Modifier.fillMaxSize().padding(12.dp), Arrangement.spacedBy(8.dp)) {
                Row(Modifier.weight(1f), Arrangement.spacedBy(5.dp)) {
                    repeat(3) { i ->
                        Box(Modifier.weight(1f).fillMaxHeight().clip(RoundedCornerShape(5.dp)).background(t.panel), Alignment.BottomStart) {
                            if (i == 0) Box(Modifier.padding(4.dp).fillMaxWidth(.7f).height(3.dp).clip(CircleShape).background(t.accent))
                        }
                    }
                }
                Row(Modifier.height(14.dp), Arrangement.spacedBy(5.dp)) {
                    Box(Modifier.weight(1.6f).fillMaxHeight().clip(CircleShape).background(t.main))
                    Box(Modifier.weight(1f).fillMaxHeight().clip(CircleShape).background(t.fill))
                }
            }
            androidx.compose.animation.AnimatedVisibility(on, Modifier.align(Alignment.TopEnd).padding(7.dp), enter = scaleIn(Motion.quick()) + fadeIn(Motion.quick()), exit = scaleOut(Motion.quick()) + fadeOut(Motion.quick())) {
                Box(Modifier.size(20.dp).clip(CircleShape).background(t.accent), Alignment.Center) { Icon(Icons.Rounded.Check, null, Modifier.size(14.dp), tint = t.ink) }
            }
        }
        Text(t.label, style = MaterialTheme.typography.labelMedium, color = if (on) Color.White else Tones.Muted, textAlign = TextAlign.Center, maxLines = 2)
    }
}
