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
import androidx.activity.compose.BackHandler
import androidx.compose.foundation.gestures.*
import androidx.compose.ui.focus.*
import androidx.compose.ui.input.pointer.pointerInput

private class ListsModel(private val api: CineApi) : ViewModel() {
    var tab by mutableStateOf("new")
    var sort by mutableStateOf("newest")
    var text by mutableStateOf("")
    val index = Loader { api.listIndex(tab, sort, text.trim()) }
    val built = mutableStateMapOf<String, ListCard>()
    private val asked = mutableSetOf<String>()
    private val waiting = mutableListOf<String>()
    private var job: Job? = null

    /** Ready-made lists nobody opened lately have no pictures yet. Asked for a few at a time as they come on screen. */
    fun want(id: String) {
        if (!asked.add(id)) return
        waiting += id
        if (job?.isActive == true) return
        job = viewModelScope.launch {
            delay(60)
            while (waiting.isNotEmpty()) {
                val ids = waiting.take(6)
                waiting.removeAll(ids)
                try { api.listCards(ids).forEach { c -> c.id?.let { built[it] = c } } } catch (e: CancellationException) { throw e } catch (_: Exception) { asked.removeAll(ids.toSet()) }
            }
        }
    }
    override fun onCleared() { index.viewModelScope.cancel() }
}

@Composable
fun ListsScreen() {
    val app = LocalApp.current
    val vm = viewModel { ListsModel(app.container.api) }
    val sizes = LocalSizes.current
    val grid = rememberLazyGridState()
    var making by rememberSaveable { mutableStateOf(false) }
    val index = vm.index.state.data
    val focus = LocalFocusManager.current

    // The last words are looked for once the typing stops
    LaunchedEffect(vm.tab, vm.sort, vm.text) {
        if (vm.text.isNotEmpty()) delay(300)
        vm.index.load()
    }
    PageFrame("Lists", actions = {
        if (index != null && index.sorts.isNotEmpty()) SortMenu(index.sorts.map { it.key to it.name }, vm.sort) { vm.sort = it }
        IconButton(onClick = { making = true }) { Icon(Icons.Rounded.Add, "New list") }
    }) {
        Stages(vm.index.state, { Blank("Lists didn’t load", vm.index.state.error?.friendly(), Icons.Rounded.CloudOff, "Try again") { vm.index.load() } }) { index -> LazyVerticalGrid(
            GridCells.Fixed(when { sizes.width < 600.dp -> 2; sizes.width < 900.dp -> 3; else -> 4 }), Modifier.fillMaxSize(), grid, pagePadding(4.dp),
            verticalArrangement = Arrangement.spacedBy(16.dp), horizontalArrangement = Arrangement.spacedBy(12.dp),
        ) {
            item(key = "find", span = { GridItemSpan(maxLineSpan) }, contentType = "head") {
                TextField(
                    vm.text, { vm.text = it.take(60) }, Modifier.fillMaxWidth(), placeholder = { Text("Lists, or a title in them", maxLines = 1, overflow = TextOverflow.Ellipsis) }, singleLine = true, shape = RoundedCornerShape(Corners.Panel),
                    leadingIcon = { Icon(Icons.Rounded.Search, null) },
                    trailingIcon = { if (vm.text.isNotEmpty()) IconButton(onClick = { vm.text = "" }) { Icon(Icons.Rounded.Close, "Clear") } },
                    keyboardOptions = KeyboardOptions(imeAction = ImeAction.Search), keyboardActions = KeyboardActions(onSearch = { focus.clearFocus() }),
                    colors = fieldColors(),
                )
            }
            if (vm.text.isBlank()) item(key = "tabs", span = { GridItemSpan(maxLineSpan) }, contentType = "head") {
                LazyRow(Modifier.bleed(sizes.margin), contentPadding = PaddingValues(horizontal = sizes.margin), horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                    // Your own first: on the website "Yours" is the last of sixteen
                    val tabs = index.tabs.sortedBy { when (it.key) { "new" -> 0; "yours" -> 1; else -> 2 } }
                    items(tabs, key = { it.key }) { t -> Pick(t.name, t.key == vm.tab, { vm.tab = t.key }) }
                }
            }
            items(index.cards, key = { it.id ?: it.name }, contentType = { "list" }) { c ->
                val id = c.id ?: return@items
                if (c.load) LaunchedEffect(id) { vm.want(id) }
                ListTile(vm.built[id] ?: c, Modifier.animateItem()) { app.nav.list(id) }
            }
            if (index.cards.isEmpty()) item(key = "none", span = { GridItemSpan(maxLineSpan) }) {
                val yours = vm.tab == "yours" && vm.text.isBlank()
                Box(Modifier.heightIn(min = 280.dp, max = 420.dp)) {
                    if (yours) Message("You have no lists yet", "Make one, then add titles with a long press.", icon = Icons.AutoMirrored.Rounded.PlaylistAdd, button = "New list") { making = true }
                    else Message(if (vm.text.isBlank()) "Nothing here yet" else "No list has “${vm.text.trim()}” in it", null, icon = Icons.AutoMirrored.Rounded.List)
                }
            }
        } }
    }
    if (making) ListForm("New list", "Create", kids = app.session.profile.isKids, onNo = { making = false }) { name, about, public ->
        val id = app.container.api.createList(name, about, public)
        making = false
        vm.tab = "yours"
        id?.let(app.nav::list)
    }
}

/** Four posters behind each other, the first in front. */
@Composable
private fun ListTile(list: ListCard, modifier: Modifier, onClick: () -> Unit) {
    val back = LocalCineTheme.current.surface
    val touch = rememberTouch()
    Column(modifier.press(touch).clickable(touch, null, role = Role.Button, onClick = onClick)) {
        BoxWithConstraints(Modifier.fillMaxWidth().aspectRatio(1.55f).clip(RoundedCornerShape(LocalSizes.current.radius)).background(back).indication(touch, ripple())) {
            val shown = list.posters.filterNotNull().take(4)
            val w = maxHeight / 1.5f
            if (shown.isEmpty()) Icon(Icons.AutoMirrored.Rounded.List, null, Modifier.align(Alignment.Center).size(32.dp), tint = Tones.Dim)
            else {
                val step = if (shown.size > 1) (maxWidth - w) / (shown.size - 1) else 0.dp
                shown.indices.reversed().forEach { i ->
                    Picture(Pictures.poster(shown[i]), null, Modifier.offset(x = step * i).size(w, maxHeight))
                    if (i > 0) Box(Modifier.offset(x = step * i).size(w, maxHeight).background(Color.Black.copy(alpha = .12f * i)))
                }
            }
        }
        Text(list.name, Modifier.padding(top = 8.dp, start = 2.dp, end = 2.dp), style = MaterialTheme.typography.titleSmall, maxLines = 2, overflow = TextOverflow.Ellipsis)
        Row(Modifier.padding(start = 2.dp, end = 2.dp, bottom = 6.dp), Arrangement.spacedBy(4.dp), Alignment.CenterVertically) {
            if (list.isPrivate) Icon(Icons.Rounded.Lock, "Private", Modifier.size(12.dp), tint = Tones.Muted)
            Text(listOfNotNull(list.by, list.count?.let(::titles)).joinToString(" · "), style = MaterialTheme.typography.labelMedium, color = Tones.Muted, maxLines = 1, overflow = TextOverflow.Ellipsis)
        }
    }
}

/** Name, description and who may see it. Stays open with the reason when the server says no. */
@Composable
fun ListForm(title: String, yes: String, kids: Boolean, start: ListInfo = ListInfo(), onNo: () -> Unit, save: suspend (String, String, Boolean) -> Unit) {
    var name by rememberSaveable { mutableStateOf(start.name) }
    var about by rememberSaveable { mutableStateOf(start.description.orEmpty()) }
    var public by rememberSaveable { mutableStateOf(start.isPublic) }
    var busy by remember { mutableStateOf(false) }
    var problem by remember { mutableStateOf<String?>(null) }
    val scope = rememberCoroutineScope()
    val focus = remember { FocusRequester() }
    LaunchedEffect(Unit) { if (start.name.isEmpty()) { delay(80); runCatching { focus.requestFocus() } } }
    fun go() {
        if (busy || name.isBlank()) return
        busy = true; problem = null
        scope.launch { try { save(name, about, public && !kids) } catch (e: CancellationException) { throw e } catch (e: Exception) { problem = e.friendly() } finally { busy = false } }
    }
    AlertDialog(
        onDismissRequest = { if (!busy) onNo() },
        shape = RoundedCornerShape(Corners.Sheet),
        title = { Text(title, style = MaterialTheme.typography.titleLarge) },
        text = {
            Column(Modifier.verticalScroll(rememberScrollState()), Arrangement.spacedBy(10.dp)) {
                Field(name, { name = it.take(60) }, "Name", Modifier.focusRequester(focus), options = KeyboardOptions(capitalization = KeyboardCapitalization.Sentences, imeAction = ImeAction.Next))
                Field(about, { about = it.take(300) }, "Description (optional)", maxLines = 4, options = KeyboardOptions(capitalization = KeyboardCapitalization.Sentences))
                if (!kids) SwitchLine("Public", public, { public = it }, if (public) "Everybody here can see it." else "Only this profile can see it.", inset = 0.dp)
                Problem(problem)
            }
        },
        confirmButton = { TextButton(onClick = ::go, enabled = !busy && name.isNotBlank()) { Text(yes) } },
        dismissButton = { TextButton(onClick = onNo, enabled = !busy) { Text("Cancel", color = Color.White) } },
    )
}

// ---------------------------------------------------------------- ONE LIST

@Composable
fun ListScreen(id: String) {
    val app = LocalApp.current
    val api = app.container.api
    val loader = viewModel(key = "list-$id") { Loader { api.listPage(id) } }
    val page = loader.state.data
    var form by rememberSaveable { mutableStateOf(false) }
    var deleting by rememberSaveable { mutableStateOf(false) }
    var editing by rememberSaveable { mutableStateOf(false) }
    var copying by remember { mutableStateOf(false) }
    val scope = rememberCoroutineScope()
    val context = LocalContext.current
    val grid = rememberLazyGridState()
    BackHandler(editing) { editing = false }

    // The name is on the page itself; the bar takes over when that has scrolled away
    val scrolled by remember { derivedStateOf { grid.firstVisibleItemIndex > 0 } }
    LoadedPage(if (editing) "Edit titles" else if (scrolled) page?.list?.name.orEmpty() else "", loader, "This list didn’t load", actions = {
        if (editing) TextButton(onClick = { editing = false }) { Text("Done") }
        else if (page != null) {
            // Ready-made lists have a word as id, and everybody can open them
            val shareable = page.list.isPublic || id.toIntOrNull() == null
            var open by remember { mutableStateOf(false) }
            if (page.own || page.canDelete || shareable) Box {
                IconButton(onClick = { open = true }) { Icon(Icons.Rounded.MoreVert, "List options") }
                Menu(open, { open = false }) {
                    if (page.own) {
                        DropdownMenuItem({ Text("Name and privacy") }, { open = false; form = true }, leadingIcon = { Icon(Icons.Rounded.Edit, null) })
                        if (page.items.isNotEmpty()) DropdownMenuItem({ Text("Edit titles") }, { open = false; editing = true }, leadingIcon = { Icon(Icons.AutoMirrored.Rounded.List, null) })
                    }
                    if (shareable) DropdownMenuItem({ Text("Share") }, { open = false; app.share(context, page.list.name, "/lists/$id") }, leadingIcon = { Icon(Icons.Rounded.Share, null) })
                    if (page.canDelete) DropdownMenuItem({ Text("Delete list") }, { open = false; deleting = true }, leadingIcon = { Icon(Icons.Rounded.Delete, null) })
                }
            }
        }
    }) { p ->
        if (editing && p.items.isNotEmpty()) EditTitles(id, p, loader)
        else PosterGrid(p.items, grid) {
            item(key = "head", span = { GridItemSpan(maxLineSpan) }, contentType = "head") {
                Column(Modifier.padding(bottom = 8.dp), Arrangement.spacedBy(8.dp)) {
                    Text(p.list.name, Modifier.semantics { heading() }, style = MaterialTheme.typography.headlineSmall)
                    Text(listOfNotNull(p.list.by?.let { "By $it" }, titles(p.items.size), if (p.own) (if (p.list.isPublic) "Public" else "Private") else null).joinToString(" · "), style = MaterialTheme.typography.bodySmall, color = Tones.Muted)
                    p.list.description?.let { Text(it, style = MaterialTheme.typography.bodyMedium, color = Color.White.copy(alpha = .86f)) }
                    if (p.canSave && p.items.isNotEmpty()) SideButton(if (copying) "Saving…" else "Save a copy", {
                        copying = true
                        scope.launch {
                            try { val copy = api.createList(p.list.name, p.list.description.orEmpty(), false, copyOf = id); app.say("Saved to your lists"); copy?.let(app.nav::list) } catch (e: CancellationException) { throw e } catch (e: Exception) { app.say(e.friendly()) } finally { copying = false }
                        }
                    }, modifier = Modifier.padding(top = 6.dp), icon = Icons.Rounded.Add, enabled = !copying)
                }
            }
            if (p.items.isEmpty()) item(key = "none", span = { GridItemSpan(maxLineSpan) }) {
                Box(Modifier.heightIn(min = 260.dp, max = 420.dp)) { Message("This list is empty", if (p.own) "Long-press any poster and choose “Add to a list”." else null, icon = Icons.AutoMirrored.Rounded.PlaylistAdd) }
            }
        }
    }
    if (form && page != null) ListForm("Name and privacy", "Save", app.session.profile.isKids, page.list, { form = false }) { name, about, public ->
        api.changeList(id, name, about, public)
        loader.change { it.copy(list = it.list.copy(name = name.trim(), description = about.trim().ifEmpty { null }, isPublic = public)) }
        form = false
    }
    if (deleting) Ask("Delete “${page?.list?.name.orEmpty()}”?", "This can’t be undone.", "Delete", { deleting = false }) {
        loader.act(app::say) { api.deleteList(id); app.say("List deleted"); app.nav.back() }
    }
}

/** Drag by the handle to change the order, tap the cross to take a title off. Every change is saved at once. */
@Composable
private fun EditTitles(id: String, page: ListPage, loader: Loader<ListPage>) {
    val app = LocalApp.current
    val api = app.container.api
    val state = rememberLazyListState()
    val haptics = LocalView.current
    val items by rememberUpdatedState(page.items)
    var dragged by remember { mutableStateOf<Any?>(null) }
    var offset by remember { mutableFloatStateOf(0f) }
    val scope = rememberCoroutineScope()
    var landing by remember { mutableStateOf<Job?>(null) }

    fun move(from: Int, to: Int) = loader.change { it.copy(items = it.items.moved(from, to)) }
    // The server wants every title of the list; if it changed elsewhere it says so and the page loads again
    fun save() = loader.act(app::say, undo = loader::load) { api.orderList(id, items.mapNotNull { it.listEntryId }) }
    fun follow() {
        val all = state.layoutInfo.visibleItemsInfo
        val me = all.firstOrNull { it.key == dragged } ?: return
        val middle = me.offset + offset + me.size / 2
        val other = all.firstOrNull { it.key != dragged && middle.toInt() in it.offset..(it.offset + it.size) } ?: return
        // The list holds on to its first row; when that row moves, it must not scroll along
        if (me.index == state.firstVisibleItemIndex || other.index == state.firstVisibleItemIndex) state.requestScrollToItem(state.firstVisibleItemIndex, state.firstVisibleItemScrollOffset)
        val there = if (other.index > me.index) other.offset + other.size - me.size else other.offset
        move(me.index, other.index)
        offset += me.offset - there
        haptics.performHapticFeedback(android.view.HapticFeedbackConstants.CLOCK_TICK)
    }
    // Let go, the row glides to its place
    fun land() {
        save()
        landing = scope.launch { animate(offset, 0f, animationSpec = Motion.quick()) { v, _ -> offset = v }; dragged = null }
    }
    // Held at the edge, the list goes on scrolling
    LaunchedEffect(dragged) {
        while (dragged != null) {
            withFrameNanos { }
            if (landing?.isActive == true) continue
            val info = state.layoutInfo
            val me = info.visibleItemsInfo.firstOrNull { it.key == dragged } ?: continue
            val top = me.offset + offset
            val over = when { top < info.viewportStartOffset -> top - info.viewportStartOffset; top + me.size > info.viewportEndOffset -> top + me.size - info.viewportEndOffset; else -> 0f }
            if (over != 0f) { offset += state.scrollBy((over * .15f).coerceIn(-24f, 24f)); follow() }
        }
    }
    LazyColumn(Modifier.fillMaxSize(), state, PaddingValues(bottom = LocalBottomBar.current + 24.dp)) {
        itemsIndexed(items, key = { i, it -> it.listEntryId ?: "${it.key}#$i" }) { i, item ->
            val key: Any = item.listEntryId ?: "${item.key}#$i"
            val on = dragged == key
            val at by rememberUpdatedState(i)
            Row(
                (if (on) Modifier.zIndex(1f).graphicsLayer { translationY = offset } else Modifier.animateItem())
                    .fillMaxWidth().background(if (on) Tones.Panel else MaterialTheme.colorScheme.background).padding(start = 4.dp, end = LocalSizes.current.margin - 8.dp).heightIn(min = 76.dp)
                    .semantics {
                        customActions = listOfNotNull(
                            if (at > 0) CustomAccessibilityAction("Move up") { move(at, at - 1); save(); true } else null,
                            if (at < items.lastIndex) CustomAccessibilityAction("Move down") { move(at, at + 1); save(); true } else null,
                        )
                    },
                Arrangement.spacedBy(12.dp), Alignment.CenterVertically,
            ) {
                Box(
                    Modifier.size(48.dp).pointerInput(key) {
                        detectDragGestures(
                            onDragStart = { landing?.cancel(); offset = 0f; dragged = key; haptics.performHapticFeedback(android.view.HapticFeedbackConstants.LONG_PRESS) },
                            onDragEnd = ::land,
                            onDragCancel = ::land,
                        ) { change, by -> change.consume(); offset += by.y; follow() }
                    },
                    Alignment.Center,
                ) { Icon(Icons.Rounded.DragHandle, "Drag to move ${item.name}", tint = Tones.Muted) }
                Picture(Pictures.face(item.posterUrl), null, Modifier.size(42.dp, 63.dp).clip(RoundedCornerShape(Corners.Small)))
                Text(item.name, Modifier.weight(1f), style = MaterialTheme.typography.bodyLarge, maxLines = 2, overflow = TextOverflow.Ellipsis)
                IconButton(onClick = {
                    val gone = item.listKey ?: return@IconButton
                    loader.change { p -> p.copy(items = p.items.filter { it.listEntryId != item.listEntryId }) }
                    loader.act(app::say, undo = loader::load) { api.removeFromList(id, gone) }
                }) { Icon(Icons.Rounded.Close, "Remove ${item.name}", tint = Tones.Muted) }
            }
        }
    }
}
