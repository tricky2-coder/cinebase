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
import androidx.compose.ui.res.painterResource
import androidx.compose.ui.geometry.Offset
import androidx.compose.foundation.interaction.*
import androidx.compose.animation.*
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
            Stages(state, { Blank(problem, state.error?.friendly(), Icons.Rounded.CloudOff, "Try again") { loader.load() } }, content)
        }
    }
}

/** Loading, failed or there: one fades into the other instead of jumping. */
@Composable
fun <T> Stages(state: Loadable<T>, failed: @Composable () -> Unit, content: @Composable (T) -> Unit) {
    val stage = when { state.data != null -> 2; state.error != null && !state.loading -> 1; else -> 0 }
    Crossfade(stage, Modifier.fillMaxSize(), Motion.normal(), label = "stage") {
        when (it) { 2 -> state.data?.let { d -> content(d) }; 1 -> failed(); else -> Loading() }
    }
}

/** A [Message] in the middle of the page that can still be pulled to refresh, and scrolls when it doesn't fit. */
@Composable
fun Blank(title: String, text: String?, icon: ImageVector, button: String? = null, onClick: () -> Unit = {}) {
    BoxWithConstraints(Modifier.fillMaxSize()) {
        // A little above the middle: the bar on top makes the real middle look low
        Message(title, text, Modifier.verticalScroll(rememberScrollState()).heightIn(min = maxHeight).padding(bottom = 56.dp), icon, button, onClick)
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

// ---------------------------------------------------------------- BEFORE THE APP: SIGN IN, WHO'S WATCHING

/** The website's soft light behind these pages: the theme's colour from the top left, a cool grey from the other sides. */
@Composable
fun Modifier.ambient(): Modifier {
    val theme = LocalCineTheme.current
    val other = if (theme == CineTheme.MIDNIGHT) Color(0xFF5B6078) else theme.accent
    return drawWithCache {
        val w = size.width
        val h = size.height
        val r = maxOf(w, h * .5f)
        fun glow(color: Color, strength: Float, x: Float, y: Float, radius: Float) =
            Brush.radialGradient(0f to color.copy(alpha = strength), .5f to color.copy(alpha = strength * .38f), 1f to color.copy(alpha = 0f), center = Offset(w * x, h * y), radius = r * radius)
        val glows = listOf(glow(theme.accent, .15f, .12f, .06f, 1.05f), glow(other, .15f, .96f, .3f, .95f), glow(other, .13f, .28f, 1.04f, 1f))
        onDrawBehind { glows.forEach { drawRect(it) } }
    }
}

/** The CB logo in the theme's colour, with its white play button. */
@Composable
fun Mark(width: Dp, modifier: Modifier = Modifier) {
    Box(modifier.size(width, width * .594f).semantics { contentDescription = "CineBase" }) {
        Icon(painterResource(R.drawable.ic_cb_letters), null, Modifier.fillMaxSize(), tint = LocalCineTheme.current.accent)
        Icon(painterResource(R.drawable.ic_cb_play), null, Modifier.fillMaxSize(), tint = Color.White)
    }
}

/** While the app finds out who is signed in. The wheel only shows when that takes a moment. */
@Composable
fun StartScreen() {
    var slow by remember { mutableStateOf(false) }
    LaunchedEffect(Unit) { delay(700); slow = true }
    Box(Modifier.fillMaxSize().ambient(), Alignment.Center) {
        Mark(84.dp)
        AnimatedVisibility(slow, Modifier.padding(top = 160.dp), enter = fadeIn(Motion.page()), exit = fadeOut()) { CircularProgressIndicator(Modifier.size(28.dp), Color.White, 3.dp) }
    }
}

// ---------------------------------------------------------------- PARTS

/** A text field: filled, with a thin line that lights up while you type in it. */
@Composable
fun Field(
    value: String, change: (String) -> Unit, label: String, modifier: Modifier = Modifier, wrong: Boolean = false, maxLines: Int = 1,
    visual: VisualTransformation = VisualTransformation.None, options: KeyboardOptions = KeyboardOptions.Default, actions: KeyboardActions = KeyboardActions.Default,
    trailing: (@Composable () -> Unit)? = null,
) {
    val touch = rememberTouch()
    val here by touch.collectIsFocusedAsState()
    val shape = RoundedCornerShape(Corners.Panel)
    val edge by animateColorAsState(if (wrong) MaterialTheme.colorScheme.error else if (here) Color.White.copy(alpha = .6f) else Tones.Line, Motion.quick(), label = "edge")
    TextField(
        value, change, modifier.fillMaxWidth().border(1.dp, edge, shape), label = { Text(label) }, trailingIcon = trailing, isError = wrong, visualTransformation = visual,
        keyboardOptions = options, keyboardActions = actions, singleLine = maxLines == 1, maxLines = maxLines, interactionSource = touch, shape = shape, colors = fieldColors(),
    )
}

@Composable
fun fieldColors() = Tones.Fill.let { fill ->
    TextFieldDefaults.colors(
        focusedContainerColor = fill, unfocusedContainerColor = fill, errorContainerColor = fill, disabledContainerColor = fill,
        focusedIndicatorColor = Color.Transparent, unfocusedIndicatorColor = Color.Transparent, errorIndicatorColor = Color.Transparent, disabledIndicatorColor = Color.Transparent,
        focusedLabelColor = Tones.Muted, unfocusedLabelColor = Tones.Muted, cursorColor = Color.White,
    )
}

/** The small menu behind a button. */
@Composable
fun Menu(open: Boolean, close: () -> Unit, content: @Composable ColumnScope.() -> Unit) =
    DropdownMenu(open, close, shape = RoundedCornerShape(Corners.Panel), containerColor = Tones.Panel, border = BorderStroke(1.dp, Tones.Line), content = content)

/** Something went wrong with what the person just did. Slides in, so nothing below it jumps. */
@Composable
fun Problem(text: String?, modifier: Modifier = Modifier, align: TextAlign = TextAlign.Start) {
    // Keeps its words while it leaves
    var last by remember { mutableStateOf(text) }
    if (text != null && last != text) last = text
    AnimatedVisibility(text != null, enter = fadeIn(Motion.normal()) + expandVertically(Motion.normal()), exit = fadeOut(Motion.quick()) + shrinkVertically(Motion.quick())) {
        Text(last.orEmpty(), modifier.announce(), style = MaterialTheme.typography.bodyMedium, color = MaterialTheme.colorScheme.error, textAlign = align)
    }
}

/** A question before something that can't be taken back. */
@Composable
fun Ask(title: String, text: String?, yes: String, onNo: () -> Unit, onYes: () -> Unit) {
    AlertDialog(
        onDismissRequest = onNo,
        shape = RoundedCornerShape(Corners.Sheet),
        title = { Text(title, style = MaterialTheme.typography.titleLarge) },
        text = text?.let { { Text(it) } },
        confirmButton = { TextButton(onClick = { onNo(); onYes() }) { Text(yes, color = MaterialTheme.colorScheme.error) } },
        dismissButton = { TextButton(onClick = onNo) { Text("Cancel", color = Color.White) } },
    )
}

/** Lines that belong together, on a panel of their own. Put a [Between] between them. */
@Composable
fun Group(content: @Composable ColumnScope.() -> Unit) =
    Column(Modifier.fillMaxWidth().padding(horizontal = LocalSizes.current.margin).clip(RoundedCornerShape(Corners.Panel)).background(Tones.Panel), content = content)

@Composable
fun Between(inset: Dp = 16.dp) = HorizontalDivider(Modifier.padding(start = inset), color = Tones.Line)

/** One line of a sheet or of the settings. */
@Composable
fun Line(text: String, onClick: () -> Unit, modifier: Modifier = Modifier, icon: ImageVector? = null, note: String? = null, color: Color = Color.White, enabled: Boolean = true, inset: Dp = 24.dp, trailing: @Composable () -> Unit = {}) {
    Row(
        modifier.fillMaxWidth().clickable(enabled, onClick = onClick).heightIn(min = 52.dp).padding(horizontal = inset, vertical = 8.dp),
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
            Text(text, style = MaterialTheme.typography.bodyLarge, color = Color.White)
            if (note != null) Text(note, style = MaterialTheme.typography.bodySmall, color = Tones.Muted)
        }
        Switch(on, null, enabled = enabled, colors = SwitchDefaults.colors(uncheckedTrackColor = Tones.Fill, uncheckedBorderColor = Tones.Dim, uncheckedThumbColor = Color.White.copy(alpha = .86f)))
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
    ModalBottomSheet(onDismissRequest = onGone, sheetState = sheet, shape = RoundedCornerShape(topStart = Corners.Sheet, topEnd = Corners.Sheet), containerColor = Tones.Panel, contentColor = Color.White) {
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
