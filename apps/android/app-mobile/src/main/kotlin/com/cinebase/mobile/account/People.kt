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
import java.time.LocalDate
import java.time.format.DateTimeFormatter
import java.time.format.FormatStyle

@Composable
fun NotificationsScreen() {
    val app = LocalApp.current
    val people = app.container.people
    val api = app.container.api
    // What is there shows at once; then the server looks for new work by the people (slower)
    val loader = viewModel { Loader { people.notifications(sync = true).notifications } }
    val quick = viewModel(key = "quick") { Loader { people.notifications(sync = false).notifications } }
    LaunchedEffect(Unit) { if (loader.state.data == null) quick.load() }
    var gone by remember { mutableStateOf(emptySet<Int>()) }
    var read by remember { mutableStateOf(emptySet<Int>()) }

    LaunchedEffect(Unit) { loader.load() }
    val raw = loader.state.data ?: quick.state.data
    val items = raw?.filter { it.id !in gone }?.map { if (it.id in read) it.copy(isRead = true) else it }
    fun seen(ids: List<Int>, work: suspend () -> Unit) {
        read = read + ids
        loader.act(app::say, undo = { read = read - ids.toSet() }, work = work)
    }

    PageFrame("Notifications", actions = {
        if (items?.any { !it.isRead } == true) IconButton(onClick = { seen(items.map { it.id }) { people.markAllRead() } }) { Icon(Icons.Rounded.DoneAll, "Mark all read") }
    }) {
        var pulled by remember { mutableStateOf(false) }
        LaunchedEffect(loader.state.loading) { if (!loader.state.loading) pulled = false }
        androidx.compose.material3.pulltorefresh.PullToRefreshBox(pulled, { pulled = true; loader.load() }, Modifier.fillMaxSize()) {
            Stages(Loadable(items, loader.state.loading, loader.state.error), { Blank("Notifications didn’t load", loader.state.error?.friendly(), Icons.Rounded.CloudOff, "Try again") { loader.load() } }) { items ->
                if (items.isEmpty()) Blank("Nothing new", "New films and shows of the people you follow appear here.", Icons.Rounded.Notifications, "People you follow") { app.nav.page(Routes.FOLLOWING) }
                else LazyColumn(Modifier.fillMaxSize(), contentPadding = PaddingValues(bottom = LocalBottomBar.current + 24.dp)) {
                    items(items, key = { it.id }, contentType = { "notice" }) { n ->
                        fun remove() {
                            gone = gone + n.id
                            loader.act(app::say, undo = { gone = gone - n.id }) { api.deleteNotification(n.id); if (!n.isRead) people.seedUnread((people.unreadCount.value - 1).coerceAtLeast(0)) }
                        }
                        SwipeAway(Modifier.animateItem(), ::remove) {
                            Notice(n, ::remove) { if (!n.isRead) seen(listOf(n.id)) { people.markRead(n.id) }; if (!app.nav.href(n.href)) app.say("The app has no page for this.") }
                        }
                    }
                }
            }
        }
    }
}

@Composable
private fun Notice(n: PersonNotification, remove: () -> Unit, onClick: () -> Unit) {
    val locale = LocalConfiguration.current.locales[0]
    Row(
        Modifier.fillMaxWidth().background(MaterialTheme.colorScheme.background).clickable(onClick = onClick).padding(horizontal = LocalSizes.current.margin, vertical = 8.dp)
            .semantics(mergeDescendants = true) { customActions = listOf(CustomAccessibilityAction("Remove") { remove(); true }) },
        Arrangement.spacedBy(14.dp), Alignment.CenterVertically,
    ) {
        Picture(Pictures.face(n.posterUrl ?: n.personPhoto), null, Modifier.size(48.dp, 72.dp).clip(RoundedCornerShape(Corners.Small)))
        Column(Modifier.weight(1f), Arrangement.spacedBy(2.dp)) {
            Text(n.workTitle, style = MaterialTheme.typography.titleSmall, color = if (n.isRead) Tones.Muted else Color.White, maxLines = 2, overflow = TextOverflow.Ellipsis)
            Text("New from ${n.personName}", style = MaterialTheme.typography.bodySmall, color = Tones.Muted, maxLines = 2, overflow = TextOverflow.Ellipsis)
            n.releaseDate?.let { Text(prettyDate(it, locale), style = MaterialTheme.typography.labelMedium, color = Tones.Dim) }
        }
        if (!n.isRead) Box(Modifier.size(10.dp).clip(CircleShape).background(LocalCineTheme.current.accent).semantics { contentDescription = "New" })
    }
}

/** "2026-12-23" as the phone writes dates; anything else (a year) stays as it is. */
fun prettyDate(date: String, locale: java.util.Locale): String =
    runCatching { DateTimeFormatter.ofLocalizedDate(FormatStyle.MEDIUM).withLocale(locale).format(LocalDate.parse(date.take(10))) }.getOrDefault(date)

@Composable
private fun SwipeAway(modifier: Modifier, remove: () -> Unit, content: @Composable () -> Unit) {
    val state = rememberSwipeToDismissBoxState(positionalThreshold = { it * .4f })
    LaunchedEffect(state.currentValue) { if (state.currentValue != SwipeToDismissBoxValue.Settled) { remove(); delay(600); state.reset() } }
    SwipeToDismissBox(state, modifier = modifier, backgroundContent = {
        // Nothing behind a line that lies still
        if (state.dismissDirection == SwipeToDismissBoxValue.Settled) return@SwipeToDismissBox
        // The bin grows when letting go would remove the line
        val far = state.targetValue != SwipeToDismissBoxValue.Settled
        val bin = animateFloatAsState(if (far) 1.2f else .85f, spring(.6f, 600f), label = "bin")
        val red = MaterialTheme.colorScheme.error
        Row(
            Modifier.fillMaxSize().background(red.copy(alpha = .3f)).padding(horizontal = 24.dp),
            if (state.dismissDirection == SwipeToDismissBoxValue.EndToStart) Arrangement.End else Arrangement.Start, Alignment.CenterVertically,
        ) { Icon(Icons.Rounded.Delete, null, Modifier.graphicsLayer { scaleX = bin.value; scaleY = bin.value }, tint = Color.White) }
    }) { content() }
}

// ---------------------------------------------------------------- FOLLOWING

@Composable
fun FollowingScreen() {
    val app = LocalApp.current
    val api = app.container.api
    val people = app.container.people
    val loader = viewModel { Loader { api.following() } }
    val scope = rememberCoroutineScope()
    val sizes = LocalSizes.current

    fun edit(p: FollowedPerson, new: FollowedPerson) = loader.change { list -> list.map { if (it.ref == p.ref) new else it } }
    fun unfollow(p: FollowedPerson) {
        val ref = p.ref ?: return
        val before = loader.state.data
        loader.change { list -> list.filter { it.ref != ref } }
        scope.launch {
            try {
                people.setFollowing(ref, false)
                app.snackbar.currentSnackbarData?.dismiss()
                if (app.snackbar.showSnackbar("You no longer follow ${p.name}", "Undo", duration = SnackbarDuration.Short) == SnackbarResult.ActionPerformed) {
                    people.setFollowing(ref, true)
                    if (!p.alerts) people.setNotify(ref, false)
                    loader.load()
                }
            } catch (e: CancellationException) { throw e } catch (e: Exception) { loader.change { before ?: it }; loader.load(); app.say(e.friendly()) }
        }
    }

    LoadedPage("People you follow", loader, "This didn’t load") { list ->
        if (list.isEmpty()) Blank("You don’t follow anybody yet", "Open an actor or director and tap Follow. You will hear about their new work.", Icons.Rounded.People, "Find somebody") { app.nav.tab(Routes.SEARCH) }
        else LazyVerticalGrid(GridCells.Adaptive(300.dp), Modifier.fillMaxSize(), contentPadding = PaddingValues(bottom = LocalBottomBar.current + 24.dp)) {
            items(list, key = { it.ref?.key ?: it.name }, contentType = { "person" }) { p ->
                Row(
                    Modifier.animateItem().fillMaxWidth().clickable { p.ref?.let { app.nav.person(it.source.path, it.id) } }.padding(start = sizes.margin, end = sizes.margin - 12.dp, top = 8.dp, bottom = 8.dp),
                    verticalAlignment = Alignment.CenterVertically,
                ) {
                    Picture(Pictures.face(p.photo), null, Modifier.size(56.dp).clip(CircleShape), align = Alignment.TopCenter)
                    Column(Modifier.weight(1f).padding(horizontal = 14.dp)) {
                        Text(p.name, style = MaterialTheme.typography.titleSmall, maxLines = 2, overflow = TextOverflow.Ellipsis)
                        p.latest?.let { Text("Latest: $it", style = MaterialTheme.typography.bodySmall, color = Tones.Muted, maxLines = 1, overflow = TextOverflow.Ellipsis) }
                    }
                    IconButton(onClick = {
                        val ref = p.ref ?: return@IconButton
                        edit(p, p.copy(alerts = !p.alerts))
                        loader.act(app::say, undo = { edit(p, p) }) { people.setNotify(ref, !p.alerts); app.say(if (p.alerts) "No more alerts for ${p.name}" else "You will hear about new work by ${p.name}") }
                    }) { Icon(if (p.alerts) Icons.Rounded.NotificationsActive else Icons.Rounded.NotificationsOff, if (p.alerts) "Turn off alerts for ${p.name}" else "Turn on alerts for ${p.name}", tint = if (p.alerts) Color.White else Tones.Dim) }
                    IconButton(onClick = { unfollow(p) }) { Icon(Icons.Rounded.PersonRemove, "Unfollow ${p.name}", tint = Tones.Muted) }
                }
            }
        }
    }
}
