package com.cinebase.mobile.title

import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.setValue
import androidx.lifecycle.ViewModel
import androidx.lifecycle.viewModelScope
import com.cinebase.core.data.Loadable
import com.cinebase.core.model.CatalogItem
import com.cinebase.core.model.Episode
import com.cinebase.core.model.TitleRef
import com.cinebase.mobile.MobileContainer
import com.cinebase.mobile.mediaKey
import kotlinx.coroutines.CancellationException
import kotlinx.coroutines.Job
import kotlinx.coroutines.launch
import kotlinx.coroutines.withTimeoutOrNull

class TitleModel(private val container: MobileContainer, private val ref: TitleRef) : ViewModel() {
    var page by mutableStateOf(Loadable<TitlePage>(loading = true)); private set
    var progress by mutableStateOf<TitleState.Place?>(null); private set
    var season by mutableStateOf<Int?>(null); private set
    var episodes by mutableStateOf(Loadable<List<Episode>>(loading = true)); private set
    var newestFirst by mutableStateOf(false)

    /** The title as a card: for My List, lists and sharing. */
    var card by mutableStateOf(CatalogItem(id = ref.id, href = ref.href)); private set

    /** Chosen by hand: do not jump back to where the viewer left off. */
    private var picked = false
    private var shownBefore = false
    private var pageJob: Job? = null
    private var stateJob: Job? = null
    private var episodesJob: Job? = null

    init {
        load()
        viewModelScope.launch { container.progress.saved.collect { loadState() } }
    }

    fun load() {
        if (pageJob?.isActive == true) return
        page = page.copy(loading = true, error = null)
        val state = loadState()
        pageJob = viewModelScope.launch {
            try {
                val p = container.api.titlePage(ref)
                val i = p.item
                card = CatalogItem(
                    id = ref.id, title = i.title, type = i.type, href = ref.href, anilistId = i.anilistId, tmdbId = i.tmdbId, posterUrl = i.posterUrl, backdropUrl = i.backdropUrl,
                    releaseYear = i.releaseYear, rating = i.rating, genre = i.genre, synopsis = i.synopsis, logoUrl = i.logoUrl, posterLarge = i.posterLarge,
                )
                // Both answers together, so the button does not change from Play to Resume under a thumb
                withTimeoutOrNull(700) { state.join() }
                page = Loadable(data = p)
                follow(p)
            } catch (e: CancellationException) {
                throw e
            } catch (e: Exception) {
                page = page.copy(loading = false, error = e)
            }
        }
    }

    /** Back from the player or another page. The first time the page is still loading. */
    fun shown() {
        if (shownBefore) loadState()
        shownBefore = true
    }

    private fun loadState(): Job {
        stateJob?.cancel()
        return viewModelScope.launch {
            val before = container.library.watchlistIds.value
            try {
                val s = container.api.titleState(ref)
                progress = s.progress
                page.data?.let(::follow)
                pageJob?.join()
                // Saved or removed on the website since the app started. A tap in the meantime wins.
                val key = card.mediaKey?.joined ?: return@launch
                if (page.data != null && container.library.watchlistIds.value == before && s.saved != (key in before)) container.library.seed(if (s.saved) before + key else before - key)
            } catch (e: CancellationException) {
                throw e
            } catch (_: Exception) {
                // Play still works; the player finds its own place
            }
        }.also { stateJob = it }
    }

    private fun follow(p: TitlePage) {
        if (picked && season != null) return
        val s = seasonFor(p, progress) ?: return
        if (s != season) open(p, s)
    }

    fun pick(n: Int) {
        picked = true
        if (n != season) page.data?.let { open(it, n) }
    }

    fun retryEpisodes() { val p = page.data; val s = season; if (p != null && s != null) open(p, s) }

    private fun open(p: TitlePage, n: Int) {
        season = n
        episodesJob?.cancel()
        val first = p.initialEpisodes
        val from = p.episodesFrom
        val known = p.seasonList.firstOrNull { it.n == n }
        when {
            n == p.seasonList.first().n && !first.isNullOrEmpty() -> episodes = Loadable(data = first.distinctBy { it.n })
            from == null -> episodes = Loadable(data = numbered(known))
            else -> {
                episodes = Loadable.loading()
                episodesJob = viewModelScope.launch {
                    episodes = try {
                        Loadable(data = container.api.episodesOf(from, n).distinctBy { it.n }.ifEmpty { numbered(known) })
                    } catch (e: CancellationException) {
                        throw e
                    } catch (e: Exception) {
                        Loadable(error = e)
                    }
                }
            }
        }
    }
}
