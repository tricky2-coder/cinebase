package com.cinebase.feature.player

import android.view.KeyEvent as AndroidKeyEvent
import androidx.compose.animation.animateColorAsState
import androidx.compose.animation.core.tween
import androidx.compose.foundation.background
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.heightIn
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.layout.width
import androidx.compose.foundation.lazy.LazyColumn
import androidx.compose.foundation.lazy.itemsIndexed
import androidx.compose.foundation.lazy.rememberLazyListState
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.filled.Check
import androidx.compose.material.icons.automirrored.filled.KeyboardArrowLeft
import androidx.compose.material.icons.automirrored.filled.KeyboardArrowRight
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.Stable
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.Dp
import androidx.compose.ui.unit.dp
import androidx.media3.common.C
import androidx.tv.material3.Icon
import androidx.tv.material3.Text
import com.cinebase.core.player.PlaybackSource
import com.cinebase.core.presentation.PlayerUiState
import com.cinebase.core.ui.ReduceMotion

// ---------------------------------------------------------------- model

internal sealed interface MenuItem {
    data class Header(val text: String) : MenuItem
    data class Option(
        val label: String,
        val selected: Boolean = false,
        /** Current value shown on the right of a row that opens a sub-page ("1×", "Auto"). */
        val detail: String? = null,
        val opens: MenuPage? = null,
        /** Keeps the menu open after the action (e.g. searching for subtitles). */
        val keepOpen: Boolean = false,
        val enabled: Boolean = true,
        /** Keeps focus on this row while its label changes ("Find…" → "Searching…"); defaults to the label. */
        val id: String = label,
        val action: () -> Unit = {},
    ) : MenuItem
    data class Note(val text: String) : MenuItem
    data object Divider : MenuItem
}

internal enum class MenuPage(val title: String) {
    SUBTITLES("Subtitles"),
    AUDIO("Audio"),
    PLAYBACK("Playback"),
    SPEED("Playback Speed"),
    QUALITY("Quality"),
    SERVER("Server"),
    WEB("Player"),
    WEB_SERVERS("Server"),
}

/** What the native player's menus can do. */
internal class MenuActions(
    val selectTrack: (type: Int, id: String?) -> Unit,
    val selectServerAudio: (String) -> Unit,
    val selectAnimeAudio: (String) -> Unit,
    val selectQuality: (String) -> Unit,
    val findOnlineSubtitles: () -> Unit,
    val selectSource: (PlaybackSource) -> Unit,
    val selectSpeed: (Float) -> Unit,
    val searchAllSources: () -> Unit = {},
)

internal val SPEEDS = listOf(0.5f, 0.75f, 1f, 1.25f, 1.5f, 2f)

internal fun speedLabel(speed: Float): String = when (speed) {
    1f -> "Normal"
    else -> (if (speed % 1f == 0f) speed.toInt().toString() else speed.toString()) + "×"
}

private fun cleanLabel(label: String, fallback: String): String =
    label.takeIf { it.any(Char::isLetterOrDigit) } ?: fallback

internal fun hasAudioOptions(state: PlayerUiState): Boolean =
    state.audioTracks.size > 1 || state.serverAudioOptions.isNotEmpty() || state.animeAudioOptions.isNotEmpty()

/** Rows of one page of the native player's menus, rebuilt from [state] so ticks follow the player. */
internal fun menuItems(page: MenuPage, state: PlayerUiState, actions: MenuActions): List<MenuItem> = when (page) {
    MenuPage.SUBTITLES -> buildList {
        add(MenuItem.Header("SUBTITLES"))
        add(MenuItem.Option("Off", selected = state.textTracks.none { it.selected }) {
            actions.selectTrack(C.TRACK_TYPE_TEXT, null)
        })
        state.textTracks.forEachIndexed { i, t ->
            add(MenuItem.Option(cleanLabel(t.label, "Subtitle ${i + 1}"), selected = t.selected) {
                actions.selectTrack(C.TRACK_TYPE_TEXT, t.id)
            })
        }
        add(MenuItem.Divider)
        add(MenuItem.Option(
            label = if (state.onlineSubtitlesSearching) "Searching Online…" else "Find Online Subtitles",
            keepOpen = true,
            enabled = !state.onlineSubtitlesSearching,
            id = "find-online",
        ) { actions.findOnlineSubtitles() })
        state.onlineSubtitlesStatus?.let { add(MenuItem.Note(it)) }
    }

    MenuPage.AUDIO -> buildList {
        if (state.animeAudioOptions.isNotEmpty()) {
            add(MenuItem.Header("VERSION"))
            state.animeAudioOptions.forEach { o ->
                add(MenuItem.Option(o.label, selected = o.selected) { actions.selectAnimeAudio(o.audio) })
            }
        }
        if (state.audioTracks.isNotEmpty()) {
            add(MenuItem.Header("LANGUAGE"))
            state.audioTracks.forEachIndexed { i, t ->
                val fallback = if (state.audioTracks.size == 1) "Original" else "Audio ${i + 1}"
                add(MenuItem.Option(cleanLabel(t.label, fallback), selected = t.selected) {
                    actions.selectTrack(C.TRACK_TYPE_AUDIO, t.id)
                })
            }
        }
        if (state.serverAudioOptions.isNotEmpty()) {
            add(MenuItem.Header("STREAM LANGUAGE"))
            state.serverAudioOptions.forEach { o ->
                add(MenuItem.Option(o.label, selected = o.selected) { actions.selectServerAudio(o.code) })
            }
        }
        if (isEmpty()) add(MenuItem.Note("No other audio for this video"))
    }

    MenuPage.PLAYBACK -> buildList {
        add(MenuItem.Header("PLAYBACK"))
        add(MenuItem.Option("Playback Speed", detail = speedLabel(state.speed), opens = MenuPage.SPEED))
        if (state.qualityOptions.isNotEmpty()) {
            add(MenuItem.Option("Quality", detail = state.selectedQuality, opens = MenuPage.QUALITY))
        }
    }

    MenuPage.SPEED -> SPEEDS.map { s ->
        MenuItem.Option(speedLabel(s), selected = s == state.speed) { actions.selectSpeed(s) }
    }

    MenuPage.QUALITY -> buildList {
        state.qualityOptions.forEach { q ->
            add(MenuItem.Option(q.label, selected = q.selected) { actions.selectQuality(q.id) })
        }
        state.qualityNote?.let { add(MenuItem.Note(it)) }
    }

    // The Server button's own menu: every server, where the playing one found its stream, and a
    // wider search for Direct (Auto)
    MenuPage.SERVER -> buildList {
        add(MenuItem.Header("SERVER"))
        state.sources.forEach { s ->
            val playing = s.id == state.current?.id
            add(MenuItem.Option(s.label, selected = playing, detail = if (playing) state.serverDetail else null) {
                if (!playing) actions.selectSource(s)
            })
        }
        if (state.sources.any { it is PlaybackSource.Direct && !it.anime }) {
            add(MenuItem.Divider)
            add(MenuItem.Option("Search All Sources", id = "search-all") { actions.searchAllSources() })
            add(MenuItem.Note("Direct (Auto) asks every source it knows. This can take up to a minute."))
        }
    }

    MenuPage.WEB_SERVERS -> state.sources.map { s ->
        MenuItem.Option(s.label, selected = s.id == state.current?.id) {
            if (s.id != state.current?.id) actions.selectSource(s)
        }
    }

    MenuPage.WEB -> emptyList() // built by the WebView player itself
}

// ---------------------------------------------------------------- state + keys

/**
 * Which page is open (with the pages it came from) and which row has focus. Focus is kept by row
 * identity, not position, so rows appearing or relabelling (new subtitles found, "Searching…")
 * don't move it onto something else.
 */
@Stable
internal class MenuState(root: MenuPage) {
    var stack by mutableStateOf(listOf(root))
        private set
    /** Key of the focused row (its id plus which duplicate it is); null means "the ticked row, else the first". */
    var focusKey by mutableStateOf<String?>(null)

    val page: MenuPage get() = stack.last()
    val canGoBack: Boolean get() = stack.size > 1

    /** After going back, focus returns to the row that opened the sub-page. */
    var lastPopped: MenuPage? = null
        private set

    fun push(page: MenuPage) { stack = stack + page; focusKey = null; lastPopped = null }
    fun pop(): Boolean {
        if (stack.size <= 1) return false
        val from = stack.last()
        stack = stack.dropLast(1)
        focusKey = null
        lastPopped = from
        return true
    }

    fun focus(items: List<MenuItem>, index: Int) {
        focusKey = keyAt(items, index)
    }

    fun focusedIndex(items: List<MenuItem>): Int {
        focusKey?.let { key ->
            val i = items.indices.firstOrNull { keyAt(items, it) == key }
            if (i != null) return i
        }
        lastPopped?.let { from ->
            val i = items.indexOfFirst { it is MenuItem.Option && it.opens == from }
            if (i >= 0) return i
        }
        val ticked = items.indexOfFirst { it is MenuItem.Option && it.selected && it.enabled }
        if (ticked >= 0) return ticked
        return items.indexOfFirst { it is MenuItem.Option && it.enabled }
    }

    private companion object {
        /** "English#1" for the second row whose id is "English"; null for headers and notes. */
        fun keyAt(items: List<MenuItem>, index: Int): String? {
            val option = items.getOrNull(index) as? MenuItem.Option ?: return null
            val repeat = (0 until index).count { (items[it] as? MenuItem.Option)?.id == option.id }
            return "${option.id}#$repeat"
        }
    }
}

/**
 * D-pad inside a menu. Returns true when the key was used. [onClose] is called when the menu should
 * go away (a choice was made, or Back on the first page).
 */
internal fun handleMenuKey(keyCode: Int, menu: MenuState, items: List<MenuItem>, onClose: () -> Unit): Boolean {
    val current = menu.focusedIndex(items)
    fun move(step: Int) {
        var i = current
        while (true) {
            i += step
            if (i !in items.indices) return
            val item = items[i]
            if (item is MenuItem.Option && item.enabled) { menu.focus(items, i); return }
        }
    }
    when (keyCode) {
        AndroidKeyEvent.KEYCODE_DPAD_UP -> move(-1)
        AndroidKeyEvent.KEYCODE_DPAD_DOWN -> move(1)
        AndroidKeyEvent.KEYCODE_DPAD_LEFT -> menu.pop()
        AndroidKeyEvent.KEYCODE_DPAD_RIGHT -> (items.getOrNull(current) as? MenuItem.Option)?.opens?.let(menu::push)
        AndroidKeyEvent.KEYCODE_DPAD_CENTER, AndroidKeyEvent.KEYCODE_ENTER, AndroidKeyEvent.KEYCODE_NUMPAD_ENTER -> {
            val option = items.getOrNull(current) as? MenuItem.Option ?: return true
            if (!option.enabled) return true
            when {
                option.opens != null -> menu.push(option.opens)
                else -> {
                    option.action()
                    if (!option.keepOpen) onClose()
                }
            }
        }
        AndroidKeyEvent.KEYCODE_BACK, AndroidKeyEvent.KEYCODE_ESCAPE -> if (!menu.pop()) onClose()
        else -> return false
    }
    return true
}

// ---------------------------------------------------------------- view

private const val VISIBLE_ROWS = 8

/** tvOS popover menu: glass card, caps header, rows with a white focus pill and a tick on the right. */
@Composable
internal fun GlassMenu(
    menu: MenuState,
    items: List<MenuItem>,
    backdrop: GlassBackdrop?,
    modifier: Modifier = Modifier,
    width: Dp = TvDims.MenuWidth,
) {
    val focused = menu.focusedIndex(items)
    val list = rememberLazyListState()
    val reduce = ReduceMotion.current
    LaunchedEffect(focused, menu.page) {
        if (focused < 0) return@LaunchedEffect
        val visible = list.layoutInfo.visibleItemsInfo
        val first = visible.firstOrNull()?.index ?: 0
        val last = visible.lastOrNull()?.index ?: 0
        // Keep the header in view when focus is on the first row
        val target = if (focused <= 1) 0 else focused
        suspend fun scrollTo(index: Int) = if (reduce) list.scrollToItem(index) else list.animateScrollToItem(index)
        when {
            visible.isEmpty() -> list.scrollToItem((focused - 2).coerceAtLeast(0))
            target < first -> scrollTo(target)
            focused > last - 1 -> scrollTo((focused - VISIBLE_ROWS + 2).coerceAtLeast(0))
        }
    }
    val shape = RoundedCornerShape(TvDims.MenuCorner)
    Column(modifier.width(width).glass(shape, backdrop).padding(6.dp)) {
        if (menu.canGoBack) {
            Row(Modifier.padding(start = 6.dp, end = 12.dp, top = 6.dp, bottom = 4.dp),
                verticalAlignment = Alignment.CenterVertically) {
                Icon(Icons.AutoMirrored.Filled.KeyboardArrowLeft, null, Modifier.size(18.dp), TvColors.Secondary)
                Text(menu.page.title.uppercase(), style = TvType.MenuHeader, color = TvColors.Secondary)
            }
        }
        LazyColumn(Modifier.heightIn(max = 312.dp), state = list) {
            itemsIndexed(items) { index, item ->
                when (item) {
                    is MenuItem.Header -> Text(
                        item.text, style = TvType.MenuHeader, color = TvColors.Secondary,
                        modifier = Modifier.padding(start = 14.dp, end = 14.dp, top = if (index == 0) 8.dp else 14.dp, bottom = 6.dp),
                    )
                    is MenuItem.Option -> MenuRow(item, index == focused)
                    is MenuItem.Note -> Text(
                        item.text, style = TvType.Caption, color = TvColors.Secondary, maxLines = 3,
                        overflow = TextOverflow.Ellipsis,
                        modifier = Modifier.padding(horizontal = 14.dp, vertical = 6.dp),
                    )
                    MenuItem.Divider -> Box(
                        Modifier.padding(horizontal = 12.dp, vertical = 6.dp).fillMaxWidth().height(1.dp)
                            .background(Color.White.copy(alpha = 0.14f))
                    )
                }
            }
        }
    }
}

@Composable
private fun MenuRow(item: MenuItem.Option, focused: Boolean) {
    val duration = if (ReduceMotion.current) 0 else 120
    val background by animateColorAsState(if (focused) Color.White else Color.Transparent, tween(duration), label = "row")
    val content = when {
        focused -> TvColors.OnFocus
        !item.enabled -> TvColors.Tertiary
        else -> TvColors.Primary
    }
    val secondary = if (focused) TvColors.OnFocus.copy(alpha = 0.6f) else TvColors.Secondary
    Row(
        Modifier.fillMaxWidth().height(38.dp).clip(RoundedCornerShape(TvDims.RowCorner)).background(background)
            .padding(start = 14.dp, end = 10.dp),
        verticalAlignment = Alignment.CenterVertically,
        horizontalArrangement = Arrangement.spacedBy(8.dp),
    ) {
        Text(item.label, style = TvType.MenuRow, color = content, maxLines = 1, overflow = TextOverflow.Ellipsis,
            modifier = Modifier.weight(1f))
        item.detail?.let { Text(it, style = TvType.MenuRow, color = secondary, maxLines = 1) }
        when {
            item.opens != null -> Icon(Icons.AutoMirrored.Filled.KeyboardArrowRight, null, Modifier.size(18.dp), secondary)
            item.selected -> Icon(Icons.Default.Check, "Selected", Modifier.size(17.dp), content)
            else -> Spacer(Modifier.size(17.dp))
        }
    }
}
