package com.cinebase.core.presentation

import android.app.Application
import android.os.SystemClock
import androidx.lifecycle.AndroidViewModel
import androidx.lifecycle.viewModelScope
import androidx.media3.common.C
import androidx.media3.common.PlaybackException
import androidx.media3.common.Player
import androidx.media3.common.TrackSelectionOverride
import androidx.media3.common.Tracks
import androidx.media3.exoplayer.ExoPlayer
import com.cinebase.core.data.AppPreferences
import com.cinebase.core.data.ProgressSync
import com.cinebase.core.model.PlayRequest
import com.cinebase.core.model.PlayerOption
import com.cinebase.core.network.ApiClient
import com.cinebase.core.network.CineApi
import com.cinebase.core.network.HistoryRequest
import com.cinebase.core.player.CinePlayer
import com.cinebase.core.player.DirectStreamResolver
import com.cinebase.core.player.EmbedUrls
import com.cinebase.core.player.EpisodeNavigator
import com.cinebase.core.player.EpisodeRef
import com.cinebase.core.player.PlaybackSource
import com.cinebase.core.player.PlaybackSources
import com.cinebase.core.player.ResolvedStream
import com.cinebase.core.player.UserAgents
import kotlinx.coroutines.CancellationException
import kotlinx.coroutines.Job
import kotlinx.coroutines.delay
import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.flow.StateFlow
import kotlinx.coroutines.flow.asStateFlow
import kotlinx.coroutines.flow.update
import kotlinx.coroutines.isActive
import kotlinx.coroutines.launch
import java.util.Locale

/** What the player screen needs from the app. */
class PlayerDeps(
    val api: CineApi,
    val apiClient: ApiClient,
    val progress: ProgressSync,
    val prefs: AppPreferences,
    val profileId: Int,
)

/** Where playback currently stands. */
sealed interface Stage {
    /** Asking the /api/v1/streams endpoints for a direct stream. */
    data class Loading(val message: String) : Stage

    /** Stage A: the hidden WebView is looking for the embed's stream (≤ 8 s). */
    data class Sniffing(val attempt: Int, val url: String, val sourceLabel: String, val referer: String? = null) : Stage

    /** ExoPlayer is playing (direct or sniffed stream). */
    data object Native : Stage

    /** Stage B: the embed page in the ad-shielded WebView. */
    data class Web(val attempt: Int, val url: String, val referer: String? = null) : Stage

    data class Failed(val message: String) : Stage
}

data class TrackOption(val id: String, val label: String, val selected: Boolean)

data class PlayerUiState(
    val stage: Stage,
    val title: String,
    val episodeLabel: String?,
    val sources: List<PlaybackSource>,
    val current: PlaybackSource? = null,
    val isPlaying: Boolean = false,
    /** Playing or about to (still buffering): what the play/pause button shows and toggles. */
    val playWhenReady: Boolean = false,
    val buffering: Boolean = false,
    val positionMs: Long = 0,
    val durationMs: Long = 0,
    val speed: Float = 1f,
    val textTracks: List<TrackOption> = emptyList(),
    val audioTracks: List<TrackOption> = emptyList(),
    val next: EpisodeRef? = null,
    val nextLabel: String? = null,
    /** "Next episode" card is showing. */
    val nextOffered: Boolean = false,
    /** Seconds left before the next episode starts by itself (null = waits for the user). */
    val countdown: Int? = null,
    /** Movie / last episode ended: the screen should close. */
    val finished: Boolean = false,
)

/**
 * Hybrid playback (plan.md §3.3):
 *  - Embed servers: Stage A sniffs the stream into ExoPlayer; if nothing is found within 8 s, or
 *    ExoPlayer later fails on it, Stage B shows the embed page in the ad-shielded WebView.
 *  - Direct servers: the /api/v1/streams endpoints candidates are tried in order in ExoPlayer.
 *  - A server that can't play at all hands over to the next untried server automatically.
 *  - Progress: written locally every 5 s, sent every 15 s, on pause, on episode change and on exit.
 *  - Auto-next: next episode pre-resolved at 85 % (or 90 s left), "Next episode in Ns" card in
 *    the last 10 s, started automatically at the end when Settings > auto-next is on.
 */
class PlayerViewModel(
    app: Application,
    private val deps: PlayerDeps,
    private val request: PlayRequest,
) : AndroidViewModel(app) {

    private val detail = request.detail
    private val cine = CinePlayer(app, deps.apiClient.mediaHttpClient)
    val exoPlayer: ExoPlayer get() = cine.exoPlayer

    private val resolver = DirectStreamResolver(deps.api, deps.apiClient, UserAgents.browser(app))
    private val historyKey = detail.historyKey()
    private val sources = PlaybackSources.forTitle(detail, deps.prefs.preferredServerKey.value)
    private val serverOrigin: String = deps.apiClient.baseUrl.let { u ->
        val defaultPort = (u.scheme == "https" && u.port == 443) || (u.scheme == "http" && u.port == 80)
        if (defaultPort) "${u.scheme}://${u.host}/" else "${u.scheme}://${u.host}:${u.port}/"
    }

    private var season: Int? = request.season
    private var episode: Int? = request.episode
    private var startPositionMs: Long = ((request.resumeSeconds ?: 0.0) * 1000).toLong().coerceAtLeast(0)

    private var attempt = 0
    private var current: PlaybackSource? = null
    private val tried = mutableSetOf<String>()
    private var candidates = ArrayDeque<ResolvedStream>()
    private var nativeFromEmbed: PlaybackSource.Embed? = null

    private var webPositionMs = 0L
    private var webDurationMs = 0L
    private var lastRecordAt = 0L
    private var lastFlushAt = SystemClock.elapsedRealtime()

    private var nextDismissed = false
    private var endedHandled = false
    private var directJob: Job? = null
    private var prefetchJob: Job? = null
    private var prefetched: Pair<EpisodeRef, List<ResolvedStream>>? = null
    private var countdownJob: Job? = null
    private var subtitleLabel: String? = null
    private var restoreSubtitle = false

    private val _state = MutableStateFlow(
        PlayerUiState(
            stage = Stage.Loading("Loading…"),
            title = detail.item.title,
            episodeLabel = EpisodeNavigator.label(detail, season, episode),
            sources = sources,
        ).withNext()
    )
    val state: StateFlow<PlayerUiState> = _state.asStateFlow()

    private val listener = object : Player.Listener {
        override fun onIsPlayingChanged(isPlaying: Boolean) {
            _state.update { it.copy(isPlaying = isPlaying) }
        }

        override fun onPlayWhenReadyChanged(playWhenReady: Boolean, reason: Int) {
            _state.update { it.copy(playWhenReady = playWhenReady) }
            if (!playWhenReady) saveNow() // paused
        }

        override fun onPlaybackStateChanged(playbackState: Int) {
            _state.update { it.copy(buffering = playbackState == Player.STATE_BUFFERING) }
            if (playbackState == Player.STATE_ENDED) onEnded()
        }

        override fun onPlayerError(error: PlaybackException) = onNativeError()

        override fun onTracksChanged(tracks: Tracks) = publishTracks(tracks)
    }

    init {
        exoPlayer.addListener(listener)
        start(sources.firstOrNull(), startPositionMs)
        viewModelScope.launch {
            while (isActive) {
                delay(500)
                tick()
            }
        }
    }

    // ------------------------------------------------------------ starting / switching

    private fun embedReferer(option: PlayerOption): String? =
        if (option.key.equals(PlaybackSources.SERVER_1, ignoreCase = true)) serverOrigin else null

    private fun embedAudio(source: PlaybackSource.Embed): String? =
        if (detail.isAnime && source.option.key.equals(PlaybackSources.SERVER_1, ignoreCase = true)) {
            if (source.audio == PlaybackSource.AUDIO_DUB) "en" else "ja"
        } else {
            null
        }

    private suspend fun resolveDirect(source: PlaybackSource.Direct, all: Boolean): List<ResolvedStream> = try {
        resolver.resolve(detail, source, season, episode, all = all)
    } catch (e: CancellationException) {
        throw e
    } catch (e: Exception) {
        emptyList()
    }

    private fun start(source: PlaybackSource?, positionMs: Long, forceAll: Boolean = false) {
        countdownJob?.cancel()
        directJob?.cancel()
        directJob = null
        endedHandled = false
        if (source == null) return fail("No server can play this title.")
        if (source != current) {
            prefetchJob?.cancel()
            prefetchJob = null
            prefetched = null
        }
        current = source
        tried += source.id
        startPositionMs = positionMs.coerceAtLeast(0)
        nativeFromEmbed = null
        candidates.clear()
        attempt++
        cine.stop()
        _state.update { it.copy(current = source, nextOffered = false, countdown = null, isPlaying = false) }

        when (source) {
            is PlaybackSource.Embed -> {
                val url = EmbedUrls.build(source.option, season, episode, startPositionMs / 1000, forWebView = false, audio = embedAudio(source))
                    ?: return fallbackToNext("${source.label} can't play this title.")
                _state.update { it.copy(stage = Stage.Sniffing(attempt, url, source.label, referer = embedReferer(source.option))) }
            }
            is PlaybackSource.Direct -> {
                val myAttempt = attempt
                directJob = viewModelScope.launch {
                    val streams = if (forceAll && !detail.isAnime) {
                        _state.update { it.copy(stage = Stage.Loading("Searching all servers…")) }
                        resolveDirect(source, all = true)
                    } else {
                        _state.update { it.copy(stage = Stage.Loading("Finding a stream on ${source.label}…")) }
                        val quick = takePrefetched() ?: resolveDirect(source, all = false)
                        if (myAttempt != attempt) return@launch
                        if (quick.isEmpty() && !detail.isAnime) {
                            _state.update { it.copy(stage = Stage.Loading("Searching all servers…")) }
                            resolveDirect(source, all = true)
                        } else {
                            quick
                        }
                    }
                    if (myAttempt != attempt) return@launch
                    candidates = ArrayDeque(streams)
                    playNextCandidate()
                }
            }
        }
    }

    private fun playNextCandidate() {
        val stream = candidates.removeFirstOrNull()
            ?: return fallbackToNext("${current?.label ?: "This server"} has no stream for this title right now.")
        playNative(stream)
    }

    private fun playNative(stream: ResolvedStream) {
        restoreSubtitle = subtitleLabel != null
        _state.update { it.copy(stage = Stage.Native) }
        cine.play(stream, startPositionMs)
    }

    /** Result of Stage A, delivered by the sniffer host on the screen. */
    fun onSniffed(forAttempt: Int, stream: ResolvedStream?) {
        if (forAttempt != attempt) return
        val source = current as? PlaybackSource.Embed ?: return
        if (stream != null) {
            nativeFromEmbed = source
            playNative(stream)
        } else {
            showWeb(source)
        }
    }

    private fun showWeb(source: PlaybackSource.Embed) {
        cine.stop()
        val url = EmbedUrls.build(source.option, season, episode, startPositionMs / 1000, forWebView = true, audio = embedAudio(source))
            ?: return fallbackToNext("${source.label} can't play this title.")
        attempt++
        webPositionMs = startPositionMs
        webDurationMs = 0
        _state.update {
            it.copy(
                stage = Stage.Web(attempt, url, referer = embedReferer(source.option)),
                isPlaying = true,
                buffering = false,
                textTracks = emptyList(),
                audioTracks = emptyList(),
            )
        }
    }

    private fun onNativeError() {
        startPositionMs = livePositionMs()
        val embed = nativeFromEmbed
        when {
            embed != null && current == embed -> showWeb(embed) // sniffed stream refused: Stage B
            candidates.isNotEmpty() -> playNextCandidate()
            else -> fallbackToNext("${current?.label ?: "This server"} stopped working.")
        }
    }

    private fun fallbackToNext(reason: String) {
        val next = sources.firstOrNull { it.id !in tried }
        if (next != null) start(next, startPositionMs) else fail(reason)
    }

    private fun fail(message: String) {
        cine.stop()
        _state.update { it.copy(stage = Stage.Failed(message), isPlaying = false, buffering = false) }
    }

    /** Server picked in the menu: continue from the current position. */
    fun switchSource(source: PlaybackSource) {
        val position = livePositionMs()
        saveNow()
        tried.clear()
        start(source, position)
    }

    fun retry() {
        tried.clear()
        start(current ?: sources.firstOrNull(), startPositionMs)
    }

    /** Retries the Direct source using the extended all-sources search. */
    fun retryAllSources() {
        val direct = (current as? PlaybackSource.Direct)
            ?: sources.filterIsInstance<PlaybackSource.Direct>().firstOrNull()
            ?: return
        val position = livePositionMs()
        saveNow()
        tried.clear()
        start(direct, position, forceAll = true)
    }

    // ------------------------------------------------------------ transport

    fun togglePlay() {
        if (_state.value.stage != Stage.Native) return
        when {
            exoPlayer.playbackState == Player.STATE_ENDED -> { exoPlayer.seekTo(0); exoPlayer.play() }
            exoPlayer.playWhenReady -> exoPlayer.pause() // also while buffering
            else -> exoPlayer.play()
        }
    }

    fun play() { if (_state.value.stage == Stage.Native) exoPlayer.play() }
    fun pause() { if (_state.value.stage == Stage.Native) exoPlayer.pause() }

    fun seekBy(deltaMs: Long) {
        if (_state.value.stage != Stage.Native) return
        val duration = exoPlayer.duration.takeIf { it > 0 } ?: Long.MAX_VALUE
        val target = (exoPlayer.currentPosition + deltaMs).coerceIn(0, duration)
        if (target < duration) endedHandled = false
        exoPlayer.seekTo(target)
        _state.update { it.copy(positionMs = exoPlayer.currentPosition) }
    }

    fun setSpeed(speed: Float) {
        exoPlayer.setPlaybackSpeed(speed)
        _state.update { it.copy(speed = speed) }
    }

    /** [id] from [TrackOption.id]; null turns subtitles off. */
    fun selectTrack(type: Int, id: String?) {
        val builder = exoPlayer.trackSelectionParameters.buildUpon()
        if (id == null) {
            if (type == C.TRACK_TYPE_TEXT) {
                subtitleLabel = null
                restoreSubtitle = false
            }
            builder.clearOverridesOfType(type).setTrackTypeDisabled(type, true)
        } else {
            val (groupIndex, trackIndex) = id.split(':').mapNotNull { it.toIntOrNull() }.takeIf { it.size == 2 } ?: return
            val group = exoPlayer.currentTracks.groups.getOrNull(groupIndex) ?: return
            if (group.type != type || trackIndex !in 0 until group.length || !group.isTrackSupported(trackIndex)) return
            if (type == C.TRACK_TYPE_TEXT) {
                val format = group.getTrackFormat(trackIndex)
                subtitleLabel = format.label?.takeIf { it.isNotBlank() }
                restoreSubtitle = false
                builder.setPreferredTextLanguage(format.language)
            }
            builder.setTrackTypeDisabled(type, false)
                .setOverrideForType(TrackSelectionOverride(group.mediaTrackGroup, trackIndex))
        }
        exoPlayer.trackSelectionParameters = builder.build()
    }

    private fun publishTracks(tracks: Tracks) {
        fun list(type: Int): List<TrackOption> = buildList {
            tracks.groups.forEachIndexed { gi, group ->
                if (group.type != type) return@forEachIndexed
                for (i in 0 until group.length) {
                    if (!group.isTrackSupported(i)) continue
                    val format = group.getTrackFormat(i)
                    val language = format.language?.takeIf { it.isNotBlank() && it != C.LANGUAGE_UNDETERMINED }
                        ?.let { Locale.forLanguageTag(it).displayLanguage.ifBlank { it } }
                    val label = format.label ?: language ?: "Track ${size + 1}"
                    add(TrackOption("$gi:$i", label, group.isTrackSelected(i)))
                }
            }
        }
        val textTracks = list(C.TRACK_TYPE_TEXT)
        _state.update { it.copy(textTracks = textTracks, audioTracks = list(C.TRACK_TYPE_AUDIO)) }
        // Media3 overrides are group-specific. Sidecar tracks often only have a label,
        // so a language preference alone cannot restore them on the next episode.
        if (restoreSubtitle) {
            val match = textTracks.firstOrNull { it.label.equals(subtitleLabel, ignoreCase = true) } ?: return
            restoreSubtitle = false
            if (!match.selected) selectTrack(C.TRACK_TYPE_TEXT, match.id)
        }
    }

    // ------------------------------------------------------------ WebView (Stage B) callbacks

    fun onWebProgress(positionSeconds: Double, durationSeconds: Double) {
        webPositionMs = (positionSeconds * 1000).toLong()
        webDurationMs = (durationSeconds * 1000).toLong()
    }

    fun onWebEnded() {
        if (_state.value.stage !is Stage.Web) return
        onEnded()
    }

    // ------------------------------------------------------------ episodes

    fun playNext() {
        val next = _state.value.next ?: return
        saveNow()
        countdownJob?.cancel()
        season = next.season
        episode = next.episode
        nextDismissed = false
        prefetchJob?.cancel()
        prefetchJob = null
        tried.clear()
        _state.update {
            it.copy(episodeLabel = EpisodeNavigator.label(detail, season, episode), positionMs = 0, durationMs = 0).withNext()
        }
        start(current ?: sources.firstOrNull(), 0)
    }

    fun dismissNext() {
        nextDismissed = true
        countdownJob?.cancel()
        if (endedHandled) saveNow()
        _state.update { it.copy(nextOffered = false, countdown = null, finished = endedHandled) }
    }

    private fun onEnded() {
        if (endedHandled) return
        endedHandled = true
        val s = _state.value
        if (s.next != null && !nextDismissed) {
            if (deps.prefs.autoNext.value) {
                if (s.stage is Stage.Web) startWebCountdown() else playNext()
            } else {
                _state.update { it.copy(nextOffered = true, countdown = null) }
            }
        } else {
            saveNow()
            _state.update { it.copy(finished = true) }
        }
    }

    /** The embed reported "ended": we only learn it now, so count 10 s down before moving on. */
    private fun startWebCountdown() {
        countdownJob?.cancel()
        countdownJob = viewModelScope.launch {
            for (left in 10 downTo 1) {
                _state.update { it.copy(nextOffered = true, countdown = left) }
                delay(1_000)
            }
            playNext()
        }
    }

    private fun prefetchNext(next: EpisodeRef) {
        val source = current as? PlaybackSource.Direct ?: return
        prefetchJob = viewModelScope.launch {
            try {
                val streams = resolver.resolve(detail, source, next.season, next.episode)
                if (streams.isNotEmpty()) prefetched = next to streams
            } catch (e: CancellationException) {
                throw e
            } catch (e: Exception) {
                // Next episode may not be out yet; the card just won't be pre-warmed
            }
        }
    }

    private fun takePrefetched(): List<ResolvedStream>? {
        val p = prefetched ?: return null
        prefetched = null
        return if (p.first.season == season && p.first.episode == episode) p.second else null
    }

    private fun PlayerUiState.withNext(): PlayerUiState {
        val next = EpisodeNavigator.next(detail, season, episode)
        return copy(next = next, nextLabel = next?.let { EpisodeNavigator.label(detail, it.season, it.episode) })
    }

    // ------------------------------------------------------------ clock: UI, progress, auto-next

    private fun livePositionMs(): Long = when (_state.value.stage) {
        Stage.Native -> if (exoPlayer.currentMediaItem == null) startPositionMs else exoPlayer.currentPosition
        is Stage.Web -> webPositionMs
        else -> startPositionMs
    }

    private fun liveDurationMs(): Long = when (_state.value.stage) {
        Stage.Native -> exoPlayer.duration.takeIf { it > 0 } ?: 0
        is Stage.Web -> webDurationMs
        else -> 0
    }

    private fun tick() {
        val s = _state.value
        if (s.stage != Stage.Native && s.stage !is Stage.Web) return
        val position = livePositionMs()
        val duration = liveDurationMs()
        _state.update { it.copy(positionMs = position, durationMs = duration) }

        val now = SystemClock.elapsedRealtime()
        val playing = if (s.stage == Stage.Native) exoPlayer.isPlaying else true
        if (playing && position >= 5_000 && now - lastRecordAt >= 5_000) {
            lastRecordAt = now
            historyRequest(position, duration)?.let { req -> viewModelScope.launch { runCatching { deps.progress.record(deps.profileId, req) } } }
        }
        if (now - lastFlushAt >= 15_000) {
            lastFlushAt = now
            deps.progress.flushInBackground(deps.profileId)
        }

        val next = s.next
        if (next == null || nextDismissed || duration <= 0) return
        val remaining = duration - position
        if (prefetchJob == null && (position >= duration * 85 / 100 || remaining <= 90_000)) prefetchNext(next)
        if (s.stage == Stage.Native && !endedHandled) {
            val seconds = EpisodeNavigator.countdownSeconds(remaining, s.speed)
            val offer = seconds != null && playing
            val countdown = if (offer && deps.prefs.autoNext.value) seconds else null
            if (offer != s.nextOffered || countdown != s.countdown) {
                _state.update { it.copy(nextOffered = offer, countdown = countdown) }
            }
        }
    }

    private fun historyRequest(positionMs: Long, durationMs: Long): HistoryRequest? {
        val key = historyKey ?: return null
        return HistoryRequest(
            mediaType = key.type,
            mediaId = key.id,
            title = detail.item.title,
            href = request.ref.href,
            posterUrl = detail.item.posterUrl,
            season = if (detail.isSeries) season else null,
            episode = if (detail.isSeries) episode else null,
            progressSeconds = positionMs / 1000,
            durationSeconds = durationMs / 1000,
        )
    }

    /** Records the current position and sends it, finishing even if the screen is closing. */
    fun saveNow() {
        val position = livePositionMs()
        if (position < 5_000) {
            deps.progress.flushInBackground(deps.profileId)
            return
        }
        deps.progress.saveNow(deps.profileId, historyRequest(position, liveDurationMs()))
    }

    /** App went to the background (Home button): pause and save. */
    fun onAppBackgrounded() {
        if (_state.value.stage == Stage.Native) exoPlayer.pause()
        saveNow()
    }

    override fun onCleared() {
        saveNow()
        exoPlayer.removeListener(listener)
        cine.release()
    }
}
