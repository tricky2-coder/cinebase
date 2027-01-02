package com.cinebase.feature.search

import android.app.Activity
import android.content.ActivityNotFoundException
import android.content.Intent
import android.speech.RecognizerIntent
import android.speech.SpeechRecognizer
import androidx.activity.compose.BackHandler
import androidx.activity.compose.rememberLauncherForActivityResult
import androidx.activity.result.contract.ActivityResultContracts
import androidx.compose.foundation.background
import androidx.compose.foundation.border
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.ExperimentalLayoutApi
import androidx.compose.foundation.layout.PaddingValues
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.WindowInsets
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.isImeVisible
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.layout.width
import androidx.compose.foundation.lazy.LazyRow
import androidx.compose.foundation.lazy.grid.rememberLazyGridState
import androidx.compose.foundation.lazy.items
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.foundation.text.BasicTextField
import androidx.compose.foundation.text.KeyboardActions
import androidx.compose.foundation.text.KeyboardOptions
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.filled.Search
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.getValue
import androidx.compose.runtime.key
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.saveable.rememberSaveable
import androidx.compose.runtime.setValue
import androidx.compose.runtime.snapshotFlow
import androidx.compose.runtime.withFrameNanos
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.alpha
import androidx.compose.ui.focus.FocusRequester
import androidx.compose.ui.focus.focusRequester
import androidx.compose.ui.focus.focusRestorer
import androidx.compose.ui.focus.onFocusChanged
import androidx.compose.ui.graphics.SolidColor
import androidx.compose.ui.input.key.Key
import androidx.compose.ui.input.key.KeyEventType
import androidx.compose.ui.input.key.key
import androidx.compose.ui.input.key.onPreviewKeyEvent
import androidx.compose.ui.input.key.onPreInterceptKeyBeforeSoftKeyboard
import androidx.compose.ui.input.key.type
import androidx.compose.ui.input.key.utf16CodePoint
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.platform.LocalSoftwareKeyboardController
import androidx.compose.ui.text.input.ImeAction
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.dp
import androidx.lifecycle.compose.collectAsStateWithLifecycle
import androidx.lifecycle.viewmodel.compose.viewModel
import androidx.tv.material3.Icon
import androidx.tv.material3.MaterialTheme
import androidx.tv.material3.Text
import com.cinebase.core.data.CatalogRepository
import com.cinebase.core.data.RecentSearches
import com.cinebase.core.model.CatalogItem
import com.cinebase.core.model.PersonRef
import com.cinebase.core.ui.CatalogGrid
import com.cinebase.core.ui.CineColors
import com.cinebase.core.ui.LoadingView
import com.cinebase.core.ui.userMessage

private val FieldShape = RoundedCornerShape(8.dp)

/**
 * Letters on the left, results on the right, both always in sight. The TV's own keyboard covers the results and can't
 * be left with the arrows (Fire TV), so it only opens when asked for: it is the way to speak or to type on a phone there.
 * Whatever changes the results leaves the focus on a key first, so the remote always has something to move from.
 */
@Composable
fun SearchScreen(
    catalog: CatalogRepository,
    profileId: Int,
    onOpen: (CatalogItem) -> Unit,
    onPerson: (PersonRef) -> Unit,
    /** Where the side menu goes back to. */
    onEntry: (FocusRequester) -> Unit,
) {
    val context = LocalContext.current
    val vm = viewModel(key = "search_$profileId") { SearchViewModel(catalog::search) }
    val recents = remember(profileId) { RecentSearches(context, profileId) }
    val state by vm.state.collectAsStateWithLifecycle()
    val recent by recents.list.collectAsStateWithLifecycle()
    val keys = remember { FocusRequester() }
    val results = remember { FocusRequester() }
    var inResults by remember { mutableStateOf(false) }
    // A whole search was made (voice, the TV's keyboard, a recent one): go to its results when they come
    var goToResults by remember { mutableStateOf(false) }
    // A card was opened: the grid puts the focus back on it
    var openedCard by rememberSaveable { mutableStateOf(false) }
    var typing by remember { mutableStateOf(false) }

    LaunchedEffect(Unit) {
        onEntry(keys)
        if (openedCard) openedCard = false else runCatching { keys.requestFocus() }
    }
    fun searchFor(words: String) {
        runCatching { keys.requestFocus() }
        vm.setQuery(words, now = true)
        goToResults = true
    }
    fun keep() = recents.add(state.corrected ?: state.query)

    LaunchedEffect(goToResults, state.loading, state.answered) {
        if (!goToResults || state.loading) return@LaunchedEffect
        if (state.answered == state.words && state.words.isNotEmpty() && state.results.isNotEmpty()) {
            withFrameNanos { } // the new cards have to be there first
            runCatching { results.requestFocus() }
        }
        goToResults = false
    }
    BackHandler(inResults) { keys.requestFocus() }

    Row(
        Modifier.fillMaxSize().background(CineColors.Background).padding(start = 40.dp, top = 20.dp)
            // A real keyboard, or the remote app on a phone
            .onPreviewKeyEvent {
                if (typing || it.type != KeyEventType.KeyDown) return@onPreviewKeyEvent false
                val c = it.utf16CodePoint.toChar()
                when {
                    it.key == Key.Backspace -> { vm.delete(); true }
                    c.isLetterOrDigit() || (c == ' ' && state.query.isNotEmpty()) -> { goToResults = false; vm.type(c); true }
                    else -> false
                }
            },
        horizontalArrangement = Arrangement.spacedBy(8.dp),
    ) {
        Column(Modifier.width(276.dp), verticalArrangement = Arrangement.spacedBy(12.dp)) {
            if (typing) {
                TvKeyboardField(
                    onText = { vm.setQuery(it) },
                    onDone = { said ->
                        runCatching { keys.requestFocus() } // before the field goes, or nothing has the focus
                        typing = false
                        if (said.isNotBlank()) { searchFor(said); recents.add(said) }
                    },
                )
            } else {
                QueryBox(state.query)
            }
            Keyboard(
                keys,
                onKey = { goToResults = false; vm.type(it) },
                onDelete = { goToResults = false; vm.delete() },
                onClear = { goToResults = false; vm.clear() },
            )
            VoiceButtons(onWords = { searchFor(it); recents.add(it) }, onTvKeyboard = { typing = true })
        }

        Column(
            Modifier.weight(1f).onFocusChanged { inResults = it.hasFocus }
                // Back goes to the letters. The key itself is only ever for what has the focus; BackHandler is for gestures
                .onPreviewKeyEvent {
                    if (it.key != Key.Back || it.type != KeyEventType.KeyDown) return@onPreviewKeyEvent false
                    runCatching { keys.requestFocus() }
                    true
                }
        ) {
            val blank = state.words.isEmpty()
            if (blank && recent.isNotEmpty()) {
                Heading("Recent searches")
                Chips(recent, { it }) { searchFor(it) }
            }
            if (state.people.isNotEmpty()) {
                Heading("People")
                Chips(state.people, { it.name }) { p -> keep(); p.ref?.let(onPerson) }
            }
            state.didYouMean?.let { guess -> Chips(listOf(guess), { "Did you mean “$it”?" }) { searchFor(it) } }
            when {
                state.error != null -> Column(Modifier.padding(24.dp), verticalArrangement = Arrangement.spacedBy(14.dp)) {
                    Text(state.error!!.userMessage())
                    KeyButton("Try again", Modifier.width(140.dp)) { runCatching { keys.requestFocus() }; vm.retry() }
                }
                state.answered == null -> LoadingView(message = if (blank) "Loading…" else "Searching…")
                state.isEmpty && !state.loading -> Column(Modifier.padding(24.dp), verticalArrangement = Arrangement.spacedBy(6.dp)) {
                    Text("Nothing found for “${state.answered}”", style = MaterialTheme.typography.titleMedium)
                    Text("Check the spelling, or try fewer letters.", color = CineColors.Muted)
                }
                else -> {
                    val fixed = state.corrected
                    if (state.results.isNotEmpty()) Heading(
                        when {
                            state.answered!!.isEmpty() -> "Trending today"
                            fixed != null -> "Nothing for “${state.answered}”. Showing “$fixed”"
                            else -> "Results for “${state.answered}”"
                        }
                    )
                    // A new search starts at the top, with nothing remembered from the one before
                    key(state.answered) {
                        val grid = rememberLazyGridState()
                        LaunchedEffect(grid) {
                            snapshotFlow { grid.layoutInfo.run { (visibleItemsInfo.lastOrNull()?.index ?: 0) >= totalItemsCount - 8 } }
                                .collect { if (it) vm.loadMore() }
                        }
                        CatalogGrid(
                            state.results,
                            onOpen = { if (!blank) keep(); openedCard = true; onOpen(it) },
                            modifier = Modifier.focusRequester(results).alpha(if (state.loading) .45f else 1f),
                            gridState = grid,
                            contentPadding = PaddingValues(start = 24.dp, end = 32.dp, top = 12.dp, bottom = 24.dp),
                        )
                    }
                }
            }
        }
    }
}

/** What has been typed. Long words show their end, where the next letter goes. */
@Composable
private fun QueryBox(query: String) {
    Row(
        Modifier.fillMaxWidth().height(46.dp).background(CineColors.SurfaceRaised, FieldShape).padding(horizontal = 12.dp),
        horizontalArrangement = Arrangement.spacedBy(10.dp), verticalAlignment = Alignment.CenterVertically,
    ) {
        Icon(Icons.Default.Search, contentDescription = null, Modifier.size(20.dp), tint = CineColors.Muted)
        if (query.isEmpty()) Text("Movies, shows, anime, people", color = CineColors.Muted, maxLines = 1, style = MaterialTheme.typography.bodyMedium)
        else Row(verticalAlignment = Alignment.CenterVertically) {
            Text(if (query.length > SHOWN) "…" + query.takeLast(SHOWN) else query, maxLines = 1, style = MaterialTheme.typography.titleMedium)
            // Also shows a space at the end
            Box(Modifier.padding(start = if (query.endsWith(' ')) 6.dp else 2.dp).width(2.dp).height(20.dp).background(CineColors.Accent))
        }
    }
}

private const val SHOWN = 20

/**
 * Opens the TV's own keyboard. It starts empty: what is spoken is added to what is there ("s" + "the night of").
 * Next / Search and Back both close it. Back is caught before the keyboard sees it, or it would also open the menu;
 * newer Android gives it to the keyboard alone, so a keyboard that went away counts too.
 */
@OptIn(ExperimentalLayoutApi::class)
@Composable
private fun TvKeyboardField(onText: (String) -> Unit, onDone: (String) -> Unit) {
    var text by remember { mutableStateOf("") }
    var had by remember { mutableStateOf(false) }
    var done by remember { mutableStateOf(false) }
    val field = remember { FocusRequester() }
    val keyboard = LocalSoftwareKeyboardController.current
    fun finish() {
        if (done) return
        done = true
        keyboard?.hide()
        onDone(text)
    }
    BackHandler { finish() }
    val shown = WindowInsets.isImeVisible
    var wasShown by remember { mutableStateOf(false) }
    LaunchedEffect(shown) { if (shown) wasShown = true else if (wasShown) finish() }
    BasicTextField(
        value = text,
        onValueChange = { text = it.replace('\n', ' '); if (text.isNotBlank()) onText(text) },
        singleLine = true,
        textStyle = MaterialTheme.typography.titleMedium.copy(color = CineColors.OnBackground),
        cursorBrush = SolidColor(CineColors.Accent),
        keyboardOptions = KeyboardOptions(imeAction = ImeAction.Search),
        keyboardActions = KeyboardActions { finish() }, // whatever the keyboard calls it: Fire TV's says Next
        decorationBox = { inner -> Box(contentAlignment = Alignment.CenterStart) { inner() } },
        modifier = Modifier.fillMaxWidth().height(46.dp)
            .focusRequester(field)
            .onFocusChanged { if (it.isFocused) had = true else if (had) finish() }
            .onPreInterceptKeyBeforeSoftKeyboard {
                if (it.key != Key.Back) return@onPreInterceptKeyBeforeSoftKeyboard false
                if (it.type == KeyEventType.KeyUp) finish()
                true
            }
            .background(CineColors.SurfaceRaised, FieldShape)
            .border(2.dp, CineColors.Focus, FieldShape)
            .padding(horizontal = 12.dp),
    )
    LaunchedEffect(Unit) { field.requestFocus(); keyboard?.show() }
}

@Composable
private fun VoiceButtons(onWords: (String) -> Unit, onTvKeyboard: () -> Unit) {
    val context = LocalContext.current
    // Fire TV has no speech recognizer for apps (its mic goes to Alexa), but its keyboard listens and can be used from
    // a phone. (Android 11+ needs the <queries> entry for RecognitionService in the app manifest to see one.)
    val canVoice = remember { runCatching { SpeechRecognizer.isRecognitionAvailable(context) }.getOrDefault(false) }
    val isFireTv = remember { context.packageManager.hasSystemFeature("amazon.hardware.fire_tv") }
    var failed by rememberSaveable { mutableStateOf(false) }
    val voice = rememberLauncherForActivityResult(ActivityResultContracts.StartActivityForResult()) { result ->
        if (result.resultCode == Activity.RESULT_OK) {
            result.data?.getStringArrayListExtra(RecognizerIntent.EXTRA_RESULTS)?.firstOrNull()?.let(onWords)
        }
    }
    Column(verticalArrangement = Arrangement.spacedBy(5.dp)) {
        if (canVoice && !failed) KeyButton("Speak", Modifier.fillMaxWidth()) {
            val intent = Intent(RecognizerIntent.ACTION_RECOGNIZE_SPEECH)
                .putExtra(RecognizerIntent.EXTRA_LANGUAGE_MODEL, RecognizerIntent.LANGUAGE_MODEL_FREE_FORM)
                .putExtra(RecognizerIntent.EXTRA_PROMPT, "Search movies, shows and anime")
            try { voice.launch(intent) } catch (e: ActivityNotFoundException) { failed = true }
        }
        KeyButton(if (isFireTv) "Speak or type on your phone" else "TV keyboard", Modifier.fillMaxWidth(), onPress = onTvKeyboard)
    }
}

@Composable
private fun Heading(text: String) = Text(
    text, Modifier.padding(start = 24.dp, end = 32.dp, top = 4.dp), style = MaterialTheme.typography.titleSmall,
    color = CineColors.Muted, maxLines = 1, overflow = TextOverflow.Ellipsis,
)

@Composable
private fun <T> Chips(list: List<T>, label: (T) -> String, onPick: (T) -> Unit) = LazyRow(
    Modifier.fillMaxWidth().focusRestorer(),
    contentPadding = PaddingValues(start = 24.dp, end = 32.dp, top = 8.dp, bottom = 12.dp),
    horizontalArrangement = Arrangement.spacedBy(8.dp),
) {
    items(list) { x -> Chip(label(x)) { onPick(x) } }
}

@Composable
private fun Chip(label: String, onPress: () -> Unit) = KeyButton(label, Modifier.width((label.length * 8 + 36).coerceAtMost(300).dp), onPress = onPress)
