package com.cinebase.core.data

import com.cinebase.core.data.cache.PendingProgress
import com.cinebase.core.data.cache.PendingProgressDao
import com.cinebase.core.model.CineJson
import com.cinebase.core.model.MediaKey
import com.cinebase.core.model.Progress
import com.cinebase.core.network.ApiException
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
import java.util.concurrent.ConcurrentHashMap

/** A resume point saved on this device that the server hasn't confirmed yet. */
internal class LocalProgress(val progress: Progress, val recordedAt: Long)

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

    // Exit saves handed to saveNow but not in Room yet, so the screen the player returns to sees
    // them even if it asks before the write lands. Key: "profileId|type:id".
    private val unwritten = ConcurrentHashMap<String, PendingProgress>()

    suspend fun record(profileId: Int, request: HistoryRequest) {
        dao.put(newRow(profileId, request))
    }

    private fun newRow(profileId: Int, request: HistoryRequest) = PendingProgress(
        profileId = profileId,
        mediaKey = "${request.mediaType}:${request.mediaId}",
        json = CineJson.encodeToString(HistoryRequest.serializer(), request),
        updatedAt = System.currentTimeMillis(),
    )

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
            } catch (e: ApiException) {
                if (e.isPermanentRejection) {
                    // The server will never take this row (bad fields, title gone...): drop it, or it
                    // would block every newer row behind it forever
                    dao.deleteIfUnchanged(row.profileId, row.mediaKey, row.updatedAt)
                    continue
                }
                allSent = false
                break // server down, rate-limited or signed out: keep the rest for next time
            } catch (e: Exception) {
                allSent = false
                break // offline or server down: keep the rest for next time
            }
        }
        allSent
    }

    /** Record + flush that finishes even if the calling screen is closing (Back pressed mid-save). */
    fun saveNow(profileId: Int, request: HistoryRequest?): Job {
        val pendingRow = request?.let { newRow(profileId, it) }
        val memoryKey = "$profileId|${pendingRow?.mediaKey}"
        if (pendingRow != null) unwritten[memoryKey] = pendingRow
        return scope.launch {
            withContext(NonCancellable) {
                if (pendingRow != null) {
                    try {
                        dao.put(pendingRow)
                    } finally {
                        unwritten.remove(memoryKey, pendingRow)
                    }
                }
                val sent = runCatching { flush(profileId) }.getOrDefault(false)
                if (sent && request != null) _saved.tryEmit(profileId)
            }
        }
    }

    /**
     * This device's not-yet-confirmed resume point for [key], if any: the player's last save can
     * still be queued (or stuck offline) when the detail screen asks the server.
     */
    internal suspend fun pending(profileId: Int, key: MediaKey): LocalProgress? {
        val inMemory = unwritten["$profileId|${key.joined}"]
        val stored = dao.get(profileId, key.joined)
        val row = listOfNotNull(inMemory, stored).maxByOrNull { it.updatedAt } ?: return null
        val r = runCatching { CineJson.decodeFromString(HistoryRequest.serializer(), row.json) }.getOrNull() ?: return null
        return LocalProgress(
            Progress(
                season = r.season,
                episode = r.episode,
                progressSeconds = r.progressSeconds.toDouble(),
                durationSeconds = r.durationSeconds.toDouble(),
            ),
            row.updatedAt,
        )
    }

    fun flushInBackground(profileId: Int): Job = scope.launch { runCatching { flush(profileId) } }

    /** Sign-out: nothing pending may leak into the next account. */
    suspend fun clear() {
        unwritten.clear()
        dao.clear()
    }
}

/**
 * A 4xx the server will give this row every time (400 bad fields, 404, 422...). Not: 401 (token),
 * 408 / 429 (try later) and 409 profile_required (the token has no profile yet; the row is fine).
 */
private val ApiException.isPermanentRejection: Boolean
    get() = status in 400..499 && status != 401 && status != 408 && status != 429 && code != "profile_required"
