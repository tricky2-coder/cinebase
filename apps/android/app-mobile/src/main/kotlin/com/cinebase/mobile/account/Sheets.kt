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
import androidx.compose.animation.*
import androidx.compose.foundation.selection.*
import androidx.compose.ui.focus.*
import com.cinebase.mobile.player.Party

/** The sheets that can open on top of every page. */
@Composable
fun AccountSheets() {
    val app = LocalApp.current
    var joining by rememberSaveable { mutableStateOf(false) }
    if (app.profileSheet) ProfileSheet { joining = true }
    app.menuFor?.let { CardMenu(it) }
    app.addToListFor?.let { AddToList(it) }
    val switcher = viewModel(key = "who") { ProfileSwitcher(app.container) }
    PinDialog(switcher, app.container, app.session.profiles)
    if (joining) JoinParty { joining = false }
}

@Composable
private fun ProfileSheet(join: () -> Unit) {
    val app = LocalApp.current
    val nav = app.nav
    val vm = viewModel(key = "who") { ProfileSwitcher(app.container) }
    val main = Tones.Main
    val me = app.session.profile
    val unread by app.container.people.unreadCount.collectAsStateWithLifecycle()
    BottomSheet({ app.profileSheet = false }) { close ->
        Row(Modifier.horizontalScroll(rememberScrollState()).padding(horizontal = 16.dp), Arrangement.spacedBy(6.dp)) {
            app.session.profiles.forEach { p ->
                val on = p.id == me.id
                Column(
                    Modifier.width(80.dp).clip(RoundedCornerShape(Corners.Panel)).selectable(on, role = Role.Button) { if (on) close {} else vm.choose(p, me, app.session.profiles) }.padding(6.dp),
                    Arrangement.spacedBy(6.dp), Alignment.CenterHorizontally,
                ) {
                    val shape = RoundedCornerShape(Corners.Panel)
                    Box(Modifier.size(64.dp).clip(shape).border(if (on) 3.dp else 1.dp, if (on) main else Color.White.copy(alpha = .1f), shape)) {
                        Picture(app.container.resolve(p.avatar), null, Modifier.fillMaxSize())
                        Veil(vm.busy == p.id && vm.ask == null) { CircularProgressIndicator(Modifier.size(24.dp), Color.White, 3.dp) }
                    }
                    Row(horizontalArrangement = Arrangement.spacedBy(3.dp), verticalAlignment = Alignment.CenterVertically) {
                        Text(p.name, Modifier.weight(1f, fill = false), style = MaterialTheme.typography.labelMedium, color = if (on) Color.White else Tones.Muted, maxLines = 1, overflow = TextOverflow.Ellipsis)
                        if (p.hasPin) Icon(Icons.Rounded.Lock, "Has a PIN", Modifier.size(12.dp), tint = Tones.Dim)
                    }
                }
            }
        }
        Problem(vm.message.takeIf { vm.ask == null }, Modifier.padding(horizontal = 24.dp, vertical = 8.dp))
        Line("Switch profile", { close { app.container.session.showProfilePicker() } }, Modifier.padding(top = 4.dp), Icons.Rounded.SwitchAccount)
        HorizontalDivider(Modifier.padding(horizontal = 24.dp, vertical = 4.dp), color = Tones.Line)
        fun open(route: String): () -> Unit = { close { nav.page(route) } }
        Line("My List", open(Routes.MY_LIST), icon = Icons.Rounded.Bookmark)
        Line("Lists", open(Routes.LISTS), icon = Icons.AutoMirrored.Rounded.List)
        Line("Continue Watching", open(Routes.HISTORY), icon = Icons.Rounded.History)
        Line("Calendar", open(Routes.CALENDAR), icon = Icons.Rounded.CalendarMonth)
        Line("Notifications", open(Routes.NOTIFICATIONS), icon = Icons.Rounded.Notifications) {
            if (unread > 0) Text(if (unread > 99) "99+" else "$unread", Modifier.clip(CircleShape).background(LocalCineTheme.current.accent).padding(horizontal = 9.dp, vertical = 3.dp).semantics { contentDescription = "$unread new" }, style = MaterialTheme.typography.labelMedium, color = LocalCineTheme.current.ink)
        }
        Line("People you follow", open(Routes.FOLLOWING), icon = Icons.Rounded.People)
        Line("Join a watch party", { close(join) }, icon = Icons.Rounded.Groups)
        Line("Settings", open(Routes.SETTINGS), icon = Icons.Rounded.Settings)
    }
}

@Composable
private fun JoinParty(onDone: () -> Unit) {
    val app = LocalApp.current
    var text by rememberSaveable { mutableStateOf("") }
    val code = partyCode(text)
    val focus = remember { FocusRequester() }
    val scope = rememberCoroutineScope()
    LaunchedEffect(Unit) { delay(80); runCatching { focus.requestFocus() } }
    fun go() { if (code != null) { app.container.appScope.launch(Dispatchers.Main) { Party.join(app, code) }; onDone() } }
    AlertDialog(
        onDismissRequest = onDone,
        shape = RoundedCornerShape(Corners.Sheet),
        title = { Text("Join a watch party", style = MaterialTheme.typography.titleLarge) },
        text = {
            Column(verticalArrangement = Arrangement.spacedBy(14.dp)) {
                Text("The person who started it can share the link.")
                Field(
                    text, { text = it.take(300) }, "Code or invite link", Modifier.focusRequester(focus), wrong = text.isNotBlank() && code == null && text.trim().length >= 10,
                    options = KeyboardOptions(capitalization = KeyboardCapitalization.None, autoCorrectEnabled = false, keyboardType = KeyboardType.Uri, imeAction = ImeAction.Go), actions = KeyboardActions(onGo = { go() }),
                )
            }
        },
        confirmButton = { TextButton(onClick = ::go, enabled = code != null) { Text("Join") } },
        dismissButton = { TextButton(onClick = onDone) { Text("Cancel", color = Color.White) } },
    )
}

// ---------------------------------------------------------------- A CARD'S MENU

/** Small poster and name on top, so it is clear what the menu is about. */
@Composable
private fun CardHead(item: CatalogItem, note: String?) {
    Row(Modifier.padding(start = 24.dp, end = 24.dp, bottom = 10.dp), Arrangement.spacedBy(14.dp), Alignment.CenterVertically) {
        Picture(Pictures.face(item.posterUrl ?: item.posterLarge), null, Modifier.size(52.dp, 78.dp).clip(RoundedCornerShape(Corners.Small)))
        Column(Modifier.weight(1f), Arrangement.spacedBy(2.dp)) {
            Text(item.name, Modifier.semantics { heading() }, style = MaterialTheme.typography.titleMedium, maxLines = 3, overflow = TextOverflow.Ellipsis)
            if (!note.isNullOrBlank()) Text(note, style = MaterialTheme.typography.bodySmall, color = Tones.Muted)
        }
    }
    HorizontalDivider(Modifier.padding(start = 24.dp, end = 24.dp, bottom = 6.dp), color = Tones.Line)
}

@Composable
private fun CardMenu(item: CatalogItem) {
    val app = LocalApp.current
    val context = LocalContext.current
    val saved by app.container.library.watchlistIds.collectAsStateWithLifecycle()
    val ref = item.ref
    BottomSheet({ app.menuFor = null }) { close ->
        val kind = when (ref?.source) { TitleSource.MOVIE -> "Movie"; TitleSource.TV -> "Series"; TitleSource.ANIME -> "Anime"; else -> item.type }
        CardHead(item, listOfNotNull(kind, item.releaseYear?.take(4), item.rating?.takeIf { it > 0 }?.let { "★ " + String.format(java.util.Locale.US, "%.1f", it) }).joinToString(" · "))
        if (!item.upcoming) Line(if (item.progressFraction != null) "Resume" else "Play", { close { app.nav.play(item) } }, icon = Icons.Rounded.PlayArrow)
        Line("Details", { close { app.nav.title(item) } }, icon = Icons.Rounded.Info)
        val on = saved.has(item.mediaKey)
        Line(if (on) "Remove from My List" else "Add to My List", { close { app.toggleSaved(item) } }, icon = if (on) Icons.Rounded.Check else Icons.Rounded.Add)
        Line("Add to a list…", { close { app.addToListFor = item } }, icon = Icons.AutoMirrored.Rounded.PlaylistAdd)
        if (ref != null) Line("Share", { close { app.share(context, item.name, ref.href) } }, icon = Icons.Rounded.Share)
    }
}

@Composable
private fun AddToList(item: CatalogItem) {
    val app = LocalApp.current
    val api = app.container.api
    val key = item.listKey ?: run { LaunchedEffect(Unit) { app.addToListFor = null }; return }
    // Not in a ViewModel: the next title must not start with this one's check marks
    val loader = remember(key) { Loader { api.ownLists(key) } }
    DisposableEffect(loader) { onDispose { loader.viewModelScope.cancel() } }
    LaunchedEffect(loader) { loader.load() }
    var making by rememberSaveable { mutableStateOf(false) }
    var problem by remember { mutableStateOf<String?>(null) }

    fun toggle(list: OwnList) {
        val id = list.id ?: return
        fun set(on: Boolean) = loader.change { all -> all.map { if (it.id == id) it.copy(has = on) else it } }
        set(!list.has); problem = null
        // Closing the sheet right after a tap must not lose it
        app.container.appScope.launch(Dispatchers.Main) {
            try { if (list.has) api.removeFromList(id, key) else api.addToList(id, item) } catch (e: CancellationException) { throw e } catch (e: Exception) { set(list.has); problem = e.friendly(); if (app.addToListFor == null) app.say(e.friendly()) }
        }
    }
    BottomSheet({ app.addToListFor = null }) { close ->
        CardHead(item, "Add to a list")
        val lists = loader.state.data
        // The sheet grows when the lists arrive instead of jumping up
        Column(Modifier.animateContentSize(Motion.normal())) { when {
            lists != null -> lists.forEach { l ->
                Row(
                    Modifier.fillMaxWidth().toggleable(l.has, role = Role.Checkbox) { toggle(l) }.heightIn(min = 52.dp).padding(horizontal = 24.dp, vertical = 6.dp),
                    Arrangement.spacedBy(18.dp), Alignment.CenterVertically,
                ) {
                    Crossfade(l.has, animationSpec = Motion.quick(), label = "tick") { has -> Icon(if (has) Icons.Rounded.CheckCircle else Icons.Rounded.RadioButtonUnchecked, null, tint = if (has) LocalCineTheme.current.accent else Tones.Dim) }
                    Text(l.name, Modifier.weight(1f), style = MaterialTheme.typography.bodyLarge, maxLines = 2, overflow = TextOverflow.Ellipsis)
                    if (!l.isPublic) Icon(Icons.Rounded.Lock, "Private", Modifier.size(16.dp), tint = Tones.Dim)
                }
            }
            loader.state.error != null && !loader.state.loading -> Line("Your lists didn’t load", { loader.load() }, icon = Icons.Rounded.Refresh, note = "Tap to try again.")
            else -> Box(Modifier.fillMaxWidth().height(72.dp), Alignment.Center) { CircularProgressIndicator(Modifier.size(28.dp), Color.White, 3.dp) }
        } }
        Problem(problem, Modifier.padding(horizontal = 24.dp, vertical = 6.dp))
        Line("New list", { making = true }, icon = Icons.Rounded.Add)
        MainButton("Done", { close {} }, Modifier.fillMaxWidth().padding(horizontal = 24.dp, vertical = 10.dp), icon = null)
        if (making) ListForm("New list", "Create", app.session.profile.isKids, onNo = { making = false }) { name, about, public ->
            api.createList(name, about, public, first = item)
            making = false
            close { app.say("Added to ${name.trim()}") }
        }
    }
}
