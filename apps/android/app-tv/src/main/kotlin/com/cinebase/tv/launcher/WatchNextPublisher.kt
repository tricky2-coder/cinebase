package com.cinebase.tv.launcher

import android.content.Context
import android.net.Uri
import android.util.Log
import androidx.tvprovider.media.tv.TvContractCompat
import androidx.tvprovider.media.tv.WatchNextProgram
import com.cinebase.core.model.CatalogItem
import com.cinebase.core.model.TitleRef
import com.cinebase.core.model.TitleSource
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.sync.Mutex
import kotlinx.coroutines.sync.withLock
import kotlinx.coroutines.withContext

/**
 * cinebase://title/{source}/{id}: opens a title page (used by launcher cards). Plain strings, so
 * it is unit-testable without Android classes.
 */
object DeepLinks {
    private val PATTERN = Regex("""^cinebase://title/([a-z]+)/(\d+)/?$""")

    fun title(ref: TitleRef): String = "cinebase://title/${ref.source.path}/${ref.id}"

    fun parse(uri: String?): TitleRef? {
        val m = PATTERN.matchEntire(uri ?: return null) ?: return null
        val source = TitleSource.fromPath(m.groupValues[1]) ?: return null
        return TitleRef(source, m.groupValues[2])
    }
}

/**
 * Mirrors the active profile's Continue Watching into the Android TV / Google TV home screen
 * "Watch Next" row (plan.md Phase 4). Devices without the TV provider (phones) are skipped, and so
 * is Fire TV: Amazon ships the TvContract provider too, but its launcher never shows these cards
 * (it has its own integration that needs an Amazon partnership), so writing them is wasted work.
 *
 * Only this app's cards are touched (internal ids start with "cinebase:"). A card the user removed
 * from the row (browsable = false) is not put back.
 */
class WatchNextPublisher(context: Context, private val resolveUrl: (String?) -> String?) {
    private val app = context.applicationContext
    private val mutex = Mutex()

    // The provider must exist (the manifest declares <queries> for this authority: package
    // visibility, Android 11+) and the device must not be a Fire TV (see the class comment).
    private val supported: Boolean by lazy {
        runCatching {
            !app.packageManager.hasSystemFeature(FIRE_TV_FEATURE) &&
                app.packageManager.resolveContentProvider(TvContractCompat.AUTHORITY, 0) != null
        }.getOrDefault(false)
    }

    /** Replaces our cards with [continueWatching] (newest first). Never throws. */
    suspend fun sync(continueWatching: List<CatalogItem>) = withContext(Dispatchers.IO) {
        if (!supported) return@withContext
        mutex.withLock {
            runCatching { doSync(continueWatching) }.onFailure { Log.w(TAG, "Watch Next sync failed", it) }
        }
    }

    /** Sign-out: remove every card we published. */
    suspend fun clear() = sync(emptyList())

    private fun doSync(items: List<CatalogItem>) {
        val resolver = app.contentResolver
        val existing = HashMap<String, WatchNextProgram>()
        resolver.query(TvContractCompat.WatchNextPrograms.CONTENT_URI, WatchNextProgram.PROJECTION, null, null, null)?.use { cursor ->
            while (cursor.moveToNext()) {
                val program = WatchNextProgram.fromCursor(cursor)
                val key = program.internalProviderId
                if (key != null && key.startsWith(PREFIX)) existing[key] = program
            }
        }

        val wanted = items
            .filter { it.ref != null && (it.progressFraction ?: 0f) in 0.02f..0.95f }
            .take(MAX_CARDS)
            .associateBy { keyOf(it) }

        for ((key, program) in existing) {
            if (key !in wanted) resolver.delete(TvContractCompat.buildWatchNextProgramUri(program.id), null, null)
        }

        val now = System.currentTimeMillis()
        wanted.values.forEachIndexed { index, item ->
            val key = keyOf(item)
            val previous = existing[key]
            if (previous != null && !previous.isBrowsable) return@forEachIndexed
            val values = build(item, key, engagedAt = now - index * 1_000L).toContentValues()
            if (previous == null) resolver.insert(TvContractCompat.WatchNextPrograms.CONTENT_URI, values)
            else resolver.update(TvContractCompat.buildWatchNextProgramUri(previous.id), values, null, null)
        }
    }

    private fun build(item: CatalogItem, key: String, engagedAt: Long): WatchNextProgram {
        val ref = item.ref!!
        val isEpisode = item.episode != null
        val builder = WatchNextProgram.Builder()
            .setWatchNextType(TvContractCompat.WatchNextPrograms.WATCH_NEXT_TYPE_CONTINUE)
            .setLastEngagementTimeUtcMillis(engagedAt)
            .setType(if (isEpisode) TvContractCompat.PreviewProgramColumns.TYPE_TV_EPISODE else TvContractCompat.PreviewProgramColumns.TYPE_MOVIE)
            .setTitle(item.title)
            .setInternalProviderId(key)
            .setIntentUri(Uri.parse(DeepLinks.title(ref)))
            .setLastPlaybackPositionMillis(((item.progressSeconds ?: 0.0) * 1000).toLong().coerceIn(0, Int.MAX_VALUE.toLong()).toInt())
            .setDurationMillis(((item.durationSeconds ?: 0.0) * 1000).toLong().coerceIn(0, Int.MAX_VALUE.toLong()).toInt())
        item.episode?.let { builder.setEpisodeNumber(it) }
        // Anime "seasons" are 100-episode tabs, not real seasons
        if (item.type != "Anime") item.season?.let { builder.setSeasonNumber(it) }
        resolveUrl(item.posterUrl)?.let {
            builder.setPosterArtUri(Uri.parse(it)).setPosterArtAspectRatio(TvContractCompat.PreviewProgramColumns.ASPECT_RATIO_2_3)
        }
        return builder.build()
    }

    private fun keyOf(item: CatalogItem) = "$PREFIX${item.mediaType}:${item.id}"

    private companion object {
        const val TAG = "WatchNext"
        const val PREFIX = "cinebase:"
        const val MAX_CARDS = 10
        // Declared by every Fire TV device (Amazon's documented way to detect one)
        const val FIRE_TV_FEATURE = "amazon.hardware.fire_tv"
    }
}
