package com.cinebase.core.presentation

import androidx.lifecycle.ViewModel
import androidx.lifecycle.viewModelScope
import com.cinebase.core.data.CatalogRepository
import com.cinebase.core.data.LibraryRepository
import com.cinebase.core.data.Loadable
import com.cinebase.core.model.Episode
import com.cinebase.core.model.Progress
import com.cinebase.core.model.TitleDetail
import com.cinebase.core.model.TitleRef
import kotlinx.coroutines.CancellationException
import kotlinx.coroutines.Job
import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.flow.SharingStarted
import kotlinx.coroutines.flow.StateFlow
import kotlinx.coroutines.flow.asStateFlow
import kotlinx.coroutines.flow.combine
import kotlinx.coroutines.flow.stateIn
import kotlinx.coroutines.launch

class DetailViewModel(
    private val catalog: CatalogRepository,
    private val library: LibraryRepository,
    val ref: TitleRef,
) : ViewModel() {

    private val _detail = MutableStateFlow(Loadable(data = catalog.cachedTitle(ref), loading = true))
    val detail: StateFlow<Loadable<TitleDetail>> = _detail.asStateFlow()

    /** Selected season tab (TMDB season number, or 1-based 100-episode chunk for anime). */
    private val _season = MutableStateFlow<Int?>(null)
    val season: StateFlow<Int?> = _season.asStateFlow()

    private val _episodes = MutableStateFlow<Loadable<List<Episode>>>(Loadable())
    val episodes: StateFlow<Loadable<List<Episode>>> = _episodes.asStateFlow()

    private val _progress = MutableStateFlow<Progress?>(null)
    val progress: StateFlow<Progress?> = _progress.asStateFlow()

    // The watchlist key needs the loaded detail (it mirrors the website's key rules)
    val inWatchlist: StateFlow<Boolean> = combine(library.watchlistIds, _detail) { ids, d ->
        d.data?.watchlistKey()?.let { it.joined in ids } ?: false
    }.stateIn(viewModelScope, SharingStarted.WhileSubscribed(5_000), false)

    private val _message = MutableStateFlow<String?>(null)
    val message: StateFlow<String?> = _message.asStateFlow()

    private var episodesJob: Job? = null

    init { load() }

    fun load() {
        viewModelScope.launch {
            _detail.value = _detail.value.copy(loading = true, error = null)
            try {
                val d = catalog.title(ref)
                _detail.value = Loadable(data = d)
                refreshProgress(d)
                onDetailLoaded(d)
            } catch (e: CancellationException) {
                throw e
            } catch (e: Exception) {
                _detail.value = _detail.value.copy(loading = false, error = e)
            }
        }
    }

    private suspend fun refreshProgress(d: TitleDetail) {
        _progress.value = d.historyKey()?.let { library.progress(it) }
    }

    /** Called when the screen is shown again (e.g. back from the player) to update the Resume button. */
    fun onResume() {
        val d = _detail.value.data ?: return
        viewModelScope.launch { refreshProgress(d) }
    }

    private suspend fun onDetailLoaded(d: TitleDetail) {
        val seasons = d.seasons ?: return
        if (_season.value != null) return
        // Open on the season being watched, else the first one
        val p = _progress.value
        val watching = p?.season?.let { s -> seasons.firstOrNull { it.n == s }?.n }
        val animeChunk = if (d.item.anilistId != null) p?.episode?.let { ep -> seasons.firstOrNull { s -> ep >= (s.start ?: 1) && ep < (s.start ?: 1) + (s.episodes ?: 0) }?.n } else null
        selectSeason(animeChunk ?: watching ?: seasons.first().n)
    }

    fun selectSeason(n: Int) {
        val d = _detail.value.data ?: return
        if (_season.value == n && _episodes.value.data != null) return
        _season.value = n
        episodesJob?.cancel()
        // The server already sent the first anime chunk with the title
        if (n == 1 && !d.initialEpisodes.isNullOrEmpty()) {
            _episodes.value = Loadable(data = d.initialEpisodes)
            return
        }
        _episodes.value = Loadable.loading()
        episodesJob = viewModelScope.launch {
            _episodes.value = try {
                Loadable(data = catalog.episodes(ref, d, n))
            } catch (e: CancellationException) {
                throw e
            } catch (e: Exception) {
                Loadable(error = e)
            }
        }
    }

    fun toggleWatchlist() {
        val d = _detail.value.data ?: return
        val key = d.watchlistKey() ?: return
        val item = d.item
        viewModelScope.launch {
            try {
                val saved = library.toggle(key, ref.href, item.title, item.posterUrl, item.releaseYear, item.rating)
                _message.value = if (saved) "Added to My List" else "Removed from My List"
            } catch (e: CancellationException) {
                throw e
            } catch (e: Exception) {
                _message.value = "Couldn't update My List. Try again."
            }
        }
    }

    fun clearMessage() { _message.value = null }
}
