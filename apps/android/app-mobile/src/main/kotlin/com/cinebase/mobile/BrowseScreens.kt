package com.cinebase.mobile

import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.PaddingValues
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.lazy.LazyColumn
import androidx.compose.foundation.lazy.itemsIndexed
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.filled.Search
import androidx.compose.material3.AlertDialog
import androidx.compose.material3.Icon
import androidx.compose.material3.ListItem
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.OutlinedTextField
import androidx.compose.material3.Switch
import androidx.compose.material3.Text
import androidx.compose.material3.TextButton
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.rememberCoroutineScope
import androidx.compose.runtime.saveable.rememberSaveable
import androidx.compose.runtime.setValue
import androidx.compose.foundation.clickable
import androidx.compose.ui.Modifier
import androidx.compose.ui.unit.dp
import androidx.lifecycle.ViewModel
import androidx.lifecycle.compose.collectAsStateWithLifecycle
import androidx.lifecycle.viewModelScope
import androidx.lifecycle.viewmodel.compose.viewModel
import com.cinebase.core.data.CatalogRepository
import com.cinebase.core.data.Loadable
import com.cinebase.core.data.PreferredServer
import com.cinebase.core.data.QualityTier
import com.cinebase.core.data.SessionState
import com.cinebase.core.model.CatalogItem
import com.cinebase.core.model.CatalogRow
import com.cinebase.core.model.HomeResponse
import com.cinebase.mobile.ui.ErrorBox
import com.cinebase.mobile.ui.Loading
import com.cinebase.mobile.ui.MobileColors
import com.cinebase.mobile.ui.PosterGrid
import com.cinebase.mobile.ui.PosterRow
import com.cinebase.mobile.ui.friendly
import kotlinx.coroutines.CancellationException
import kotlinx.coroutines.FlowPreview
import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.flow.StateFlow
import kotlinx.coroutines.flow.asStateFlow
import kotlinx.coroutines.flow.collectLatest
import kotlinx.coroutines.flow.debounce
import kotlinx.coroutines.flow.distinctUntilChanged
import kotlinx.coroutines.flow.map
import kotlinx.coroutines.launch

// ---------------------------------------------------------------- HOME

class PhoneHomeViewModel(private val catalog: CatalogRepository) : ViewModel() {
    private val _home = MutableStateFlow<Loadable<HomeResponse>>(Loadable.loading())
    val home: StateFlow<Loadable<HomeResponse>> = _home.asStateFlow()
    private val _personal = MutableStateFlow<List<CatalogRow>>(emptyList())
    val personal: StateFlow<List<CatalogRow>> = _personal.asStateFlow()

    init { load() }

    fun load() {
        viewModelScope.launch { catalog.home().collect { _home.value = it } }
        refreshPersonal()
    }

    fun refreshPersonal() {
        viewModelScope.launch { runCatching { catalog.personalRows() }.onSuccess { _personal.value = it } }
    }
}

@Composable
fun HomeScreen(container: MobileContainer, onOpen: (CatalogItem) -> Unit) {
    val vm = viewModel { PhoneHomeViewModel(container.catalog) }
    val home by vm.home.collectAsStateWithLifecycle()
    val personal by vm.personal.collectAsStateWithLifecycle()
    LaunchedEffect(Unit) { vm.refreshPersonal() }

    val data = home.data
    when {
        data == null && home.loading -> Loading()
        data == null -> ErrorBox(home.error?.friendly() ?: "Nothing to show.", onRetry = vm::load)
        else -> {
            val rows = (personal + data.rows).filter { it.items.isNotEmpty() }
            LazyColumn(contentPadding = PaddingValues(vertical = 16.dp), verticalArrangement = Arrangement.spacedBy(20.dp)) {
                item(key = "brand") {
                    Text("CINEBASE", style = MaterialTheme.typography.titleLarge, color = MobileColors.Accent, modifier = Modifier.padding(horizontal = 16.dp))
                    if (home.error != null && home.fromCache) Text("Offline — showing saved rows", color = MobileColors.Muted, modifier = Modifier.padding(horizontal = 16.dp))
                }
                itemsIndexed(rows, key = { i, r -> "${r.name}#$i" }) { _, row -> PosterRow(row, onOpen) }
            }
        }
    }
}

// ---------------------------------------------------------------- SEARCH

@OptIn(FlowPreview::class)
class PhoneSearchViewModel(private val catalog: CatalogRepository) : ViewModel() {
    val query = MutableStateFlow("")
    private val _results = MutableStateFlow<Loadable<List<CatalogItem>>>(Loadable())
    val results: StateFlow<Loadable<List<CatalogItem>>> = _results.asStateFlow()

    init {
        viewModelScope.launch {
            query.map { it.trim() }.distinctUntilChanged().debounce(400).collectLatest { q ->
                if (q.length < 2) { _results.value = Loadable(); return@collectLatest }
                _results.value = Loadable.loading(_results.value.data)
                try {
                    val found = catalog.search(q).all
                    _results.value = Loadable(data = found)
                } catch (e: CancellationException) {
                    throw e
                } catch (e: Exception) {
                    _results.value = Loadable(data = _results.value.data, error = e)
                }
            }
        }
    }
}

@Composable
fun SearchScreen(container: MobileContainer, onOpen: (CatalogItem) -> Unit) {
    val vm = viewModel { PhoneSearchViewModel(container.catalog) }
    val q by vm.query.collectAsStateWithLifecycle()
    val results by vm.results.collectAsStateWithLifecycle()
    Column(Modifier.fillMaxSize()) {
        OutlinedTextField(
            value = q,
            onValueChange = { vm.query.value = it.take(200) },
            placeholder = { Text("Titles, people, genres…") },
            leadingIcon = { Icon(Icons.Default.Search, contentDescription = null) },
            singleLine = true,
            modifier = Modifier.fillMaxWidth().padding(16.dp),
        )
        val items = results.data
        when {
            items == null && results.loading -> Loading()
            items == null && results.error != null -> ErrorBox(results.error!!.friendly(), onRetry = null)
            items != null && items.isEmpty() -> Text("No results for “${q.trim()}”.", color = MobileColors.Muted, modifier = Modifier.padding(16.dp))
            items != null -> PosterGrid(items, onOpen)
        }
    }
}

// ---------------------------------------------------------------- MY LIST

@Composable
fun MyListScreen(container: MobileContainer, onOpen: (CatalogItem) -> Unit) {
    var state by remember { mutableStateOf<Loadable<List<CatalogItem>>>(Loadable.loading()) }
    var attempt by remember { mutableStateOf(0) }
    LaunchedEffect(attempt) {
        state = Loadable.loading(state.data)
        state = try {
            Loadable(data = container.library.watchlist())
        } catch (e: CancellationException) {
            throw e
        } catch (e: Exception) {
            Loadable(data = state.data, error = e)
        }
    }
    val items = state.data
    Column(Modifier.fillMaxSize()) {
        Text("My List", style = MaterialTheme.typography.headlineSmall, modifier = Modifier.padding(16.dp))
        when {
            items == null && state.loading -> Loading()
            items == null -> ErrorBox(state.error?.friendly() ?: "Couldn't load your list.", onRetry = { attempt++ })
            items.isEmpty() -> Text("Your list is empty. Add titles from their page to watch them later.", color = MobileColors.Muted, modifier = Modifier.padding(16.dp))
            else -> PosterGrid(items, onOpen)
        }
    }
}

// ---------------------------------------------------------------- SETTINGS

@Composable
fun SettingsScreen(container: MobileContainer, state: SessionState.Ready) {
    val server by container.prefs.preferredServer.collectAsStateWithLifecycle()
    val autoNext by container.prefs.autoNext.collectAsStateWithLifecycle()
    val quality by container.prefs.defaultQuality.collectAsStateWithLifecycle()
    var confirmSignOut by rememberSaveable { mutableStateOf(false) }
    val scope = rememberCoroutineScope()

    LazyColumn(Modifier.fillMaxSize()) {
        item {
            Text("Settings", style = MaterialTheme.typography.headlineSmall, modifier = Modifier.padding(16.dp))
            ListItem(
                headlineContent = { Text("Switch profile") },
                supportingContent = { Text("Watching as ${state.profile.name}${if (state.profile.isKids) " (Kids)" else ""}") },
                modifier = Modifier.clickable { container.session.showProfilePicker() },
            )
            ListItem(
                headlineContent = { Text("Default server") },
                supportingContent = { Text("Tried first when you press Play. Tap to change.") },
                trailingContent = { Text(server.label) },
                modifier = Modifier.clickable {
                    val all = PreferredServer.entries
                    container.prefs.setPreferredServer(all[(all.indexOf(server) + 1) % all.size])
                },
            )
            ListItem(
                headlineContent = { Text("Default resolution") },
                supportingContent = { Text("Videos start at this size, or the best below it. Tap to change.") },
                trailingContent = { Text(quality.label) },
                modifier = Modifier.clickable {
                    val all = QualityTier.entries
                    container.prefs.setDefaultQuality(all[(quality.ordinal + 1) % all.size])
                },
            )
            ListItem(
                headlineContent = { Text("Play next episode automatically") },
                trailingContent = { Switch(checked = autoNext, onCheckedChange = { container.prefs.setAutoNext(it) }) },
                modifier = Modifier.clickable { container.prefs.setAutoNext(!autoNext) },
            )
            // Kids profiles can't sign the phone out
            if (!state.profile.isKids) {
                ListItem(
                    headlineContent = { Text("Sign out") },
                    supportingContent = { Text("Signed in as ${state.user.name.ifBlank { state.user.username }}") },
                    modifier = Modifier.clickable { confirmSignOut = true },
                )
            }
            Row(Modifier.padding(16.dp)) {
                Text("Server: ${container.baseUrl} · Version ${BuildConfig.VERSION_NAME}", color = MobileColors.Muted, style = MaterialTheme.typography.labelSmall)
            }
        }
    }

    if (confirmSignOut) {
        AlertDialog(
            onDismissRequest = { confirmSignOut = false },
            title = { Text("Sign out of this phone?") },
            confirmButton = { TextButton(onClick = { confirmSignOut = false; scope.launch { container.session.signOut() } }) { Text("Sign out") } },
            dismissButton = { TextButton(onClick = { confirmSignOut = false }) { Text("Cancel") } },
        )
    }
}
