package com.cinebase.feature.home

import androidx.lifecycle.ViewModel
import androidx.lifecycle.viewModelScope
import com.cinebase.core.data.CatalogRepository
import com.cinebase.core.data.Loadable
import com.cinebase.core.model.CatalogItem
import com.cinebase.core.model.CatalogRow
import com.cinebase.core.model.HomeResponse
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.FlowPreview
import kotlinx.coroutines.Job
import kotlinx.coroutines.delay
import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.flow.SharingStarted
import kotlinx.coroutines.flow.StateFlow
import kotlinx.coroutines.flow.asStateFlow
import kotlinx.coroutines.flow.combine
import kotlinx.coroutines.flow.debounce
import kotlinx.coroutines.flow.stateIn
import kotlinx.coroutines.launch

@OptIn(FlowPreview::class)
class HomeViewModel(private val catalog: CatalogRepository) : ViewModel() {

    private val _home = MutableStateFlow<Loadable<HomeResponse>>(Loadable.loading())
    val home: StateFlow<Loadable<HomeResponse>> = _home.asStateFlow()

    private val _personal = MutableStateFlow<List<CatalogRow>>(emptyList())
    val personal: StateFlow<List<CatalogRow>> = _personal.asStateFlow()

    private val focused = MutableStateFlow<CatalogItem?>(null)

    /**
     * Hero follows the focused card, but only once focus rests for 250 ms: scrolling fast across
     * a row doesn't decode a backdrop per card.
     */
    val hero: StateFlow<CatalogItem?> = combine(focused.debounce(250), _home) { f, h ->
        f ?: h.data?.hero?.firstOrNull()
    }.stateIn(viewModelScope, SharingStarted.WhileSubscribed(5_000), null)

    /** Card to re-focus after Back from a detail page. */
    var restoreKey: String? = null
        private set

    private var prefetchJob: Job? = null

    init { load() }

    fun load() {
        viewModelScope.launch(Dispatchers.IO) { catalog.home().collect { _home.value = it } }
        refreshPersonal()
    }

    /** Continue Watching / My Watchlist change after playback or list edits: refresh on every visit. */
    fun refreshPersonal() {
        viewModelScope.launch(Dispatchers.IO) { runCatching { catalog.personalRows() }.onSuccess { _personal.value = it } }
    }

    fun onFocused(item: CatalogItem) {
        focused.value = item
        // Dwelling on a card warms its detail page so opening it is instant
        prefetchJob?.cancel()
        prefetchJob = viewModelScope.launch(Dispatchers.IO) {
            delay(600)
            val ref = item.ref ?: return@launch
            catalog.prefetchTitle(ref)
            // History cards can lack the artwork and metadata used by the focused preview.
            val detail = catalog.cachedTitle(ref)?.item ?: return@launch
            focused.compareAndSet(item, item.copy(
                backdropUrl = item.backdropUrl ?: detail.backdropUrl,
                releaseYear = item.releaseYear ?: detail.releaseYear,
                rating = item.rating ?: detail.rating,
            ))
        }
    }

    fun onOpened(item: CatalogItem) { restoreKey = item.key }
    fun onRestored() { restoreKey = null }
}
