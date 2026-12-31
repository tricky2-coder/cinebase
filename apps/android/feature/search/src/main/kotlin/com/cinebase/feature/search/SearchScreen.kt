package com.cinebase.feature.search

import android.app.Activity
import android.content.ActivityNotFoundException
import android.content.Intent
import android.speech.RecognizerIntent
import android.speech.SpeechRecognizer
import androidx.activity.compose.rememberLauncherForActivityResult
import androidx.activity.result.contract.ActivityResultContracts
import androidx.compose.foundation.BorderStroke
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.withContext
import androidx.compose.foundation.background
import androidx.compose.foundation.border
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.PaddingValues
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.width
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.foundation.text.BasicTextField
import androidx.compose.foundation.text.KeyboardActions
import androidx.compose.foundation.text.KeyboardOptions
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.filled.Search
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.saveable.rememberSaveable
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.focus.FocusRequester
import androidx.compose.ui.focus.focusRequester
import androidx.compose.ui.focus.focusRestorer
import androidx.compose.ui.focus.onFocusChanged
import androidx.compose.ui.graphics.SolidColor
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.text.input.ImeAction
import androidx.compose.ui.unit.dp
import androidx.lifecycle.ViewModel
import androidx.lifecycle.compose.collectAsStateWithLifecycle
import androidx.lifecycle.viewModelScope
import androidx.lifecycle.viewmodel.compose.viewModel
import androidx.tv.material3.Button
import androidx.tv.material3.Icon
import androidx.tv.material3.MaterialTheme
import androidx.tv.material3.Text
import com.cinebase.core.data.CatalogRepository
import com.cinebase.core.model.CatalogItem
import com.cinebase.core.ui.CineColors
import com.cinebase.core.ui.CatalogGrid
import com.cinebase.core.ui.LoadingView
import com.cinebase.core.ui.userMessage
import kotlinx.coroutines.FlowPreview
import kotlinx.coroutines.Job
import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.flow.StateFlow
import kotlinx.coroutines.flow.asStateFlow
import kotlinx.coroutines.flow.debounce
import kotlinx.coroutines.flow.distinctUntilChanged
import kotlinx.coroutines.flow.map
import kotlinx.coroutines.launch

data class SearchUiState(
    val query: String = "",
    val results: List<CatalogItem> = emptyList(),
    val loading: Boolean = false,
    val error: Throwable? = null,
)

@OptIn(FlowPreview::class)
class SearchViewModel(private val catalog: CatalogRepository) : ViewModel() {
    private val _state = MutableStateFlow(SearchUiState())
    val state: StateFlow<SearchUiState> = _state.asStateFlow()
    private var job: Job? = null
    // The text the results on screen (or the request in flight) are for
    private var searched: String? = null

    init {
        // Search as you type, 400 ms after the last key (remote typing is slow; voice is instant)
        viewModelScope.launch {
            _state.map { it.query.trim() }.distinctUntilChanged().debounce(400).collect { q ->
                if (q != searched) search(q) // skip text the Search key has just run
            }
        }
    }

    fun setQuery(q: String) { _state.value = _state.value.copy(query = q.take(200)) }

    /** Keyboard Search key / Retry: run the current text now, even if it was searched already. */
    fun submit() = search(_state.value.query.trim())

    private fun search(q: String) {
        job?.cancel()
        searched = q
        if (q.length < 2) {
            _state.value = _state.value.copy(results = emptyList(), loading = false, error = null)
            return
        }
        _state.value = _state.value.copy(loading = true, error = null)
        job = viewModelScope.launch {
            // Fetch first, then copy the *current* state: the user may have kept typing
            try {
                val results = withContext(Dispatchers.IO) { catalog.search(q).all }
                _state.value = _state.value.copy(results = results, loading = false)
            } catch (e: kotlinx.coroutines.CancellationException) {
                throw e
            } catch (e: Exception) {
                _state.value = _state.value.copy(loading = false, error = e)
            }
        }
    }
}

@Composable
fun SearchScreen(catalog: CatalogRepository, onOpen: (CatalogItem) -> Unit) {
    val vm = viewModel { SearchViewModel(catalog) }
    val state by vm.state.collectAsStateWithLifecycle()
    var voiceUnavailable by rememberSaveable { mutableStateOf(false) }
    val field = remember { FocusRequester() }
    // Fire TV has no speech recognizer for apps (its mic goes to Alexa): hide a button that can't work.
    // (Android 11+ needs the <queries> entry for RecognitionService in the app manifest to see one.)
    val context = LocalContext.current
    val canVoice = remember { runCatching { SpeechRecognizer.isRecognitionAvailable(context) }.getOrDefault(false) }

    // Android TV voice search (the remote's mic or the on-screen button)
    val voice = rememberLauncherForActivityResult(ActivityResultContracts.StartActivityForResult()) { result ->
        if (result.resultCode == Activity.RESULT_OK) {
            result.data?.getStringArrayListExtra(RecognizerIntent.EXTRA_RESULTS)?.firstOrNull()?.let(vm::setQuery)
        }
    }
    fun startVoice() {
        val intent = Intent(RecognizerIntent.ACTION_RECOGNIZE_SPEECH)
            .putExtra(RecognizerIntent.EXTRA_LANGUAGE_MODEL, RecognizerIntent.LANGUAGE_MODEL_FREE_FORM)
            .putExtra(RecognizerIntent.EXTRA_PROMPT, "Search movies, series and anime")
        try { voice.launch(intent) } catch (e: ActivityNotFoundException) { voiceUnavailable = true }
    }

    Column(Modifier.fillMaxSize().background(CineColors.Background).padding(top = 16.dp)) {
        Row(
            Modifier.padding(horizontal = 48.dp),
            horizontalArrangement = Arrangement.spacedBy(16.dp),
            verticalAlignment = Alignment.CenterVertically,
        ) {
            var focused by remember { mutableStateOf(false) }
            Icon(Icons.Default.Search, contentDescription = null, tint = CineColors.Muted)
            BasicTextField(
                value = state.query,
                onValueChange = vm::setQuery,
                singleLine = true,
                textStyle = MaterialTheme.typography.headlineSmall.copy(color = CineColors.OnBackground),
                cursorBrush = SolidColor(CineColors.OnBackground),
                keyboardOptions = KeyboardOptions(imeAction = ImeAction.Search),
                keyboardActions = KeyboardActions(onSearch = { vm.submit() }),
                decorationBox = { inner ->
                    if (state.query.isEmpty()) Text("Titles, people, genres…", color = CineColors.Muted, style = MaterialTheme.typography.headlineSmall)
                    inner()
                },
                modifier = Modifier
                    .width(560.dp)
                    .focusRequester(field)
                    .onFocusChanged { focused = it.isFocused }
                    .background(CineColors.SurfaceRaised, RoundedCornerShape(8.dp))
                    .border(BorderStroke(2.dp, if (focused) CineColors.Focus else CineColors.SurfaceRaised), RoundedCornerShape(8.dp))
                    .padding(horizontal = 16.dp, vertical = 12.dp),
            )
            if (canVoice) Button(onClick = ::startVoice) { Text("🎤 Voice") }
        }
        if (voiceUnavailable) {
            Text("Voice search isn't available on this device.", color = CineColors.Muted, modifier = Modifier.padding(start = 48.dp, top = 8.dp))
        }

        when {
            state.loading && state.results.isEmpty() -> LoadingView(message = "Searching…")
            // No ErrorView here: its Retry grabs focus, which would pull it out of the text field mid-typing
            state.error != null && state.results.isEmpty() -> Row(
                Modifier.padding(48.dp),
                horizontalArrangement = Arrangement.spacedBy(16.dp),
                verticalAlignment = Alignment.CenterVertically,
            ) {
                Text(state.error!!.userMessage())
                Button(onClick = vm::submit) { Text("Retry") }
            }
            state.query.trim().length >= 2 && state.results.isEmpty() && !state.loading ->
                Text("No results for “${state.query.trim()}”.", color = CineColors.Muted, modifier = Modifier.padding(48.dp))
            else -> CatalogGrid(state.results, onOpen)
        }
    }
    LaunchedEffect(Unit) { if (state.query.isEmpty()) runCatching { field.requestFocus() } }
}
