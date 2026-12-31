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
import androidx.annotation.OptIn
import androidx.media3.common.ParserException
import androidx.media3.common.util.UnstableApi
import androidx.media3.datasource.HttpDataSource
import androidx.media3.exoplayer.ExoPlayer
import androidx.media3.session.MediaSession
import com.cinebase.core.data.AppPreferences
import com.cinebase.core.data.ProgressSync
import com.cinebase.core.model.Episode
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
import com.cinebase.core.player.StreamOptions
import com.cinebase.core.player.SubtitleTrack
import com.cinebase.core.player.UserAgents
import com.cinebase.core.player.mapSubtitles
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

data class QualityOption(val id: String, val label: String, val selected: Boolean)

data class ServerAudioOption(val code: String, val label: String, val selected: Boolean)

data class AnimeAudioOption(val audio: String, val label: String, val selected: Boolean)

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
    val serverAudioOptions: List<ServerAudioOption> = emptyList(),
    val animeAudioOptions: List<AnimeAudioOption> = emptyList(),
    val qualityOptions: List<QualityOption> = emptyList(),
    val selectedQuality: String = QUALITY_AUTO_LABEL,
    val onlineSubtitlesSearching: Boolean = false,
    val onlineSubtitlesStatus: String? = null,
    val next: EpisodeRef? = null,
    val nextLabel: String? = null,
    /** "Next episode" card is showing. */
    val nextOffered: Boolean = false,
    /** Seconds left before the next episode starts by itself (null = waits for the user). */
    val countdown: Int? = null,
    /** Movie / last episode ended: the screen should close. */
    val finished: Boolean = false,
    /** Season (or anime 100-episode tab) and episode now playing; null for movies. */
    val season: Int? = null,
    val episode: Int? = null,
    /** Episodes of [episodesSeason], for the player's Episodes tab. Empty until loaded. */
    val episodes: List<Episode> = emptyList(),
    val episodesSeason: Int? = null,
    val episodesLoading: Boolean = false,
) {
    companion object {
        const val QUALITY_AUTO = "auto"
        const val QUALITY_AUTO_LABEL = "Auto"
    }
}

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

    /**
     * Alexa ("pause", "rewind 30 seconds"), HDMI-CEC TV remotes and the system's Now Playing reach
     * the player through this. The remote's own media keys still go to the screen first.
     */
    private val session: MediaSession = MediaSession.Builder(app, cine.exoPlayer)
        .setId("cinebase-player-${SystemClock.elapsedRealtimeNanos()}")
        .build()

    /** False between Home (ON_STOP) and coming back: a stream that resolves then must not start playing. */
    private var foreground = true
    /** Amazon WebView missing or mid-update: embed servers are skipped. */
    private var webViewAvailable = true
    /** Per stream: retried once without side-loaded subtitles / once after a network error. */
    private var droppedSubtitles = false
    private var networkRetried = false
    /** Height of the video track the user picked ("720p"), re-applied on the next stream. */
    private var restoreQuality = false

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
    private var allCandidates: List<ResolvedStream> = emptyList()
    private var candidates = ArrayDeque<ResolvedStream>()
    private var currentStream: ResolvedStream? = null
    private var extraSubtitles: List<SubtitleTrack> = emptyList()
    private var nativeFromEmbed: PlaybackSource.Embed? = null

    private var webPositionMs = 0L
    private var webDurationMs = 0L
    private var lastRecordAt = 0L
    private var lastFlushAt = SystemClock.elapsedRealtime()

    private var nextDismissed = false
    private var endedHandled = false
    private var directJob: Job? = null
    private var prefetchJob: Job? = null
    private var onlineSubtitlesJob: Job? = null
    private var prefetched: Pair<EpisodeRef, List<ResolvedStream>>? = null
    private var countdownJob: Job? = null

    private var subtitleLabel: String? = null
    private var preferredSubLang: String? = null
    private var restoreSubtitle = false
    private var audioTrackLabel: String? = null
    private var preferredAudioCode: String? = null
    private var restoreAudio = false
    private var preferredAnimeAudio: String = (sources.firstOrNull() as? PlaybackSource.Direct)?.audio
        ?: PlaybackSource.AUDIO_SUB
    private var preferredQuality: String? = null
    private var selectedQuality: String = PlayerUiState.QUALITY_AUTO_LABEL

    private val _state = MutableStateFlow(
        PlayerUiState(
            stage = Stage.Loading("Loading…"),
            title = detail.item.title,
            episodeLabel = EpisodeNavigator.label(detail, season, episode),
            sources = sources,
            animeAudioOptions = buildAnimeAudioOptions(),
            season = season,
            episode = episode,
        ).withNext()
    )
    private var episodesJob: Job? = null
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

        override fun onPlayerError(error: PlaybackException) = onNativeError(error)

        override fun onTracksChanged(tracks: Tracks) = publishTracks(tracks)
    }

    init {
        exoPlayer.addListener(listener)
        start(sources.firstOrNull(), startPositionMs)
        loadEpisodes()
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

    private fun apiAudioLang(): String? =
        if (!detail.isAnime && StreamOptions.isApiAudioCode(preferredAudioCode)) preferredAudioCode else null

    private fun buildAnimeAudioOptions(): List<AnimeAudioOption> =
        if (!detail.isAnime) emptyList() else listOf(
            AnimeAudioOption(PlaybackSource.AUDIO_SUB, "Sub", preferredAnimeAudio != PlaybackSource.AUDIO_DUB),
            AnimeAudioOption(PlaybackSource.AUDIO_DUB, "Dub", preferredAnimeAudio == PlaybackSource.AUDIO_DUB),
        )

    private fun buildServerAudioOptions(): List<ServerAudioOption> {
        val activeCode = preferredAudioCode ?: currentStream?.let { StreamOptions.audioChoice(it)?.code }
        return StreamOptions.serverAudioChoices(allCandidates).map { choice ->
            ServerAudioOption(
                code = choice.code,
                label = choice.label,
                selected = activeCode != null && choice.code.equals(activeCode, ignoreCase = true),
            )
        }
    }

    /** Height from a picked quality label like "720p"; null for Auto or server labels like "HD". */
    private fun preferredHeight(): Int? =
        preferredQuality?.let { Regex("""^(\d{3,4})p$""", RegexOption.IGNORE_CASE).find(it.trim()) }
            ?.groupValues?.get(1)?.toIntOrNull()

    private fun buildQualityOptions(tracks: Tracks): Pair<List<QualityOption>, String> {
        data class EmbeddedVideo(val id: String, val height: Int, val bitrate: Int, val selected: Boolean)
        val embeddedByHeight = LinkedHashMap<Int, EmbeddedVideo>()
        tracks.groups.forEachIndexed { gi, group ->
            if (group.type != C.TRACK_TYPE_VIDEO) return@forEachIndexed
            for (i in 0 until group.length) {
                if (!group.isTrackSupported(i)) continue
                val format = group.getTrackFormat(i)
                if (format.height <= 0) continue
                val entry = EmbeddedVideo("$gi:$i", format.height, format.bitrate, group.isTrackSelected(i))
                val existing = embeddedByHeight[format.height]
                if (existing == null || (entry.selected && !existing.selected) ||
                    (entry.selected == existing.selected && entry.bitrate > existing.bitrate)
                ) {
                    embeddedByHeight[format.height] = entry
                }
            }
        }
        val embeddedSorted = embeddedByHeight.values.sortedByDescending { it.height }
        val seenRanks = embeddedSorted.map { it.height }.toMutableSet()
        val seenLabels = embeddedSorted.map { "${it.height}p".lowercase() }.toMutableSet()

        val rawOptions = buildList {
            embeddedSorted.forEach { v ->
                add(QualityOption("track:${v.id}", "${v.height}p", false))
            }
            StreamOptions.serverQualities(allCandidates).forEach { q ->
                val rank = StreamOptions.qualityRank(q)
                val isDuplicate = if (rank > 0) rank in seenRanks else q.lowercase() in seenLabels
                if (!isDuplicate) {
                    if (rank > 0) seenRanks += rank else seenLabels += q.lowercase()
                    add(QualityOption("server:$q", q, false))
                }
            }
        }
        val wantAuto = selectedQuality.equals(PlayerUiState.QUALITY_AUTO_LABEL, ignoreCase = true)
        val matchedIndex = if (wantAuto) -1 else rawOptions.indexOfFirst {
            StreamOptions.qualitiesMatch(it.label, selectedQuality)
        }
        val autoSelected = matchedIndex < 0
        val options = listOf(
            QualityOption(PlayerUiState.QUALITY_AUTO, PlayerUiState.QUALITY_AUTO_LABEL, autoSelected)
        ) + rawOptions.mapIndexed { index, opt -> opt.copy(selected = index == matchedIndex) }
        val effectiveLabel = if (autoSelected) PlayerUiState.QUALITY_AUTO_LABEL else rawOptions[matchedIndex].label
        return options to effectiveLabel
    }

    private suspend fun resolveDirect(source: PlaybackSource.Direct, all: Boolean): List<ResolvedStream> = try {
        resolver.resolve(
            detail = detail,
            source = source,
            season = season,
            episode = episode,
            all = all,
            quality = preferredQuality,
            audioLang = apiAudioLang(),
            subLang = preferredSubLang,
        )
    } catch (e: CancellationException) {
        throw e
    } catch (e: Exception) {
        emptyList()
    }

    private fun start(source: PlaybackSource?, positionMs: Long, forceAll: Boolean = false) {
        countdownJob?.cancel()
        directJob?.cancel()
        directJob = null
        onlineSubtitlesJob?.cancel()
        onlineSubtitlesJob = null
        endedHandled = false
        if (source == null) return fail("No server can play this title.")
        val effectiveSource = if (detail.isAnime && source is PlaybackSource.Embed) {
            source.copy(audio = preferredAnimeAudio)
        } else {
            source
        }
        if (effectiveSource.id != current?.id) {
            prefetchJob?.cancel()
            prefetchJob = null
            prefetched = null
        }
        current = effectiveSource
        tried += effectiveSource.id
        startPositionMs = positionMs.coerceAtLeast(0)
        nativeFromEmbed = null
        allCandidates = emptyList()
        candidates.clear()
        currentStream = null
        attempt++
        cine.stop()
        _state.update {
            it.copy(
                current = effectiveSource,
                nextOffered = false,
                countdown = null,
                isPlaying = false,
                serverAudioOptions = emptyList(),
                animeAudioOptions = buildAnimeAudioOptions(),
                qualityOptions = emptyList(),
                onlineSubtitlesSearching = false,
            )
        }

        when (effectiveSource) {
            is PlaybackSource.Embed -> {
                if (!webViewAvailable) return fallbackToNext("${effectiveSource.label} needs the web player, which isn't available on this device.")
                val url = EmbedUrls.build(
                    effectiveSource.option,
                    season,
                    episode,
                    startPositionMs / 1000,
                    forWebView = false,
                    audio = embedAudio(effectiveSource),
                ) ?: return fallbackToNext("${effectiveSource.label} can't play this title.")
                _state.update { it.copy(stage = Stage.Sniffing(attempt, url, effectiveSource.label, referer = embedReferer(effectiveSource.option))) }
            }
            is PlaybackSource.Direct -> {
                val myAttempt = attempt
                directJob = viewModelScope.launch {
                    val streams = if (forceAll && !detail.isAnime) {
                        _state.update { it.copy(stage = Stage.Loading("Searching all servers…")) }
                        resolveDirect(effectiveSource, all = true)
                    } else {
                        _state.update { it.copy(stage = Stage.Loading("Finding a stream on ${effectiveSource.label}…")) }
                        val quick = takePrefetched() ?: resolveDirect(effectiveSource, all = false)
                        if (myAttempt != attempt) return@launch
                        if (quick.isEmpty() && !detail.isAnime) {
                            _state.update { it.copy(stage = Stage.Loading("Searching all servers…")) }
                            resolveDirect(effectiveSource, all = true)
                        } else {
                            quick
                        }
                    }
                    if (myAttempt != attempt) return@launch
                    allCandidates = streams
                    val first = StreamOptions.findBestCandidate(streams, audioCode = preferredAudioCode, quality = preferredQuality)
                        ?: streams.firstOrNull()
                    if (first == null) {
                        fallbackToNext("${current?.label ?: "This server"} has no stream for this title right now.")
                    } else {
                        candidates = StreamOptions.remainingCandidates(streams, first, preferredAudioCode)
                        playNative(first)
                    }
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
        val merged = if (extraSubtitles.isEmpty()) stream else stream.copy(
            subtitles = (stream.subtitles + extraSubtitles).distinctBy { it.url }
        )
        currentStream = merged
        droppedSubtitles = false
        networkRetried = false
        restoreSubtitle = subtitleLabel != null
        restoreAudio = audioTrackLabel != null || preferredAudioCode != null
        restoreQuality = preferredHeight() != null
        val (qualityOptions, effectiveQuality) = buildQualityOptions(Tracks.EMPTY)
        _state.update {
            it.copy(
                stage = Stage.Native,
                serverAudioOptions = buildServerAudioOptions(),
                animeAudioOptions = buildAnimeAudioOptions(),
                qualityOptions = qualityOptions,
                selectedQuality = effectiveQuality,
            )
        }
        playCurrent(merged)
    }

    private fun playCurrent(stream: ResolvedStream, withSubtitles: Boolean = true) {
        cine.play(
            stream,
            startPositionMs,
            autoPlay = foreground,
            title = detail.item.title,
            subtitle = _state.value.episodeLabel,
            artworkUrl = detail.item.backdropUrl ?: detail.item.posterUrl,
            withSubtitles = withSubtitles,
        )
    }

    /** Result of Stage A, delivered by the sniffer host on the screen. */
    fun onSniffed(forAttempt: Int, stream: ResolvedStream?) {
        if (forAttempt != attempt) return
        val source = current as? PlaybackSource.Embed ?: return
        if (stream != null) {
            nativeFromEmbed = source
            allCandidates = listOf(stream)
            playNative(stream)
        } else {
            showWeb(source)
        }
    }

    private fun showWeb(source: PlaybackSource.Embed) {
        onlineSubtitlesJob?.cancel()
        onlineSubtitlesJob = null
        cine.stop()
        val url = EmbedUrls.build(source.option, season, episode, startPositionMs / 1000, forWebView = true, audio = embedAudio(source))
            ?: return fallbackToNext("${source.label} can't play this title.")
        attempt++
        webPositionMs = startPositionMs
        webDurationMs = 0
        currentStream = null
        _state.update {
            it.copy(
                stage = Stage.Web(attempt, url, referer = embedReferer(source.option)),
                isPlaying = true,
                buffering = false,
                textTracks = emptyList(),
                audioTracks = emptyList(),
                serverAudioOptions = emptyList(),
                animeAudioOptions = buildAnimeAudioOptions(),
                qualityOptions = emptyList(),
                onlineSubtitlesSearching = false,
                onlineSubtitlesStatus = null,
            )
        }
    }

    private fun onNativeError(error: PlaybackException) {
        startPositionMs = livePositionMs()
        val stream = currentStream
        // Media3 fails the whole item when a side-loaded subtitle file 404s or isn't the format its
        // URL suggests (SRT served as .vtt). Try the same stream once without them before moving on.
        if (stream != null && stream.subtitles.isNotEmpty() && !droppedSubtitles && error.isSubtitleSuspect(stream)) {
            droppedSubtitles = true
            currentStream = stream.copy(subtitles = emptyList())
            playCurrent(stream, withSubtitles = false)
            return
        }
        // A Wi-Fi blip shouldn't send a good stream to the WebView or the next server: retry it once
        if (stream != null && !networkRetried && error.errorCode in NETWORK_ERRORS) {
            networkRetried = true
            exoPlayer.prepare()
            exoPlayer.playWhenReady = foreground
            return
        }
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
        if (detail.isAnime && source is PlaybackSource.Direct) {
            preferredAnimeAudio = source.audio
        }
        val position = livePositionMs()
        saveNow()
        tried.clear()
        start(source, position)
    }

    /** Anime Sub/Dub picked in the Audio & subtitles menu (applies to Direct and P-Stream embed). */
    fun selectAnimeAudio(audio: String) {
        if (!detail.isAnime) return
        val target = if (audio == PlaybackSource.AUDIO_DUB) PlaybackSource.AUDIO_DUB else PlaybackSource.AUDIO_SUB
        val changed = target != preferredAnimeAudio
        preferredAnimeAudio = target
        _state.update { it.copy(animeAudioOptions = buildAnimeAudioOptions()) }
        val cur = current ?: return
        when (cur) {
            is PlaybackSource.Direct -> {
                if (cur.audio == target) return
                val nextSource = sources.firstOrNull { it is PlaybackSource.Direct && it.audio == target }
                    ?: PlaybackSource.Direct(target, anime = true)
                val position = livePositionMs()
                saveNow()
                tried.clear()
                start(nextSource, position)
            }
            is PlaybackSource.Embed -> {
                if (!changed && cur.audio == target) return
                val position = livePositionMs()
                saveNow()
                tried.clear()
                start(cur.copy(audio = target), position)
            }
        }
    }

    /** Switches server stream source audio language (e.g. "en", "hi") at the current position. */
    fun selectServerAudio(code: String) {
        val targetCode = StreamOptions.normalizeAudioCode(code) ?: code.trim().lowercase()
        if (targetCode.isEmpty()) return
        preferredAudioCode = targetCode
        audioTrackLabel = null
        restoreAudio = true
        if (StreamOptions.isApiAudioCode(targetCode)) {
            exoPlayer.trackSelectionParameters = exoPlayer.trackSelectionParameters.buildUpon()
                .setPreferredAudioLanguage(targetCode)
                .build()
        }
        val target = StreamOptions.findBestCandidate(allCandidates, audioCode = targetCode, quality = preferredQuality)
        when {
            target != null && target !== currentStream && target != currentStream -> {
                startPositionMs = livePositionMs()
                candidates = StreamOptions.remainingCandidates(allCandidates, target, targetCode)
                playNative(target)
            }
            target == null && current is PlaybackSource.Direct && StreamOptions.isApiAudioCode(targetCode) -> {
                val position = livePositionMs()
                saveNow()
                tried.clear()
                start(current, position)
            }
            else -> _state.update { it.copy(serverAudioOptions = buildServerAudioOptions()) }
        }
    }

    /** Picks "Auto", an embedded video height track ("track:<gi>:<ti>"), or a server quality ("server:<label>"). */
    fun selectQuality(id: String) {
        when {
            id == PlayerUiState.QUALITY_AUTO -> {
                selectedQuality = PlayerUiState.QUALITY_AUTO_LABEL
                preferredQuality = null
                exoPlayer.trackSelectionParameters = exoPlayer.trackSelectionParameters.buildUpon()
                    .clearOverridesOfType(C.TRACK_TYPE_VIDEO)
                    .setTrackTypeDisabled(C.TRACK_TYPE_VIDEO, false)
                    .build()
                val (options, effective) = buildQualityOptions(exoPlayer.currentTracks)
                _state.update { it.copy(qualityOptions = options, selectedQuality = effective) }
            }
            id.startsWith("track:") -> {
                val (groupIndex, trackIndex) = id.removePrefix("track:")
                    .split(':')
                    .mapNotNull { it.toIntOrNull() }
                    .takeIf { it.size == 2 } ?: return
                val group = exoPlayer.currentTracks.groups.getOrNull(groupIndex) ?: return
                if (group.type != C.TRACK_TYPE_VIDEO || trackIndex !in 0 until group.length || !group.isTrackSupported(trackIndex)) return
                val format = group.getTrackFormat(trackIndex)
                val label = if (format.height > 0) "${format.height}p" else PlayerUiState.QUALITY_AUTO_LABEL
                selectedQuality = label
                preferredQuality = if (format.height > 0) label else null
                exoPlayer.trackSelectionParameters = exoPlayer.trackSelectionParameters.buildUpon()
                    .setTrackTypeDisabled(C.TRACK_TYPE_VIDEO, false)
                    .setOverrideForType(TrackSelectionOverride(group.mediaTrackGroup, trackIndex))
                    .build()
                val (options, effective) = buildQualityOptions(exoPlayer.currentTracks)
                _state.update { it.copy(qualityOptions = options, selectedQuality = effective) }
            }
            id.startsWith("server:") -> {
                val label = id.removePrefix("server:").trim()
                if (label.isEmpty()) return
                selectedQuality = label
                preferredQuality = label
                exoPlayer.trackSelectionParameters = exoPlayer.trackSelectionParameters.buildUpon()
                    .clearOverridesOfType(C.TRACK_TYPE_VIDEO)
                    .setTrackTypeDisabled(C.TRACK_TYPE_VIDEO, false)
                    .build()
                val target = StreamOptions.findBestCandidate(allCandidates, audioCode = preferredAudioCode, quality = label)
                if (target != null && target !== currentStream && target != currentStream) {
                    startPositionMs = livePositionMs()
                    candidates = StreamOptions.remainingCandidates(allCandidates, target, preferredAudioCode)
                    playNative(target)
                } else {
                    val (options, effective) = buildQualityOptions(exoPlayer.currentTracks)
                    _state.update { it.copy(qualityOptions = options, selectedQuality = effective) }
                }
            }
        }
    }

    /** Queries Kari `/api/v1/subtitles` and merges any newly found caption tracks into ExoPlayer. */
    fun findOnlineSubtitles() {
        if (_state.value.stage != Stage.Native || _state.value.onlineSubtitlesSearching) return
        val active = currentStream ?: return
        val mode = when {
            detail.isAnime -> "anime"
            detail.isSeries -> "tv"
            else -> "movies"
        }
        val tmdbId = detail.item.tmdbId?.takeIf { it.all(Char::isDigit) }
            ?: if (!detail.isAnime) detail.item.id?.takeIf { it.all(Char::isDigit) } else null
        val reqSeason = if (detail.isSeries && !detail.isAnime) season ?: 1 else null
        val reqEpisode = if (detail.isSeries || detail.isAnime) episode ?: 1 else null
        val reqLang = preferredSubLang ?: "en"

        onlineSubtitlesJob?.cancel()
        _state.update { it.copy(onlineSubtitlesSearching = true, onlineSubtitlesStatus = "Looking for subtitles…") }
        onlineSubtitlesJob = viewModelScope.launch {
            try {
                val response = deps.api.subtitles(
                    mode = mode,
                    title = detail.item.title,
                    tmdbId = tmdbId,
                    season = reqSeason,
                    episode = reqEpisode,
                    lang = reqLang,
                )
                if (!response.configured) {
                    _state.update {
                        it.copy(
                            onlineSubtitlesSearching = false,
                            onlineSubtitlesStatus = "Online subtitle search isn't set up",
                        )
                    }
                    return@launch
                }
                val fetched = mapSubtitles(response.subtitles, deps.apiClient::resolve)
                val latest = currentStream ?: active
                val existingUrls = (latest.subtitles + extraSubtitles).map { it.url }.toSet()
                val added = fetched.filter { it.url !in existingUrls }
                if (added.isEmpty()) {
                    _state.update {
                        it.copy(
                            onlineSubtitlesSearching = false,
                            onlineSubtitlesStatus = "No extra subtitles found",
                        )
                    }
                    return@launch
                }
                extraSubtitles = (extraSubtitles + added).distinctBy { it.url }
                val merged = latest.copy(subtitles = (latest.subtitles + added).distinctBy { it.url })
                currentStream = merged
                val pos = livePositionMs()
                val wasPlaying = exoPlayer.playWhenReady
                restoreSubtitle = subtitleLabel != null
                restoreAudio = audioTrackLabel != null || preferredAudioCode != null
                cine.play(merged, pos)
                if (!wasPlaying) exoPlayer.pause()
                val countLabel = if (added.size == 1) "1 subtitle" else "${added.size} subtitles"
                _state.update {
                    it.copy(
                        onlineSubtitlesSearching = false,
                        onlineSubtitlesStatus = "Added $countLabel",
                    )
                }
            } catch (e: CancellationException) {
                throw e
            } catch (e: Exception) {
                _state.update {
                    it.copy(
                        onlineSubtitlesSearching = false,
                        onlineSubtitlesStatus = "Couldn't load online subtitles",
                    )
                }
            }
        }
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
        // Stop a second short of the end: a skip with under 10 s left shouldn't close a movie
        val end = if (duration == Long.MAX_VALUE) duration else (duration - 1_000).coerceAtLeast(0)
        val target = (exoPlayer.currentPosition + deltaMs).coerceIn(0, maxOf(end, minOf(exoPlayer.currentPosition, duration)))
        if (target < duration) endedHandled = false
        exoPlayer.seekTo(target)
        _state.update { it.copy(positionMs = exoPlayer.currentPosition) }
    }

    /** Jumps to [positionMs] (the player's scrub bar). */
    fun seekTo(positionMs: Long) {
        if (_state.value.stage != Stage.Native) return
        seekBy(positionMs - exoPlayer.currentPosition)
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
            } else if (type == C.TRACK_TYPE_AUDIO) {
                audioTrackLabel = null
                preferredAudioCode = null
                restoreAudio = false
            }
            builder.clearOverridesOfType(type).setTrackTypeDisabled(type, true)
        } else {
            val (groupIndex, trackIndex) = id.split(':').mapNotNull { it.toIntOrNull() }.takeIf { it.size == 2 } ?: return
            val group = exoPlayer.currentTracks.groups.getOrNull(groupIndex) ?: return
            if (group.type != type || trackIndex !in 0 until group.length || !group.isTrackSupported(trackIndex)) return
            val format = group.getTrackFormat(trackIndex)
            if (type == C.TRACK_TYPE_TEXT) {
                subtitleLabel = format.label?.takeIf { it.isNotBlank() }
                preferredSubLang = StreamOptions.normalizeAudioCode(format.language)?.takeIf(StreamOptions::isApiAudioCode)
                    ?: preferredSubLang
                restoreSubtitle = false
                builder.setPreferredTextLanguage(format.language)
            } else if (type == C.TRACK_TYPE_AUDIO) {
                audioTrackLabel = format.label?.takeIf { it.isNotBlank() }
                preferredAudioCode = StreamOptions.normalizeAudioCode(format.language)
                    ?: StreamOptions.normalizeAudioCode(format.label)
                    ?: preferredAudioCode
                restoreAudio = false
                builder.setPreferredAudioLanguage(format.language)
            }
            builder.setTrackTypeDisabled(type, false)
                .setOverrideForType(TrackSelectionOverride(group.mediaTrackGroup, trackIndex))
        }
        exoPlayer.trackSelectionParameters = builder.build()
        if (type == C.TRACK_TYPE_AUDIO) {
            _state.update { it.copy(serverAudioOptions = buildServerAudioOptions()) }
        }
    }

    private fun publishTracks(tracks: Tracks) {
        data class RawTrack(val option: TrackOption, val language: String?)
        fun list(type: Int): List<RawTrack> = buildList {
            tracks.groups.forEachIndexed { gi, group ->
                if (group.type != type) return@forEachIndexed
                for (i in 0 until group.length) {
                    if (!group.isTrackSupported(i)) continue
                    val format = group.getTrackFormat(i)
                    val language = format.language?.takeIf { it.isNotBlank() && it != C.LANGUAGE_UNDETERMINED }
                        ?.let { Locale.forLanguageTag(it).displayLanguage.ifBlank { it } }
                    val label = format.label ?: language ?: "Track ${size + 1}"
                    add(RawTrack(TrackOption("$gi:$i", label, group.isTrackSelected(i)), format.language))
                }
            }
        }
        val rawText = list(C.TRACK_TYPE_TEXT)
        val rawAudio = list(C.TRACK_TYPE_AUDIO)
        val textTracks = rawText.map { it.option }
        val audioTracks = rawAudio.map { it.option }
        val (qualityOptions, effectiveQuality) = buildQualityOptions(tracks)
        _state.update {
            it.copy(
                textTracks = textTracks,
                audioTracks = audioTracks,
                serverAudioOptions = buildServerAudioOptions(),
                animeAudioOptions = buildAnimeAudioOptions(),
                qualityOptions = qualityOptions,
                selectedQuality = effectiveQuality,
            )
        }
        // Media3 overrides are group-specific. Sidecar tracks often only have a label,
        // so a language preference alone cannot restore them on the next episode.
        if (restoreSubtitle) {
            val match = textTracks.firstOrNull { it.label.equals(subtitleLabel, ignoreCase = true) }
            if (match != null) {
                restoreSubtitle = false
                if (!match.selected) selectTrack(C.TRACK_TYPE_TEXT, match.id)
            }
        }
        // A picked height ("720p") was an override on the old stream's track group; find the same
        // height in this stream's video tracks so the menu's tick stays true.
        if (restoreQuality) {
            val height = preferredHeight()
            val match = height?.let { h ->
                tracks.groups.withIndex().firstNotNullOfOrNull { (gi, group) ->
                    if (group.type != C.TRACK_TYPE_VIDEO) return@firstNotNullOfOrNull null
                    (0 until group.length).firstOrNull { i ->
                        group.isTrackSupported(i) && group.getTrackFormat(i).height == h
                    }?.let { i -> "track:$gi:$i" to group.isTrackSelected(i) }
                }
            }
            if (match != null || tracks.groups.any { it.type == C.TRACK_TYPE_VIDEO }) restoreQuality = false
            if (match != null && !match.second) selectQuality(match.first)
        }
        if (restoreAudio) {
            val byLabel = audioTrackLabel?.let { wanted ->
                rawAudio.firstOrNull { it.option.label.equals(wanted, ignoreCase = true) }?.option
            }
            val byCode = preferredAudioCode?.let { wanted ->
                rawAudio.firstOrNull { raw ->
                    StreamOptions.normalizeAudioCode(raw.language).equals(wanted, ignoreCase = true) ||
                        StreamOptions.normalizeAudioCode(raw.option.label).equals(wanted, ignoreCase = true)
                }?.option
            }
            val match = byLabel ?: byCode
            if (match != null) {
                restoreAudio = false
                if (!match.selected) selectTrack(C.TRACK_TYPE_AUDIO, match.id)
            }
        }
    }

    // ------------------------------------------------------------ WebView (Stage B) callbacks

    fun onWebProgress(positionSeconds: Double, durationSeconds: Double) {
        if (durationSeconds * 1000 < MIN_WEB_DURATION_MS) return // an ad's clock would overwrite the resume point
        webPositionMs = (positionSeconds * 1000).toLong()
        webDurationMs = (durationSeconds * 1000).toLong()
    }

    fun onWebEnded() {
        if (_state.value.stage !is Stage.Web) return
        // Ads and previews on embed pages end too: only trust "ended" near the end of a full-length video
        if (webDurationMs < MIN_WEB_DURATION_MS || webPositionMs < webDurationMs - 90_000) return
        onEnded()
    }

    /** The embed page's WebView renderer was killed (low memory): hand over to the next server. */
    fun onWebRendererGone() {
        if (_state.value.stage !is Stage.Web) return
        startPositionMs = livePositionMs()
        fallbackToNext("${current?.label ?: "The web player"} stopped.")
    }

    /** Amazon WebView is missing or being updated: skip every embed server from now on. */
    fun onWebViewUnavailable() {
        webViewAvailable = false
        val stage = _state.value.stage
        if (stage is Stage.Sniffing || stage is Stage.Web) fallbackToNext("This device's web player isn't available right now.")
    }

    // ------------------------------------------------------------ episodes

    fun playNext() {
        val next = _state.value.next ?: return
        playEpisode(next)
    }

    /** Switches to any episode of this title (the player's Episodes tab); the current one is ignored. */
    fun playEpisode(next: EpisodeRef) {
        if (!detail.isSeries) return
        if (next.episode == episode && (next.season ?: season) == season) return
        saveNow()
        countdownJob?.cancel()
        onlineSubtitlesJob?.cancel()
        onlineSubtitlesJob = null
        extraSubtitles = emptyList()
        season = next.season ?: season
        episode = next.episode
        nextDismissed = false
        prefetchJob?.cancel()
        prefetchJob = null
        tried.clear()
        _state.update {
            it.copy(
                episodeLabel = EpisodeNavigator.label(detail, season, episode),
                positionMs = 0,
                durationMs = 0,
                onlineSubtitlesSearching = false,
                onlineSubtitlesStatus = null,
                nextOffered = false,
                countdown = null,
                season = season,
                episode = episode,
            ).withNext()
        }
        start(current ?: sources.firstOrNull(), 0)
        loadEpisodes()
    }

    /** Loads the episode list of the season now playing, once per season. Failures leave it empty. */
    fun loadEpisodes() {
        if (!detail.isSeries) return
        val target = season ?: detail.seasons?.firstOrNull()?.n ?: return
        val s = _state.value
        if (s.episodesSeason == target && (s.episodes.isNotEmpty() || s.episodesLoading)) return
        val initial = detail.initialEpisodes
        if (!initial.isNullOrEmpty() && target == detail.seasons?.firstOrNull()?.n && !detail.isAnime) {
            _state.update { it.copy(episodes = initial, episodesSeason = target, episodesLoading = false) }
            return
        }
        episodesJob?.cancel()
        _state.update { it.copy(episodesSeason = target, episodesLoading = true, episodes = emptyList()) }
        episodesJob = viewModelScope.launch {
            val list = try {
                val anilist = detail.item.anilistId
                val tmdb = detail.item.tmdbId
                when {
                    anilist != null -> deps.api.animeEpisodes(anilist, target)
                    tmdb != null -> deps.api.seasonEpisodes(tmdb, target)
                    else -> emptyList()
                }
            } catch (e: CancellationException) {
                throw e
            } catch (e: Exception) {
                emptyList()
            }
            _state.update {
                if (it.episodesSeason != target) it
                else it.copy(episodes = list, episodesLoading = false)
            }
        }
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
                val streams = resolver.resolve(
                    detail = detail,
                    source = source,
                    season = next.season,
                    episode = next.episode,
                    quality = preferredQuality,
                    audioLang = apiAudioLang(),
                    subLang = preferredSubLang,
                )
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
        // Without a duration the server stores 0, which drops the title from Watch Next and moves
        // it to the front of Continue Watching (Back while loading, or an embed that never says).
        if (durationMs <= 0) return null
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

    /** App went to the background (Home button): pause and save; anything that starts later stays paused. */
    fun onAppBackgrounded() {
        foreground = false
        if (_state.value.stage == Stage.Native) exoPlayer.pause()
        saveNow()
    }

    /** Back from Home: new streams may start playing again (a paused one stays paused). */
    fun onAppForegrounded() {
        foreground = true
    }

    override fun onCleared() {
        onlineSubtitlesJob?.cancel()
        saveNow()
        exoPlayer.removeListener(listener)
        session.release()
        cine.release()
    }
}

/** Embed "ended" / progress from anything shorter is an ad or a preview, not the title. */
private const val MIN_WEB_DURATION_MS = 120_000L

/** Connection drops and timeouts: worth one more try on the same stream. */
private val NETWORK_ERRORS = setOf(
    PlaybackException.ERROR_CODE_IO_NETWORK_CONNECTION_FAILED,
    PlaybackException.ERROR_CODE_IO_NETWORK_CONNECTION_TIMEOUT,
)

/**
 * True when the error may come from one of [stream]'s side-loaded subtitle files: an HTTP error on
 * one of their URLs, or a parse error (a subtitle in the wrong format is the usual one).
 */
@OptIn(UnstableApi::class)
private fun PlaybackException.isSubtitleSuspect(stream: ResolvedStream): Boolean {
    val urls = stream.subtitles.mapTo(HashSet()) { it.url }
    var cause: Throwable? = this
    while (cause != null) {
        if (cause is HttpDataSource.HttpDataSourceException && cause.dataSpec.uri.toString() in urls) return true
        if (cause is ParserException) return true
        cause = cause.cause
    }
    return false
}
