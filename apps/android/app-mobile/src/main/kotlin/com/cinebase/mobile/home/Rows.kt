package com.cinebase.mobile.home

import androidx.compose.foundation.background
import androidx.compose.foundation.clickable
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.PaddingValues
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.heightIn
import androidx.compose.foundation.layout.navigationBarsPadding
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.layout.widthIn
import androidx.compose.foundation.lazy.LazyColumn
import androidx.compose.foundation.lazy.LazyRow
import androidx.compose.foundation.lazy.items
import androidx.compose.foundation.lazy.rememberLazyListState
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.rounded.Check
import androidx.compose.material.icons.rounded.Close
import androidx.compose.material.icons.rounded.Info
import androidx.compose.material.icons.rounded.KeyboardArrowDown
import androidx.compose.material.icons.rounded.PlayArrow
import androidx.compose.material3.Icon
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.ModalBottomSheet
import androidx.compose.material3.Text
import androidx.compose.material3.rememberModalBottomSheetState
import androidx.compose.material3.ripple
import androidx.compose.runtime.Composable
import androidx.compose.runtime.rememberCoroutineScope
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.graphics.vector.ImageVector
import androidx.compose.ui.semantics.Role
import androidx.compose.ui.semantics.contentDescription
import androidx.compose.ui.semantics.heading
import androidx.compose.ui.semantics.selected
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.text.style.TextAlign
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.dp
import com.cinebase.core.model.CatalogItem
import com.cinebase.core.model.Choice
import com.cinebase.core.model.FeedRow
import com.cinebase.core.model.RowOption
import com.cinebase.mobile.LocalApp
import com.cinebase.mobile.ui.Corners
import com.cinebase.mobile.ui.Ghost
import com.cinebase.mobile.ui.GhostRow
import com.cinebase.mobile.ui.LocalSizes
import com.cinebase.mobile.ui.Picture
import com.cinebase.mobile.ui.Pictures
import com.cinebase.mobile.ui.PosterRow
import com.cinebase.mobile.ui.RowHeader
import com.cinebase.mobile.ui.Tones
import com.cinebase.mobile.ui.place
import com.cinebase.mobile.ui.press
import com.cinebase.mobile.ui.rememberTouch
import com.cinebase.mobile.ui.rowRest
import kotlinx.coroutines.launch

/** One row of the feed: posters, themes, or grey shapes while it is on its way. [now]: what is picked, if there is a choice. */
@Composable
internal fun HomeRow(row: FeedRow, now: RowOption?, onChoose: () -> Unit) {
    val nav = LocalApp.current.nav
    val items = row.items
    when {
        items == null -> GhostRow()
        row.tiles.isNotEmpty() -> Themes(row.title ?: "Browse by theme", row.tiles, row.base ?: "/movies")
        else -> {
            val whole = if (now == null) row.title.orEmpty() else listOfNotNull(row.prefix, now.label).joinToString(" ")
            val link = if (now == null) row.link else now.href
            PosterRow(
                if (now == null) whole else row.prefix ?: whole, items, onHeader = link?.let { { nav.href(it, whole) } },
                trailing = if (now != null) { { HeaderPick(now.label, onChoose) } } else null,
            )
        }
    }
}

/** What the row shows, and a tap away from something else. A long name is cut off, the arrow stays. */
@Composable
private fun HeaderPick(label: String, onClick: () -> Unit) {
    val touch = rememberTouch()
    Box(
        Modifier.padding(end = 8.dp).press(touch).widthIn(max = LocalSizes.current.width * if (LocalSizes.current.width < 360.dp) .37f else .44f).heightIn(min = 48.dp).clip(CircleShape)
            .clickable(touch, ripple(), onClickLabel = "Change", role = Role.DropdownList, onClick = onClick),
        contentAlignment = Alignment.Center,
    ) {
        Row(Modifier.heightIn(min = 34.dp).background(Tones.Fill, CircleShape).padding(start = 13.dp, end = 8.dp), verticalAlignment = Alignment.CenterVertically) {
            Text(label, Modifier.weight(1f, fill = false), style = MaterialTheme.typography.titleSmall, color = Color.White, maxLines = 1, overflow = TextOverflow.Ellipsis)
            Icon(Icons.Rounded.KeyboardArrowDown, null, tint = Color.White, modifier = Modifier.size(20.dp))
        }
    }
}

@Composable
internal fun Services(list: List<Choice>) {
    val nav = LocalApp.current.nav
    val sizes = LocalSizes.current
    val side = if (sizes.isWide) 74.dp else 60.dp
    val state = rememberLazyListState()
    Column {
        RowHeader("Services")
        LazyRow(state = state, flingBehavior = rowRest(state), contentPadding = PaddingValues(horizontal = sizes.margin), horizontalArrangement = Arrangement.spacedBy(12.dp)) {
            items(list, key = { it.key }, contentType = { "service" }) { p ->
                val touch = rememberTouch()
                Box(Modifier.press(touch, .92f).size(side).clip(RoundedCornerShape(side * .23f)).clickable(touch, ripple(), role = Role.Button) { nav.href(p.href, p.name) }.semantics { contentDescription = p.name }) {
                    Picture(p.picture, null, Modifier.fillMaxSize())
                }
            }
        }
    }
}

@Composable
private fun Themes(title: String, tiles: List<Choice>, base: String) {
    val nav = LocalApp.current.nav
    val sizes = LocalSizes.current
    val w = sizes.wide * .72f
    val state = rememberLazyListState()
    Column {
        RowHeader(title)
        LazyRow(state = state, flingBehavior = rowRest(state), contentPadding = PaddingValues(horizontal = sizes.margin), horizontalArrangement = Arrangement.spacedBy(sizes.gap)) {
            items(tiles, key = { it.key }, contentType = { "theme" }) { t ->
                val touch = rememberTouch()
                Box(
                    Modifier.press(touch).size(w, w * 9 / 16).clip(RoundedCornerShape(sizes.radius)).clickable(touch, ripple(), role = Role.Button) { nav.href("$base?theme=${t.slug ?: t.id}", t.name) },
                    contentAlignment = Alignment.Center,
                ) {
                    Picture(Pictures.wide(t.picture), null, Modifier.fillMaxSize())
                    Box(Modifier.fillMaxSize().background(Color.Black.copy(alpha = .46f)))
                    Text(t.name, Modifier.padding(8.dp), style = MaterialTheme.typography.titleSmall, color = Color.White, textAlign = TextAlign.Center, maxLines = 2, overflow = TextOverflow.Ellipsis)
                }
            }
        }
    }
}

/** Where Continue Watching will be. */
@Composable
internal fun GhostWatching() {
    val sizes = LocalSizes.current
    Column(Modifier.fillMaxWidth().padding(start = sizes.margin)) {
        Box(Modifier.height(48.dp), contentAlignment = Alignment.CenterStart) { Ghost(Modifier.size(190.dp, 18.dp)) }
        LazyRow(horizontalArrangement = Arrangement.spacedBy(sizes.gap), userScrollEnabled = false) {
            items(4) { Ghost(Modifier.size(sizes.wide, sizes.wide * 9 / 16), RoundedCornerShape(sizes.radius)) }
        }
        Ghost(Modifier.padding(top = 9.dp, bottom = 3.dp).size(110.dp, 10.dp))
    }
}

// ---------------------------------------------------------------- SHEETS

/** "Movies on …": the other services, genres or titles for this row. */
@Composable
internal fun OptionSheet(row: FeedRow, now: RowOption, onClose: () -> Unit, onPick: (RowOption) -> Unit) = Sheet(onClose) { close ->
    val all = row.options.filterNotNull()
    SheetTitle(row.prefix ?: row.title.orEmpty())
    LazyColumn(state = rememberLazyListState((all.indexOfFirst { it.key == now.key } - 2).coerceAtLeast(0))) {
        items(all, key = { it.key }) { o ->
            val on = o.key == now.key
            Row(
                Modifier.fillMaxWidth().clickable(role = Role.RadioButton) { close { if (!on) onPick(o) } }.semantics { selected = on }
                    .heightIn(min = 56.dp).padding(horizontal = 24.dp, vertical = 6.dp),
                verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(16.dp),
            ) {
                o.icon?.let { Picture(it, null, Modifier.size(38.dp).clip(RoundedCornerShape(Corners.Small))) }
                Text(o.label, Modifier.weight(1f), style = MaterialTheme.typography.bodyLarge, color = Color.White, maxLines = 2, overflow = TextOverflow.Ellipsis)
                if (on) Icon(Icons.Rounded.Check, null, tint = MaterialTheme.colorScheme.primary)
            }
        }
    }
}

/** The long-press menu of something half watched. */
@Composable
internal fun WatchingSheet(item: CatalogItem, onClose: () -> Unit, onRemove: () -> Unit) = Sheet(onClose) { close ->
    val nav = LocalApp.current.nav
    SheetTitle(item.name, item.place())
    Action(Icons.Rounded.PlayArrow, "Resume") { close { nav.play(item) } }
    Action(Icons.Rounded.Info, "Details") { close { nav.title(item) } }
    Action(Icons.Rounded.Close, "Remove from Continue Watching") { close(onRemove) }
}

/** `close { }` slides the sheet away first, then does it. */
@Composable
private fun Sheet(onClose: () -> Unit, content: @Composable (close: (() -> Unit) -> Unit) -> Unit) {
    val state = rememberModalBottomSheetState(skipPartiallyExpanded = true)
    val scope = rememberCoroutineScope()
    ModalBottomSheet(onDismissRequest = onClose, sheetState = state, shape = RoundedCornerShape(topStart = Corners.Sheet, topEnd = Corners.Sheet), containerColor = Tones.Panel, contentColor = Color.White) {
        Column(Modifier.navigationBarsPadding().padding(bottom = 8.dp)) {
            content { then -> scope.launch { state.hide() }.invokeOnCompletion { onClose(); then() } }
        }
    }
}

@Composable
private fun SheetTitle(text: String, more: String? = null) {
    Column(Modifier.padding(start = 24.dp, end = 24.dp, bottom = 10.dp)) {
        Text(text, Modifier.semantics { heading() }, style = MaterialTheme.typography.titleMedium, color = Color.White, maxLines = 2, overflow = TextOverflow.Ellipsis)
        if (more != null) Text(more, style = MaterialTheme.typography.bodySmall, color = Tones.Muted)
    }
}

@Composable
private fun Action(icon: ImageVector, text: String, onClick: () -> Unit) {
    Row(
        Modifier.fillMaxWidth().clickable(role = Role.Button, onClick = onClick).heightIn(min = 56.dp).padding(horizontal = 24.dp, vertical = 8.dp),
        verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(20.dp),
    ) {
        Icon(icon, null, tint = Color.White)
        Text(text, style = MaterialTheme.typography.bodyLarge, color = Color.White)
    }
}
