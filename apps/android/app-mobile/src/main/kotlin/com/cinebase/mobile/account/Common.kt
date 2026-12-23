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
import androidx.compose.foundation.selection.toggleable

/** What a page shows, kept while other pages are on top of it and through rotation. A failed refresh keeps the old data. */
class Loader<T>(private val ask: suspend () -> T) : ViewModel() {
    var state by mutableStateOf(Loadable.loading<T>())
        private set
    private var job: Job? = null

    /** Rapid calls: the last one wins. */
    fun load() {
        job?.cancel()
        state = state.copy(loading = true)
        job = viewModelScope.launch {
            state = try {
                Loadable(ask())
            } catch (e: CancellationException) {
                throw e
            } catch (e: Exception) {
                state.copy(loading = false, error = e)
            }
        }
    }

    fun change(how: (T) -> T) { state.data?.let { state = state.copy(data = how(it)) } }

    /** Something the person did. [undo] puts the page back and [failed] tells them when the server says no. */
    fun act(failed: (String) -> Unit, undo: () -> Unit = {}, work: suspend () -> Unit) {
        viewModelScope.launch {
            try { work() } catch (e: CancellationException) { throw e } catch (e: Exception) { undo(); failed(e.friendly()) }
        }
    }
}

/** A page with its bar, pull to refresh, and loading / error / content. Loads each time it comes on screen. */
@Composable
fun <T> LoadedPage(title: String, loader: Loader<T>, problem: String, actions: @Composable RowScope.() -> Unit = {}, content: @Composable (T) -> Unit) {
    LaunchedEffect(loader) { loader.load() }
    var pulled by remember { mutableStateOf(false) }
    val state = loader.state
    LaunchedEffect(state.loading) { if (!state.loading) pulled = false }
    PageFrame(title, actions) {
        PullToRefresh(pulled, { pulled = true; loader.load() }) {
            val data = state.data
            when {
                data != null -> content(data)
                state.error != null && !state.loading -> Message(problem, state.error?.friendly(), Modifier.verticalScroll(rememberScrollState()), Icons.Rounded.CloudOff, "Try again") { loader.load() }
                else -> Loading()
            }
        }
    }
}

@Composable
private fun PullToRefresh(on: Boolean, start: () -> Unit, content: @Composable () -> Unit) {
    androidx.compose.material3.pulltorefresh.PullToRefreshBox(on, start, Modifier.fillMaxSize()) { content() }
}

/** Bar on top, page below, clear of a camera hole when the phone is on its side. */
@Composable
fun PageFrame(title: String, actions: @Composable RowScope.() -> Unit = {}, content: @Composable () -> Unit) {
    Column(Modifier.fillMaxSize().background(MaterialTheme.colorScheme.background).windowInsetsPadding(WindowInsets.safeDrawing.only(WindowInsetsSides.Horizontal))) {
        PageBar(title, actions = actions)
        Box(Modifier.weight(1f).fillMaxWidth()) { content() }
    }
}

/** Lets a row of choices inside a padded page run to the edges of the screen. */
fun Modifier.bleed(margin: Dp) = layout { m, c ->
    val side = margin.roundToPx()
    val p = m.measure(c.copy(minWidth = c.maxWidth + side * 2, maxWidth = c.maxWidth + side * 2))
    layout(c.maxWidth, p.height) { p.place(-side, 0) }
}

@Composable
fun pagePadding(top: Dp = 8.dp): PaddingValues = PaddingValues(LocalSizes.current.margin, top, LocalSizes.current.margin, LocalBottomBar.current + 24.dp)

/** A question before something that can't be taken back. */
@Composable
fun Ask(title: String, text: String?, yes: String, onNo: () -> Unit, onYes: () -> Unit) {
    AlertDialog(
        onDismissRequest = onNo,
        title = { Text(title) },
        text = text?.let { { Text(it) } },
        confirmButton = { TextButton(onClick = { onNo(); onYes() }) { Text(yes, color = MaterialTheme.colorScheme.error) } },
        dismissButton = { TextButton(onClick = onNo) { Text("Cancel", color = Color.White) } },
    )
}

/** One line of a sheet or of the settings. */
@Composable
fun Line(text: String, onClick: () -> Unit, modifier: Modifier = Modifier, icon: ImageVector? = null, note: String? = null, color: Color = Color.White, enabled: Boolean = true, trailing: @Composable () -> Unit = {}) {
    Row(
        modifier.fillMaxWidth().clickable(enabled, onClick = onClick).heightIn(min = 52.dp).padding(horizontal = 24.dp, vertical = 8.dp),
        Arrangement.spacedBy(18.dp), Alignment.CenterVertically,
    ) {
        if (icon != null) Icon(icon, null, tint = if (color == Color.White) Color.White.copy(alpha = .86f) else color)
        Column(Modifier.weight(1f)) {
            Text(text, style = MaterialTheme.typography.bodyLarge, color = color)
            if (note != null) Text(note, style = MaterialTheme.typography.bodySmall, color = Tones.Muted)
        }
        trailing()
    }
}

/** A line with a switch; the whole line can be tapped. */
@Composable
fun SwitchLine(text: String, on: Boolean, change: (Boolean) -> Unit, note: String? = null, enabled: Boolean = true, inset: Dp = 24.dp) {
    Row(
        Modifier.fillMaxWidth().toggleableLine(on, enabled, change).heightIn(min = 56.dp).padding(horizontal = inset, vertical = 8.dp).alpha(if (enabled) 1f else .5f),
        Arrangement.spacedBy(16.dp), Alignment.CenterVertically,
    ) {
        Column(Modifier.weight(1f)) {
            Text(text, style = MaterialTheme.typography.bodyLarge)
            if (note != null) Text(note, style = MaterialTheme.typography.bodySmall, color = Tones.Muted)
        }
        Switch(on, null, enabled = enabled, colors = SwitchDefaults.colors(uncheckedTrackColor = Tones.Fill, uncheckedBorderColor = Tones.Dim, uncheckedThumbColor = Tones.Main))
    }
}

private fun Modifier.toggleableLine(on: Boolean, enabled: Boolean, change: (Boolean) -> Unit) =
    then(Modifier.toggleable(value = on, enabled = enabled, role = Role.Switch, onValueChange = change))

/** A bottom sheet. [content] gets a "close" that slides it away first and then goes on. */
@Composable
fun BottomSheet(onGone: () -> Unit, content: @Composable ColumnScope.(close: (then: () -> Unit) -> Unit) -> Unit) {
    val sheet = rememberModalBottomSheetState(skipPartiallyExpanded = true)
    val scope = rememberCoroutineScope()
    var closing by remember { mutableStateOf(false) }
    ModalBottomSheet(onDismissRequest = onGone, sheetState = sheet, contentColor = Color.White) {
        Column(Modifier.fillMaxWidth().verticalScroll(rememberScrollState()).padding(bottom = 12.dp)) {
            content { then ->
                if (!closing) {
                    closing = true
                    scope.launch { sheet.hide() }.invokeOnCompletion { onGone(); then() }
                }
            }
        }
    }
}
