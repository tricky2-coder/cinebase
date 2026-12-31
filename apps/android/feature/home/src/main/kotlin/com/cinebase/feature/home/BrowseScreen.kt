package com.cinebase.feature.home

import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.withContext
import androidx.compose.foundation.background
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.PaddingValues
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.lazy.LazyRow
import androidx.compose.foundation.lazy.grid.rememberLazyGridState
import androidx.compose.foundation.lazy.items
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.getValue
import androidx.compose.runtime.snapshotFlow
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.focus.FocusDirection
import androidx.compose.ui.focus.focusRestorer
import androidx.compose.ui.platform.LocalFocusManager
import androidx.compose.ui.unit.dp
import androidx.lifecycle.ViewModel
import androidx.lifecycle.compose.collectAsStateWithLifecycle
import androidx.lifecycle.viewModelScope
import androidx.lifecycle.viewmodel.compose.viewModel
import androidx.tv.material3.Button
import androidx.tv.material3.FilterChip
import androidx.tv.material3.MaterialTheme
import androidx.tv.material3.Text
import com.cinebase.core.data.CatalogRepository
import com.cinebase.core.model.CatalogItem
import com.cinebase.core.model.Genre
import com.cinebase.core.ui.CineColors
import com.cinebase.core.ui.CatalogGrid
import com.cinebase.core.ui.ErrorView
import com.cinebase.core.ui.LoadingView
import com.cinebase.core.ui.userMessage
import kotlinx.coroutines.Job
import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.flow.StateFlow
import kotlinx.coroutines.flow.asStateFlow
import kotlinx.coroutines.flow.distinctUntilChanged
import kotlinx.coroutines.launch

/** Which /api/v1/discover?type= a rail tab shows. */
enum class BrowseKind(val apiType: String, val title: String) {
    MOVIES("movie", "Movies"), SERIES("tv", "TV Shows"), ANIME("anime", "Anime")
}

data class BrowseUiState(
    val items: List<CatalogItem> = emptyList(),
    val genres: List<Genre> = emptyList(),
    val genre: String? = null,
    val page: Int = 0,
    val pages: Int = 1,
    val loading: Boolean = false,
    val error: Throwable? = null,
)

class BrowseViewModel(private val catalog: CatalogRepository, private val kind: BrowseKind) : ViewModel() {
    private val _state = MutableStateFlow(BrowseUiState())
    val state: StateFlow<BrowseUiState> = _state.asStateFlow()
    private var job: Job? = null

    init { loadMore() }

    fun selectGenre(id: String?) {
        if (id == _state.value.genre) return
        job?.cancel()
        _state.value = BrowseUiState(genres = _state.value.genres, genre = id)
        loadMore()
    }

    fun loadMore() {
        val s = _state.value
        if (s.loading || (s.page >= s.pages && s.page > 0)) return
        _state.value = s.copy(loading = true, error = null)
        job = viewModelScope.launch {
            try {
                val r = withContext(Dispatchers.IO) { catalog.discover(kind.apiType, s.genre, sort = null, page = s.page + 1) }
                val cur = _state.value
                _state.value = cur.copy(
                    items = (cur.items + r.items).distinctBy { it.key },
                    genres = r.genres.ifEmpty { cur.genres },
                    page = r.page ?: (s.page + 1),
                    pages = r.pages ?: 1,
                    loading = false,
                )
            } catch (e: kotlinx.coroutines.CancellationException) {
                throw e
            } catch (e: Exception) {
                _state.value = _state.value.copy(loading = false, error = e)
            }
        }
    }
}

@Composable
fun BrowseScreen(catalog: CatalogRepository, kind: BrowseKind, onOpen: (CatalogItem) -> Unit) {
    val vm = viewModel(key = "browse-${kind.name}") { BrowseViewModel(catalog, kind) }
    val state by vm.state.collectAsStateWithLifecycle()
    val grid = rememberLazyGridState()

    // Infinite scroll: fetch the next page when the last rows come into view
    LaunchedEffect(grid) {
        snapshotFlow { grid.layoutInfo.visibleItemsInfo.lastOrNull()?.index ?: 0 }
            .distinctUntilChanged()
            .collect { last -> if (last >= grid.layoutInfo.totalItemsCount - 12) vm.loadMore() }
    }

    Column(Modifier.fillMaxSize().background(CineColors.Background).padding(top = 16.dp)) {
        Text(kind.title, style = MaterialTheme.typography.headlineMedium, modifier = Modifier.padding(start = 48.dp))
        if (state.genres.isNotEmpty()) {
            LazyRow(
                contentPadding = PaddingValues(horizontal = 48.dp, vertical = 16.dp),
                horizontalArrangement = Arrangement.spacedBy(8.dp),
                modifier = Modifier.focusRestorer(),
            ) {
                item { FilterChip(selected = state.genre == null, onClick = { vm.selectGenre(null) }) { Text("All") } }
                items(state.genres, key = { it.id ?: it.name }) { g ->
                    FilterChip(selected = state.genre == g.id, onClick = { vm.selectGenre(g.id) }) { Text(g.name) }
                }
            }
        }
        val error = state.error
        // A later page failed: say so under the grid, with a Retry (it used to just stop)
        val retryFooter: @Composable () -> Unit = {
            error?.let { NextPageError(it.userMessage(), onRetry = vm::loadMore) }
        }
        when {
            state.items.isEmpty() && state.loading -> LoadingView()
            state.items.isEmpty() && error != null -> ErrorView(error.userMessage(), onRetry = vm::loadMore)
            else -> CatalogGrid(state.items, onOpen, gridState = grid, footer = if (error != null) retryFooter else null)
        }
    }
}

@Composable
private fun NextPageError(message: String, onRetry: () -> Unit) {
    val focusManager = LocalFocusManager.current
    Row(
        Modifier.fillMaxWidth().padding(vertical = 8.dp),
        horizontalArrangement = Arrangement.spacedBy(16.dp, Alignment.CenterHorizontally),
        verticalAlignment = Alignment.CenterVertically,
    ) {
        Text("Couldn't load more. $message", color = CineColors.Muted)
        Button(onClick = {
            // This footer disappears while the page loads: put focus back on the grid first
            focusManager.moveFocus(FocusDirection.Up)
            onRetry()
        }) { Text("Retry") }
    }
}
