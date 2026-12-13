package com.cinebase.core.data

import com.cinebase.core.model.CatalogItem
import com.cinebase.core.model.MediaKey
import com.cinebase.core.model.Progress
import com.cinebase.core.network.CineApi
import com.cinebase.core.network.WatchlistRequest
import kotlinx.coroutines.CancellationException
import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.flow.StateFlow
import kotlinx.coroutines.flow.asStateFlow
import kotlinx.coroutines.flow.update

/**
 * The active profile's watchlist and resume points. Keys are [MediaKey]s computed the same way
 * as on the website (TitleDetail.watchlistKey / historyKey), so both stay in sync.
 */
class LibraryRepository(private val api: CineApi) {

    /** "series:1396"-style keys, seeded from /me/bootstrap and kept in sync optimistically. */
    private val _watchlistIds = MutableStateFlow<Set<String>>(emptySet())
    val watchlistIds: StateFlow<Set<String>> = _watchlistIds.asStateFlow()

    fun seed(ids: Collection<String>) { _watchlistIds.value = ids.toSet() }
    fun reset() { _watchlistIds.value = emptySet() }

    fun isSaved(key: MediaKey): Boolean = key.joined in _watchlistIds.value

    suspend fun watchlist(): List<CatalogItem> = api.watchlist().items.also { items ->
        _watchlistIds.value = items.mapNotNull { i -> val t = i.mediaType; val id = i.id; if (t != null && id != null) "$t:$id" else null }.toSet()
    }

    /** Optimistic toggle; rolls back if the server call fails. Returns the new saved state. */
    suspend fun toggle(key: MediaKey, href: String, title: String, posterUrl: String?, year: String?, rating: Double?): Boolean {
        val k = key.joined
        val wasSaved = k in _watchlistIds.value
        _watchlistIds.update { if (wasSaved) it - k else it + k }
        try {
            if (wasSaved) api.removeFromWatchlist(key.type, key.id)
            else api.addToWatchlist(WatchlistRequest(key.type, key.id, title, href, posterUrl, year, rating))
        } catch (e: Exception) {
            _watchlistIds.update { if (wasSaved) it + k else it - k }
            throw e
        }
        return !wasSaved
    }

    /** Saved resume point, or null if never watched / offline. */
    suspend fun progress(key: MediaKey): Progress? = try {
        api.progress(key.type, key.id).progress
    } catch (e: CancellationException) {
        throw e
    } catch (e: Exception) {
        null
    }
}
