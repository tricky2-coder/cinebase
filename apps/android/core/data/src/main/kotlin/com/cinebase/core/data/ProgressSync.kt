package com.cinebase.core.data

import com.cinebase.core.data.cache.PendingProgress
import com.cinebase.core.data.cache.PendingProgressDao
import com.cinebase.core.model.CineJson
import com.cinebase.core.network.CineApi
import com.cinebase.core.network.HistoryRequest
import kotlinx.coroutines.CancellationException
import kotlinx.coroutines.CoroutineScope
import kotlinx.coroutines.Job
import kotlinx.coroutines.NonCancellable
import kotlinx.coroutines.flow.MutableSharedFlow
import kotlinx.coroutines.flow.SharedFlow
import kotlinx.coroutines.flow.asSharedFlow
import kotlinx.coroutines.launch
import kotlinx.coroutines.sync.Mutex
import kotlinx.coroutines.sync.withLock
import kotlinx.coroutines.withContext

/**
 * Resume-point syncing (plan.md §3.3 "Reliable Progress Sync"):
 *  - the player calls [record] every ~5 s: the position is written to Room, so a crash, a
 *    power cut or a dropped Wi-Fi never loses more than a few seconds;
 *  - [flush] posts pending rows to /api/v1/history (player: every 15 s, on pause, on episode
 *    change and on exit; app: on launch / profile pick).
 * [scope] must outlive screens (the app container's scope), so "on exit" saves still finish.
 */
class ProgressSync(
    private val api: CineApi,
    private val dao: PendingProgressDao,
    private val scope: CoroutineScope,
) {
    private val mutex = Mutex()

    private val _saved = MutableSharedFlow<Int>(extraBufferCapacity = 4)

    /**
     * Emits the profile id after a pause / exit / episode-change save reached the server, so the
     * app can refresh Continue Watching (home row, launcher Watch Next row).
     */
    val saved: SharedFlow<Int> = _saved.asSharedFlow()

    suspend fun record(profileId: Int, request: HistoryRequest) {
        dao.put(
            PendingProgress(
                profileId = profileId,
                mediaKey = "${request.mediaType}:${request.mediaId}",
                json = CineJson.encodeToString(HistoryRequest.serializer(), request),
                updatedAt = System.currentTimeMillis(),
            )
        )
    }

    /** Sends pending rows for [profileId]. Returns false if any row is still pending (offline). */
    suspend fun flush(profileId: Int): Boolean = mutex.withLock {
        var allSent = true
        for (row in dao.forProfile(profileId)) {
            val request = runCatching { CineJson.decodeFromString(HistoryRequest.serializer(), row.json) }.getOrNull()
            if (request == null) {
                dao.deleteIfUnchanged(row.profileId, row.mediaKey, row.updatedAt) // unreadable: drop it
                continue
            }
            try {
                api.saveProgress(request)
                dao.deleteIfUnchanged(row.profileId, row.mediaKey, row.updatedAt)
            } catch (e: CancellationException) {
                throw e
            } catch (e: Exception) {
                allSent = false
                break // offline or server down: keep the rest for next time
            }
        }
        allSent
    }

    /** Record + flush that finishes even if the calling screen is closing (Back pressed mid-save). */
    fun saveNow(profileId: Int, request: HistoryRequest?): Job = scope.launch {
        withContext(NonCancellable) {
            if (request != null) record(profileId, request)
            val sent = runCatching { flush(profileId) }.getOrDefault(false)
            if (sent && request != null) _saved.tryEmit(profileId)
        }
    }

    fun flushInBackground(profileId: Int): Job = scope.launch { runCatching { flush(profileId) } }

    /** Sign-out: nothing pending may leak into the next account. */
    suspend fun clear() = dao.clear()
}
