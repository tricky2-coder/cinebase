package com.cinebase.core.data

import android.util.LruCache
import com.cinebase.core.data.cache.Snapshot
import com.cinebase.core.data.cache.SnapshotDao
import com.cinebase.core.model.CatalogRow
import com.cinebase.core.model.CineJson
import com.cinebase.core.model.DiscoverResponse
import com.cinebase.core.model.Episode
import com.cinebase.core.model.HomeResponse
import com.cinebase.core.model.SearchResponse
import com.cinebase.core.model.TitleDetail
import com.cinebase.core.model.TitleRef
import com.cinebase.core.network.CineApi
import kotlinx.coroutines.flow.Flow
import kotlinx.coroutines.flow.flow

class CatalogRepository(
    private val api: CineApi,
    private val cache: SnapshotDao,
) {
    /** Small in-memory cache so Back -> reopen and focus pre-warming don't refetch. */
    private val titles = LruCache<String, TitleDetail>(40)

    /** Cached home first (instant cold start), then the network copy. */
    fun home(): Flow<Loadable<HomeResponse>> = flow {
        val cached = cache.get(HOME_KEY)?.let { runCatching { CineJson.decodeFromString(HomeResponse.serializer(), it.json) }.getOrNull() }
        emit(Loadable(data = cached, loading = true, fromCache = cached != null))
        try {
            val (fresh, raw) = api.home()
            cache.put(Snapshot(HOME_KEY, raw, System.currentTimeMillis()))
            emit(Loadable(data = fresh))
        } catch (e: Exception) {
            emit(Loadable(data = cached, error = e, fromCache = cached != null))
        }
    }

    /** Continue Watching + My Watchlist rows for the active profile (never cached across profiles). */
    suspend fun personalRows(): List<CatalogRow> = api.personalRows().rows

    suspend fun discover(type: String, genre: String?, sort: String?, page: Int): DiscoverResponse =
        api.discover(type, genre, sort, page)

    suspend fun search(q: String, page: Int = 1): SearchResponse = api.search(q, page)

    fun cachedTitle(ref: TitleRef): TitleDetail? = titles.get(ref.key)

    suspend fun title(ref: TitleRef): TitleDetail = api.title(ref).also { titles.put(ref.key, it) }

    /** Best-effort warm-up while the user rests on a card. */
    suspend fun prefetchTitle(ref: TitleRef) {
        if (titles.get(ref.key) == null) runCatching { title(ref) }
    }

    /**
     * Episodes for one season tab. TMDB series use the season number; anime use 100-episode
     * chunks where the "season" is the chunk index (matching the web player).
     */
    suspend fun episodes(ref: TitleRef, detail: TitleDetail, season: Int): List<Episode> = when {
        detail.item.anilistId != null -> api.animeEpisodes(detail.item.anilistId!!, season)
        detail.item.tmdbId != null -> api.seasonEpisodes(detail.item.tmdbId!!, season)
        else -> emptyList()
    }

    private companion object {
        const val HOME_KEY = "home"
    }
}
