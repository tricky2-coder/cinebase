@file:androidx.annotation.OptIn(androidx.media3.common.util.UnstableApi::class)

package com.cinebase.mobile.player

import android.content.Context
import android.net.ConnectivityManager
import android.net.Network
import android.net.Uri
import android.os.SystemClock
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableFloatStateOf
import androidx.compose.runtime.mutableIntStateOf
import androidx.compose.runtime.mutableLongStateOf
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.setValue
import androidx.core.content.edit
import androidx.lifecycle.SavedStateHandle
import androidx.lifecycle.ViewModel
import androidx.lifecycle.viewModelScope
import androidx.media3.common.AudioAttributes
import androidx.media3.common.C
import androidx.media3.common.ForwardingPlayer
import androidx.media3.common.MediaItem
import androidx.media3.common.MediaMetadata
import androidx.media3.common.MimeTypes
import androidx.media3.common.PlaybackException
import androidx.media3.common.Player
import androidx.media3.common.TrackSelectionOverride
import androidx.media3.common.Tracks
import androidx.media3.common.VideoSize
import androidx.media3.exoplayer.ExoPlayer
import androidx.media3.session.MediaSession
import com.cinebase.core.data.PreferredServer
import com.cinebase.core.model.Episode
import com.cinebase.core.model.TitleDetail
import com.cinebase.core.model.TitleRef
import com.cinebase.core.network.ApiException
import com.cinebase.core.network.HistoryRequest
import com.cinebase.core.player.CinePlayer
import com.cinebase.core.player.DirectStreamResolver
import com.cinebase.core.player.EmbedUrls
import com.cinebase.core.player.EpisodeNavigator
import com.cinebase.core.player.EpisodeRef
import com.cinebase.core.player.PlaybackSource
import com.cinebase.core.player.PlaybackSources
import com.cinebase.core.player.ResolvedStream
import com.cinebase.core.player.SniffRules
import com.cinebase.core.player.SubtitleTrack
import com.cinebase.core.player.UserAgents
import com.cinebase.mobile.MobileContainer
import com.cinebase.mobile.title.titlePage
import com.cinebase.mobile.ui.friendly
import kotlinx.coroutines.CancellationException
import kotlinx.coroutines.CompletableDeferred
import kotlinx.coroutines.Job
import kotlinx.coroutines.async
import kotlinx.coroutines.coroutineScope
import kotlinx.coroutines.delay
import kotlinx.coroutines.isActive
import kotlinx.coroutines.launch
import kotlinx.coroutines.withTimeoutOrNull
import java.net.ConnectException
import java.net.SocketTimeoutException
import java.net.UnknownHostException
import java.util.Locale
import java.util.UUID

enum class Phase {
    /** Looking for a stream, or waiting for it to start. */
    FINDING,
    PLAYING,
    /** The connection broke halfway. */
    LOST,
    /** No server has a stream. */
    NO_STREAM,
    /** The title could not be loaded, or its streams don't play; see [PhonePlayerViewModel.trouble]. */
    TROUBLE,
}

data class Track(val id: String, val label: String, val chosen: Boolean)

/** Plays Direct streams (with ?all=1 fallback) and every website embed server via Stage A sniff -> ExoPlayer or Stage B shielded WebView. */
class PhonePlayerViewModel(
    context: Context,
    private val container: MobileContainer,
    private val profileId: Int,
    private val saved: SavedStateHandle,
) : ViewModel(), PartyPlayer {
    private val cine = CinePlayer(context, container.apiClient.mediaHttpClient)
    val player: ExoPlayer get() = cine.exoPlayer
    private val resolver = DirectStreamResolver(container.api, container.apiClient, UserAgents.browser(context))
    private val prefs = context.applicationContext.getSharedPreferences("cinebase_player", Context.MODE_PRIVATE)
    private val connectivity = context.applicationContext.getSystemService(ConnectivityManager::class.java)
    val party = PartySession(this, container.api, viewModelScope, container.appScope)

    var phase by mutableStateOf(Phase.FINDING); private set
    var trouble by mutableStateOf<String?>(null); private set
    var detail by mutableStateOf<TitleDetail?>(null); private set
    /** Key of the trailer on YouTube; only looked up when there is nothing to play. */
    var trailer by mutableStateOf<String?>(null); private set
    /** The first picture of this stream is on the screen. */
    var hasPicture by mutableStateOf(false); private set
    var season by mutableStateOf<Int?>(null); private set
    var episode by mutableStateOf<Int?>(null); private set
    var episodeName by mutableStateOf<String?>(null); private set
    var next by mutableStateOf<EpisodeRef?>(null); private set
    /** Wants to play; false = paused. */
    var isGoing by mutableStateOf(false); private set
    var isBuffering by mutableStateOf(false); private set
    // Change four times a second: read them as late as possible
    var position by mutableLongStateOf(0L); private set
    var duration by mutableLongStateOf(0L); private set
    var buffered by mutableLongStateOf(0L); private set
    override var speed by mutableFloatStateOf(1f); private set
    var isFast by mutableStateOf(false); private set
    var texts by mutableStateOf<List<Track>>(emptyList()); private set
    var audios by mutableStateOf<List<Track>>(emptyList()); private set
    var sourceAudios by mutableStateOf<List<SourceAudioOption>>(emptyList()); private set
    var qualities by mutableStateOf<List<QualityOption>>(listOf(QualityOption.AUTO)); private set
    var activeQuality by mutableStateOf(prefs.getString("quality", null)?.takeIf { it.isNotBlank() } ?: "Auto"); private set
    var subtitleSearchBusy by mutableStateOf(false); private set
    var subtitleSearchMessage by mutableStateOf<String?>(null); private set
    var notice by mutableStateOf<String?>(null); private set
    /** Anime: the dubbed version is chosen. */
    var dub by mutableStateOf(prefs.getBoolean("dub", false)); private set
    var skip by mutableStateOf<SkipMarker?>(null); private set
    var showsNext by mutableStateOf(false); private set
    /** Seconds until the next episode starts by itself, null = it waits for a tap. */
    var countdown by mutableStateOf<Int?>(null); private set
    var videoSize by mutableStateOf(VideoSize.UNKNOWN); private set
    /** The film or the last episode is over: close the player. */
    var isFinished by mutableStateOf(false); private set

    /** Every playback server available for the current title (Direct, Vidy, P-Stream, and mirrors). */
    var sources by mutableStateOf<List<PlaybackSource>>(emptyList()); private set
    var activeSource by mutableStateOf<PlaybackSource?>(null); private set
    /** True when Stage B (ad-shielded WebView embed player) is active. */
    var isWebStage by mutableStateOf(false); private set
    /** Non-null while Stage A (hidden MediaSniffer WebView) is probing an embed URL. */
    var sniffUrl by mutableStateOf<String?>(null); private set
    var sniffAttempt by mutableIntStateOf(0); private set
    /** Non-null while Stage B (ad-shielded WebView) is showing an embed URL. */
    var webUrl by mutableStateOf<String?>(null); private set
    var webAttempt by mutableIntStateOf(0); private set
    /** True once the extended `?all=1` search has been executed for the current movie/episode. */
    var triedAll by mutableStateOf(false); private set

    private var ref: TitleRef? = null
    private var request: Triple<TitleRef, Int?, Int?>? = null
    private var work: Job? = null
    private var infoJob: Job? = null
    private var opening: CompletableDeferred<Boolean>? = null
    private var allCandidates: List<ResolvedStream> = emptyList()
    private var activeCandidate: ResolvedStream? = null
    private var candidates = ArrayDeque<ResolvedStream>()
    private var embeddedVideos: List<VideoTrackInfo> = emptyList()
    private var preferredAudioLang: String? = prefs.getString("audio_lang", null)?.takeIf { it.isNotBlank() }
    private var preferredQuality: String? = prefs.getString("quality", null)?.takeIf { it.isNotBlank() }
    private var preferredSubLang: String? = prefs.getString("sub_lang", null)?.takeIf { it.isNotBlank() }
    private var extraSubtitles: List<SubtitleTrack> = emptyList()
    private var noticeJob: Job? = null
    private val triedServers = mutableSetOf<String>()
    private var nativeFromEmbed: PlaybackSource.Embed? = null
    private var resumeTargetMs = 0L
    private var refoundAt = 0L
    private var markers: List<SkipMarker> = emptyList()
    private var cardDismissed = false
    private var cardUntil: Long? = null
    private var ended = false
    private var prefetch: Job? = null
    private var prefetched: Triple<EpisodeRef, String, List<ResolvedStream>>? = null
    private val seasons = mutableMapOf<Int, List<Episode>>()
    private var recordedAt = 0L
    private var flushedAt = SystemClock.elapsedRealtime()
    private var savedPosition = -1L
    private var isStopped = false
    /** Languages picked by hand, as they are called in the list: subtitle files don't say their language code. */
    private val wanted = mutableMapOf<Int, String>()
    private var mustChoose = false
    private var broke: PlaybackException? = null
    private var session: MediaSession? = null
    private var waitingForNetwork: ConnectivityManager.NetworkCallback? = null

    val isAnimeTitle: Boolean get() = detail?.isAnime == true
    val placeLabel: String? get() = detail?.let { EpisodeNavigator.label(it, season, episode) }
    val subtitle: String? get() = placeLabel?.let { p -> episodeName?.let { "$p · $it" } ?: p }
    val serverBaseUrl: String get() = container.baseUrl
    val canSearchAll: Boolean get() = detail?.isAnime == false && !triedAll && sources.any { it is PlaybackSource.Direct }

    private val listener = object : Player.Listener {
        override fun onPlayWhenReadyChanged(playWhenReady: Boolean, reason: Int) {
            if (isWebStage) return
            isGoing = playWhenReady
            if (!playWhenReady) saveNow()
        }

        override fun onPlaybackStateChanged(state: Int) {
            if (isWebStage) return
            isBuffering = state == Player.STATE_BUFFERING
            val o = opening
            when (state) {
                Player.STATE_READY -> o?.complete(true)
                Player.STATE_ENDED -> if (o != null) o.complete(true) else onEnded()
            }
        }

        override fun onPlayerError(error: PlaybackException) {
            if (isWebStage) return
            broke = error
            opening?.complete(false) ?: brokeOff(error)
        }

        override fun onRenderedFirstFrame() { hasPicture = true }
        override fun onTracksChanged(tracks: Tracks) {
            if (isWebStage) return
            texts = tracks.list(C.TRACK_TYPE_TEXT)
            audios = tracks.list(C.TRACK_TYPE_AUDIO)
            embeddedVideos = tracks.videoList()
            refreshTrackOptions()
            chooseAgain()
        }
        override fun onVideoSizeChanged(size: VideoSize) { if (size.width > 0) videoSize = size }
    }

    init {
        player.setAudioAttributes(AudioAttributes.Builder().setUsage(C.USAGE_MEDIA).setContentType(C.AUDIO_CONTENT_TYPE_MOVIE).build(), true)
        player.addListener(listener)
        // Buttons on a headset, a watch or the picture-in-picture window
        val remote = object : ForwardingPlayer(player) {
            private val hasNext get() = next != null
            override fun getAvailableCommands(): Player.Commands = super.getAvailableCommands().buildUpon()
                .addIf(Player.COMMAND_SEEK_TO_NEXT, hasNext).addIf(Player.COMMAND_SEEK_TO_NEXT_MEDIA_ITEM, hasNext).build()
            override fun isCommandAvailable(command: Int) = availableCommands.contains(command)
            override fun seekToNext() = playNext()
            override fun seekToNextMediaItem() = playNext()
        }
        session = MediaSession.Builder(context.applicationContext, remote).setId(UUID.randomUUID().toString()).build()
        viewModelScope.launch { while (isActive) { delay(250); tick() } }
    }

    // ---------------------------------------------------------------- opening

    /** Called whenever the page appears; does nothing when it already plays that. */
    fun open(ref: TitleRef, season: Int?, episode: Int?) {
        // Always for a page that has just been opened, never for one that lies below it
        val code = if (request == null) Party.take(ref) else null
        val asked = Triple(ref, season, episode)
        if (asked == request) return
        val again = request != null
        if (again) { saveNow(); party.leave() }
        request = asked
        this.ref = ref
        isFinished = false
        begin { load(ref, season, episode, code, restore = !again) }
    }

    private fun begin(block: suspend () -> Unit) {
        work?.cancel()
        opening = null
        sniffUrl = null
        sniffAttempt++
        stopWaitingForNetwork()
        work = viewModelScope.launch { block() }
    }

    private fun buildSources(d: TitleDetail): List<PlaybackSource> {
        val preferredKey = if (party.isOn) PreferredServer.DIRECT.key else container.prefs.preferredServerKey.value
        val ordered = PlaybackSources.forTitle(d, preferredKey)
        if (d.isAnime && dub && ordered.firstOrNull() is PlaybackSource.Direct) {
            val dubbed = ordered.firstOrNull { it is PlaybackSource.Direct && it.audio == PlaybackSource.AUDIO_DUB }
            if (dubbed != null) return listOf(dubbed) + ordered.filter { it != dubbed }
        }
        return ordered
    }

    private suspend fun load(ref: TitleRef, askedSeason: Int?, askedEpisode: Int?, code: String?, restore: Boolean) = coroutineScope {
        phase = Phase.FINDING
        trouble = null
        isWebStage = false
        webUrl = null
        webAttempt++
        sniffUrl = null
        sniffAttempt++
        nativeFromEmbed = null
        triedAll = false
        triedServers.clear()
        extraSubtitles = emptyList()
        subtitleSearchBusy = false
        subtitleSearchMessage = null
        sources = emptyList()
        activeSource = null
        cine.stop()
        seasons.clear()
        prefetch?.cancel(); prefetch = null; prefetched = null
        position = 0; duration = 0; episodeName = null; next = null
        trailer = null; hasPicture = false
        detail = container.catalog.cachedTitle(ref)
        val place = async { try { container.api.savedPlace(ref) } catch (e: CancellationException) { throw e } catch (_: Exception) { null } }
        val d = detail ?: try { container.catalog.title(ref) } catch (e: CancellationException) { throw e } catch (e: Exception) {
            place.cancel()
            trouble = e.friendly()
            phase = Phase.TROUBLE
            return@coroutineScope
        }
        detail = d
        val p = place.await()
        var from: Long
        if (d.isSeries) {
            // The system may have closed the app in the background, some episodes after the one that was asked for
            val kept = if (restore) saved.get<Int>("episode") else null
            val first = d.seasons?.firstOrNull { it.n > 0 } ?: d.seasons?.first()
            val e = kept ?: askedEpisode ?: p?.e ?: first?.start ?: 1
            var s = (if (kept != null) saved.get<Int>("season") else askedSeason) ?: (if (askedEpisode == null || p?.e == askedEpisode) p?.s else null) ?: first?.n ?: 1
            if (d.isAnime) s = EpisodeNavigator.animeTab(d, e) ?: s
            val same = p != null && p.e == e && (d.isAnime || p.s == s)
            from = if (same) resumeAt(p?.t, p?.d) else 0
            setPlace(s, e)
        } else {
            from = resumeAt(p?.t, p?.d)
            setPlace(null, null)
        }
        if (code != null) try {
            party.join(code)
            changeSpeed(1f)
            val at = party.place
            if (d.isSeries && at != null && at != this@PhonePlayerViewModel.place) setPlace(if (d.isAnime) EpisodeNavigator.animeTab(d, at.second) ?: 1 else at.first, at.second)
            from = (party.target * 1000).toLong()
        } catch (e: CancellationException) { throw e } catch (e: Exception) {
            party.say(if (e is ApiException && e.body.error.contains(' ')) e.body.error else e.friendly())
        }
        sources = buildSources(d)
        find(from)
    }

    private fun setPlace(s: Int?, e: Int?) {
        season = s; episode = e
        saved["season"] = s; saved["episode"] = e
        episodeName = null
        next = null
        infoJob?.cancel()
        val d = detail ?: return
        if (!d.isSeries || s == null || e == null) return
        infoJob = viewModelScope.launch {
            val names = episodes(s).getOrNull()
            episodeName = names?.firstOrNull { it.n == e }?.name?.takeIf { it.isNotBlank() && it != "Episode $e" }
            showMetadata()
            // Only offer an episode that is out; when that can't be found out, trust the count
            val n = EpisodeNavigator.next(d, s, e) ?: return@launch
            val list = if (n.season == s) names else n.season?.let { episodes(it).getOrNull() }
            next = n.takeIf { list?.firstOrNull { it.n == n.episode }?.aired != false }
        }
    }

    suspend fun episodes(s: Int): Result<List<Episode>> {
        seasons[s]?.let { return Result.success(it) }
        val r = ref ?: return Result.success(emptyList())
        val d = detail ?: return Result.success(emptyList())
        return try { Result.success(container.catalog.episodes(r, d, s).also { if (it.isNotEmpty() && ref == r) seasons[s] = it }) }
        catch (e: CancellationException) { throw e } catch (e: Exception) { Result.failure(e) }
    }

    // ---------------------------------------------------------------- finding a stream / switching servers

    private suspend fun find(from: Long, preferred: PlaybackSource? = activeSource) {
        triedServers.clear()
        triedAll = false
        val first = preferred?.takeIf { it in sources } ?: sources.firstOrNull() ?: return fail(null)
        startSource(first, from, forceAll = false)
    }

    private suspend fun startSource(source: PlaybackSource, from: Long, forceAll: Boolean) {
        resumeTargetMs = from.coerceAtLeast(0)
        activeSource = source
        triedServers += source.id
        nativeFromEmbed = null
        isWebStage = false
        webUrl = null
        webAttempt++
        sniffUrl = null
        sniffAttempt++
        phase = Phase.FINDING
        trouble = null
        position = resumeTargetMs; duration = 0; buffered = 0; savedPosition = -1
        markers = emptyList(); skip = null; ended = false
        hideCard(); cardDismissed = false
        allCandidates = emptyList()
        activeCandidate = null
        embeddedVideos = emptyList()
        candidates.clear()
        refreshTrackOptions()
        cine.stop()
        when (source) {
            is PlaybackSource.Direct -> startDirect(source, resumeTargetMs, forceAll)
            is PlaybackSource.Embed -> startEmbedSniff(source, resumeTargetMs)
        }
    }

    private suspend fun startDirect(source: PlaybackSource.Direct, from: Long, forceAll: Boolean) {
        val d = detail ?: return fail(null)
        if (d.isAnime) {
            val pref = takePrefetched(source.audio)
            val primaryDub = source.audio == PlaybackSource.AUDIO_DUB
            val resolved = if (pref != null) {
                Result.success(source to pref)
            } else {
                try {
                    val primary = resolveAnimeVersion(d, primaryDub, season, episode)
                    if (primary.isNotEmpty()) {
                        Result.success(source to primary)
                    } else {
                        val otherDub = !primaryDub
                        val altSource = sources.firstOrNull {
                            it is PlaybackSource.Direct && it.audio == if (otherDub) PlaybackSource.AUDIO_DUB else PlaybackSource.AUDIO_SUB
                        } ?: PlaybackSource.Direct(if (otherDub) PlaybackSource.AUDIO_DUB else PlaybackSource.AUDIO_SUB, anime = true)
                        triedServers += altSource.id
                        val fallback = resolveAnimeVersion(d, otherDub, season, episode)
                        if (fallback.isNotEmpty()) {
                            party.say(if (primaryDub) "No dub for this episode. Playing with subtitles." else "Only the dub is available for this episode.")
                            Result.success(altSource to fallback)
                        } else {
                            Result.success(source to emptyList())
                        }
                    }
                } catch (e: CancellationException) {
                    throw e
                } catch (e: Exception) {
                    Result.failure(e)
                }
            }
            if (resolved.isFailure) {
                val ex = resolved.exceptionOrNull() as? Exception
                if (ex != null && isOffline(ex)) return showLost()
                return fallbackNextSource(from, ex?.let(::streamTrouble))
            }
            val (actualSource, found) = resolved.getOrThrow()
            if (found.isEmpty()) return fallbackNextSource(from, null)
            activeSource = actualSource
            allCandidates = found
            refreshTrackOptions()
            if (openCandidates(prioritizeCandidates(found, preferredQuality = preferredQuality), from, SystemClock.elapsedRealtime() + OPEN_MS)) return
            if (broke?.isConnection == true && connectivity?.activeNetwork == null) return showLost()
            return fallbackNextSource(from, "The server found a stream, but it doesn’t start. Try again later.")
        }

        // Movies & series: quick direct search first, then ?all=1 extended search before falling back to embeds.
        var errorText: String? = null
        var shouldTryAll = forceAll
        if (!forceAll) {
            val pref = takePrefetched(source.audio)
            val quick = if (pref != null) Result.success(pref) else fetchMedia(d, source, all = false, timeoutMs = QUICK_FIND_MS)
            if (quick.isFailure) {
                val ex = quick.exceptionOrNull() as? Exception
                if (ex != null && isOffline(ex)) return showLost()
                errorText = ex?.let(::streamTrouble)
                // 502 upstream_unavailable means the quick providers had nothing — try ?all=1.
                if (errorText == null) shouldTryAll = true
            } else {
                val streams = quick.getOrThrow()
                if (streams.isNotEmpty()) {
                    allCandidates = streams
                    refreshTrackOptions()
                    if (openCandidates(prioritizeCandidates(streams, preferredAudioLang, preferredQuality), from, SystemClock.elapsedRealtime() + OPEN_MS)) return
                    if (broke?.isConnection == true && connectivity?.activeNetwork == null) return showLost()
                    errorText = "The server found a stream, but it doesn’t start. Try again later."
                    shouldTryAll = true
                } else {
                    shouldTryAll = true
                }
            }
        }
        if (shouldTryAll && (forceAll || !triedAll)) {
            triedAll = true
            val extended = fetchMedia(d, source, all = true, timeoutMs = ALL_FIND_MS)
            if (extended.isFailure) {
                val ex = extended.exceptionOrNull() as? Exception
                if (ex != null && isOffline(ex)) return showLost()
                errorText = ex?.let(::streamTrouble) ?: errorText
            } else {
                val streams = extended.getOrThrow()
                if (streams.isNotEmpty()) {
                    allCandidates = streams
                    refreshTrackOptions()
                    if (openCandidates(prioritizeCandidates(streams, preferredAudioLang, preferredQuality), from, SystemClock.elapsedRealtime() + OPEN_MS)) return
                    if (broke?.isConnection == true && connectivity?.activeNetwork == null) return showLost()
                    errorText = "The server found a stream, but it doesn’t start. Try again later."
                }
            }
        }
        fallbackNextSource(from, errorText)
    }

    private fun startEmbedSniff(source: PlaybackSource.Embed, from: Long) {
        val d = detail ?: return fail(null)
        val audioParam = if (d.isAnime) (if (dub) "en" else "ja") else null
        val url = EmbedUrls.build(source.option, season, episode, from / 1000, forWebView = false, audio = audioParam)
        if (url == null) {
            begin { fallbackNextSource(from, "${source.label} can’t play this title.") }
            return
        }
        sniffAttempt++
        sniffUrl = url
    }

    /** Result of Stage A, delivered by [SnifferHost]. */
    fun onSniffed(forAttempt: Int, stream: ResolvedStream?) {
        if (forAttempt != sniffAttempt) return
        val source = activeSource as? PlaybackSource.Embed ?: return
        sniffUrl = null
        if (stream == null) {
            onSniffFailed(forAttempt)
            return
        }
        val from = resumeTargetMs
        nativeFromEmbed = source
        allCandidates = listOf(stream)
        refreshTrackOptions()
        begin {
            if (openStream(stream, from, 12_000L)) return@begin
            if (broke?.isConnection == true && connectivity?.activeNetwork == null) showLost()
            else enterWebStage(source, from)
        }
    }

    /** Stage A timed out or captured nothing — promote this embed to Stage B (shielded WebView). */
    fun onSniffFailed(forAttempt: Int = sniffAttempt) {
        if (forAttempt != sniffAttempt) return
        val source = activeSource as? PlaybackSource.Embed ?: return
        sniffUrl = null
        enterWebStage(source, resumeTargetMs)
    }

    private fun enterWebStage(source: PlaybackSource.Embed, from: Long) {
        val d = detail ?: return fail(null)
        val audioParam = if (d.isAnime) (if (dub) "en" else "ja") else null
        val url = EmbedUrls.build(source.option, season, episode, from / 1000, forWebView = true, audio = audioParam)
        if (url == null) {
            begin { fallbackNextSource(from, "${source.label} can’t play this title.") }
            return
        }
        cine.stop()
        sniffUrl = null
        sniffAttempt++
        nativeFromEmbed = null
        isWebStage = true
        webAttempt++
        webUrl = url
        position = from.coerceAtLeast(0)
        duration = 0
        buffered = 0
        savedPosition = -1
        texts = emptyList()
        audios = emptyList()
        embeddedVideos = emptyList()
        allCandidates = emptyList()
        activeCandidate = null
        refreshTrackOptions()
        markers = emptyList()
        skip = null
        ended = false
        hideCard()
        cardDismissed = false
        hasPicture = true
        isGoing = true
        isBuffering = false
        phase = Phase.PLAYING
    }

    /** Switches manually to [source] while keeping the current playback position. */
    fun switchSource(source: PlaybackSource) {
        val at = position
        saveNow()
        triedServers.clear()
        if (source is PlaybackSource.Direct && detail?.isAnime == true) {
            val nextDub = source.audio == PlaybackSource.AUDIO_DUB
            dub = nextDub
            prefs.edit { putBoolean("dub", nextDub) }
            prefetch?.cancel(); prefetch = null; prefetched = null
        }
        if (party.isOn && source is PlaybackSource.Embed) {
            party.say("${source.label} can’t sync watch parties.")
        }
        begin { startSource(source, at, forceAll = false) }
    }

    /** Runs Direct's extended `?all=1` provider search for movies/series. */
    fun tryAllSources() {
        val d = detail ?: return
        if (d.isAnime) return
        val direct = sources.filterIsInstance<PlaybackSource.Direct>().firstOrNull() ?: return
        val at = position
        saveNow()
        triedAll = true
        triedServers.clear()
        begin { startSource(direct, at, forceAll = true) }
    }

    private suspend fun fallbackNextSource(from: Long, why: String?) {
        val nextSource = sources.firstOrNull { it.id !in triedServers }
        if (nextSource != null) {
            if (party.isOn && nextSource is PlaybackSource.Embed) {
                party.say("${nextSource.label} can’t sync watch parties.")
            }
            startSource(nextSource, from, forceAll = false)
        } else {
            fail(why)
        }
    }

    private suspend fun fetchMedia(d: TitleDetail, source: PlaybackSource.Direct, all: Boolean, timeoutMs: Long): Result<List<ResolvedStream>> =
        try {
            val res = withTimeoutOrNull(timeoutMs) {
                resolver.resolve(
                    detail = d,
                    source = source,
                    season = season,
                    episode = episode,
                    all = all,
                    quality = preferredQuality,
                    audioLang = preferredAudioLang,
                    subLang = preferredSubLang,
                )
            }
            if (res == null) Result.failure(SocketTimeoutException()) else Result.success(res)
        } catch (e: CancellationException) {
            throw e
        } catch (e: Exception) {
            Result.failure(e)
        }

    private suspend fun resolveAnimeVersion(d: TitleDetail, dubbed: Boolean, s: Int?, e: Int?): List<ResolvedStream> {
        val src = PlaybackSource.Direct(if (dubbed) PlaybackSource.AUDIO_DUB else PlaybackSource.AUDIO_SUB, anime = true)
        return try {
            withTimeoutOrNull(ALL_FIND_MS) {
                resolver.resolve(
                    detail = d,
                    source = src,
                    season = s,
                    episode = e,
                    quality = preferredQuality,
                    subLang = preferredSubLang,
                )
            } ?: throw SocketTimeoutException()
        } catch (ex: ApiException) {
            if (streamTrouble(ex) == null) emptyList() else throw ex
        }
    }

    private fun isOffline(e: Exception): Boolean =
        connectivity != null && connectivity.activeNetwork == null &&
            (e is UnknownHostException || e is ConnectException || e is SocketTimeoutException)

    private fun showLost() {
        cine.stop()
        sniffUrl = null
        sniffAttempt++
        isWebStage = false
        webUrl = null
        webAttempt++
        phase = Phase.LOST
        hideCard()
        waitForNetwork()
    }

    /** [why] null = no server has a stream. */
    private fun fail(why: String?) {
        cine.stop()
        sniffUrl = null
        sniffAttempt++
        isWebStage = false
        webUrl = null
        webAttempt++
        trouble = why
        phase = if (why == null) Phase.NO_STREAM else Phase.TROUBLE
        findTrailer()
    }

    private fun findTrailer() {
        val r = ref ?: return
        if (trailer != null) return
        viewModelScope.launch {
            val key = try { container.api.titlePage(r).trailer } catch (e: CancellationException) { throw e } catch (_: Exception) { null }
            if (ref == r) trailer = key
        }
    }

    private suspend fun openCandidates(list: List<ResolvedStream>, from: Long, until: Long): Boolean {
        candidates = ArrayDeque(list)
        return openFirst(from, until)
    }

    private suspend fun openFirst(from: Long, until: Long): Boolean {
        while (candidates.isNotEmpty()) {
            val left = until - SystemClock.elapsedRealtime()
            if (left <= 500) return false
            if (openStream(candidates.removeFirst(), from, minOf(left, 12_000L))) return true
        }
        return false
    }

    /** True once it can really play. */
    private suspend fun openStream(stream: ResolvedStream, from: Long, patience: Long): Boolean {
        val effective = if (extraSubtitles.isEmpty()) stream else stream.copy(subtitles = (stream.subtitles + extraSubtitles).distinctBy { it.url })
        cine.stop()
        isWebStage = false
        webUrl = null
        hasPicture = false; mustChoose = true; broke = null
        val done = CompletableDeferred<Boolean>()
        opening = done
        cine.play(effective, if (party.isOn) (party.target * 1000).toLong() else from)
        if (party.isOn || isStopped) player.pause()
        showMetadata()
        val ok = withTimeoutOrNull(patience) { done.await() } == true
        if (opening === done) opening = null
        if (!ok) return false
        activeCandidate = effective
        refreshTrackOptions()
        val d = player.duration.coerceAtLeast(0)
        // This copy is shorter than the one the viewer left
        if (d > 0 && player.currentPosition > d - 5_000) player.seekTo(0)
        duration = d
        position = player.currentPosition
        phase = Phase.PLAYING
        // Sound without a picture, or no screen to draw on: don't wait for ever
        if (!hasPicture) viewModelScope.launch { delay(1_500); if (player.currentMediaItem != null && phase == Phase.PLAYING && !isWebStage) hasPicture = true }
        if (party.isOn) party.loaded()
        findMarkers(d)
        return true
    }

    private fun findMarkers(durationMs: Long) {
        val d = detail ?: return
        val s = season; val e = episode
        if (durationMs <= 0 || markers.isNotEmpty()) return
        viewModelScope.launch {
            val m = try { container.api.skipMarkers(d, s, e, durationMs) } catch (x: CancellationException) { throw x } catch (_: Exception) { return@launch }
            if (detail === d && s == season && e == episode) markers = m
        }
    }

    private fun showMetadata() {
        val item = player.currentMediaItem ?: return
        val d = detail ?: return
        val art = d.item.backdropUrl ?: d.item.posterUrl
        val m = MediaMetadata.Builder().setTitle(d.item.title).setArtist(subtitle).setArtworkUri(container.resolve(art)?.let(Uri::parse)).build()
        if (item.mediaMetadata != m) player.replaceMediaItem(player.currentMediaItemIndex, item.buildUpon().setMediaMetadata(m).build())
    }

    /** It stopped halfway. */
    private fun brokeOff(error: PlaybackException) {
        if (phase != Phase.PLAYING || isWebStage) return
        val at = position
        saveNow()
        if (error.isConnection) {
            showLost()
            return
        }
        val embed = nativeFromEmbed
        if (embed != null && activeSource == embed) {
            enterWebStage(embed, at)
            return
        }
        // Go on at the same moment with the next stream; addresses also run out, so then ask for new ones, once a minute at most
        begin {
            phase = Phase.FINDING
            position = at
            if (openFirst(at, SystemClock.elapsedRealtime() + OPEN_MS)) return@begin
            val now = SystemClock.elapsedRealtime()
            val cur = activeSource
            if (cur is PlaybackSource.Direct && (now - refoundAt > 60_000 || refoundAt == 0L)) {
                refoundAt = now
                startSource(cur, at, forceAll = false)
            } else {
                fallbackNextSource(at, "The server found a stream, but it doesn’t start. Try again later.")
            }
        }
    }

    private val PlaybackException.isConnection get() = errorCode == PlaybackException.ERROR_CODE_IO_NETWORK_CONNECTION_FAILED || errorCode == PlaybackException.ERROR_CODE_IO_NETWORK_CONNECTION_TIMEOUT

    private fun waitForNetwork() {
        if (connectivity == null || connectivity.activeNetwork != null) return
        val c = object : ConnectivityManager.NetworkCallback() {
            override fun onAvailable(network: Network) { viewModelScope.launch { delay(700); if (phase == Phase.LOST && !isStopped) retry() } }
        }
        waitingForNetwork = c
        runCatching { connectivity.registerDefaultNetworkCallback(c) }.onFailure { waitingForNetwork = null }
    }

    private fun stopWaitingForNetwork() {
        waitingForNetwork?.let { c -> runCatching { connectivity?.unregisterNetworkCallback(c) } }
        waitingForNetwork = null
    }

    fun retry() {
        val r = request ?: return
        if (detail == null) begin { load(r.first, r.second, r.third, null, restore = true) }
        else { val at = position; val target = activeSource; begin { find(at, target) } }
    }

    // ---------------------------------------------------------------- WebView (Stage B) callbacks

    fun onWebProgress(positionSeconds: Double, durationSeconds: Double) {
        if (!isWebStage) return
        position = (positionSeconds * 1000).toLong().coerceAtLeast(0L)
        duration = (durationSeconds * 1000).toLong().coerceAtLeast(0L)
    }

    fun onWebEnded() {
        if (!isWebStage || ended) return
        onEnded()
    }

    // ---------------------------------------------------------------- buttons

    val isPlaying: Boolean get() = phase == Phase.PLAYING && !isWebStage
    fun toggle() {
        if (!isPlaying) return
        if (player.playbackState == Player.STATE_ENDED) { seekTo(0); player.play() } else if (player.playWhenReady) player.pause() else player.play()
    }
    fun pause() { if (!isWebStage) player.pause() }
    fun seekBy(ms: Long) { if (isPlaying) seekTo(player.currentPosition + ms) }
    fun seekTo(ms: Long) {
        if (!isPlaying) return
        ended = false
        cardUntil = null
        player.seekTo(ms.coerceIn(0, if (duration > 0) duration else Long.MAX_VALUE))
        position = player.currentPosition
    }

    /** A party only stays together at normal speed. */
    fun changeSpeed(value: Float) { speed = if (party.isOn) 1f else value; player.setPlaybackSpeed(speed) }

    /** Twice as fast for as long as a finger rests on the picture. */
    fun fast(on: Boolean): Boolean {
        if (isWebStage) return false
        if (on && (!player.isPlaying || party.isOn)) return false
        if (on == isFast) return false
        isFast = on
        player.setPlaybackSpeed(if (on) 2f else speed)
        return on
    }

    fun skipNow() {
        val m = skip ?: return
        skip = null
        seekTo((m.end * 1000).toLong())
    }

    fun startParty() {
        if (party.isOn) return
        changeSpeed(1f)
        if (activeSource is PlaybackSource.Embed) {
            party.say("${activeSource?.label ?: "This server"} can’t sync watch parties.")
        }
        viewModelScope.launch {
            try { party.start() } catch (e: CancellationException) { throw e } catch (e: Exception) { party.say(if (e is ApiException && e.body.error.contains(' ')) e.body.error else e.friendly()) }
        }
    }

    fun chooseDub(on: Boolean) {
        if (on == dub) return
        dub = on
        prefs.edit { putBoolean("dub", on) }
        prefetch?.cancel(); prefetch = null; prefetched = null
        saveNow()
        val at = position
        val d = detail
        val target = if (d?.isAnime == true && activeSource is PlaybackSource.Direct) {
            sources.firstOrNull {
                it is PlaybackSource.Direct && it.audio == if (on) PlaybackSource.AUDIO_DUB else PlaybackSource.AUDIO_SUB
            } ?: activeSource
        } else activeSource
        triedServers.clear()
        begin {
            if (target != null) startSource(target, at, forceAll = false)
            else find(at)
        }
    }

    /** [id] from [Track.id]; null = no subtitles. The language is kept for the next episodes. */
    fun choose(type: Int, id: String?) {
        val name = (if (type == C.TRACK_TYPE_TEXT) texts else audios).firstOrNull { it.id == id }?.label
        if (name == null) wanted -= type else wanted[type] = name
        if (type == C.TRACK_TYPE_TEXT && id == null) {
            preferredSubLang = null
            prefs.edit { remove("sub_lang") }
        }
        select(type, id)
    }

    fun isSourceAudioSelected(option: SourceAudioOption): Boolean {
        val activeKey = activeCandidate?.let(::streamAudioKey)
        if (activeKey != null) return activeKey == option.key
        return preferredAudioLang?.trim()?.lowercase(Locale.ROOT) == option.key
    }

    /** Switches playback to the best candidate matching [option]'s server audio language at the current position. */
    fun switchSourceAudio(option: SourceAudioOption) {
        if (isWebStage || isSourceAudioSelected(option)) return
        val at = if (phase == Phase.PLAYING) player.currentPosition else position
        val previousCandidate = activeCandidate
        val previousAudioLang = preferredAudioLang
        val isAnime = detail?.isAnime == true
        saveNow()
        val langPref = option.language?.takeIf { it.isNotBlank() } ?: option.label
        if (!isAnime) {
            preferredAudioLang = langPref
            prefs.edit { putString("audio_lang", langPref) }
        }
        val matching = buildList {
            add(option.candidate)
            allCandidates
                .filter { it != option.candidate && streamAudioKey(it) == option.key }
                .sortedByDescending { if (qualityMatches(it.quality, preferredQuality)) 1 else 0 }
                .let(::addAll)
        }
        val fallbacks = allCandidates.filter { it !in matching }
        begin {
            phase = Phase.FINDING
            position = at
            val switched = openCandidates(matching, at, SystemClock.elapsedRealtime() + OPEN_MS)
            if (switched) {
                candidates = ArrayDeque(candidates.toList() + fallbacks)
                return@begin
            }
            if (!isAnime) {
                preferredAudioLang = previousAudioLang
                prefs.edit {
                    if (previousAudioLang == null) remove("audio_lang") else putString("audio_lang", previousAudioLang)
                }
            }
            if (previousCandidate != null) {
                openStream(previousCandidate, at, 12_000L)
            }
            refreshTrackOptions()
            showNotice("Couldn’t switch to ${option.label}.")
        }
    }

    /** Selects Auto, an embedded video track override, or a server StreamSource quality at the current position. */
    fun switchQuality(option: QualityOption) {
        if (isWebStage) return
        if (option.id == QualityOption.AUTO_ID) {
            preferredQuality = null
            prefs.edit { remove("quality") }
            player.trackSelectionParameters = player.trackSelectionParameters.buildUpon()
                .setTrackTypeDisabled(C.TRACK_TYPE_VIDEO, false)
                .clearOverridesOfType(C.TRACK_TYPE_VIDEO)
                .build()
            refreshTrackOptions()
            return
        }
        option.trackId?.let { trackId ->
            preferredQuality = option.label
            prefs.edit { putString("quality", option.label) }
            applyVideoTrackOverride(trackId)
            refreshTrackOptions()
            return
        }
        val targetCandidate = option.sourceCandidate ?: return
        val at = if (phase == Phase.PLAYING) player.currentPosition else position
        val previousCandidate = activeCandidate
        val previousPreferred = preferredQuality
        val currentAudioKey = activeCandidate?.let(::streamAudioKey) ?: preferredAudioLang?.trim()?.lowercase(Locale.ROOT)
        saveNow()
        preferredQuality = option.label
        prefs.edit { putString("quality", option.label) }
        refreshTrackOptions()
        val matching = buildList {
            add(targetCandidate)
            allCandidates
                .filter { it != targetCandidate && qualityMatches(it.quality, option.label) }
                .sortedByDescending { if (streamAudioMatches(it, currentAudioKey)) 1 else 0 }
                .let(::addAll)
        }
        val fallbacks = allCandidates.filter { it !in matching }
        begin {
            phase = Phase.FINDING
            position = at
            val switched = openCandidates(matching, at, SystemClock.elapsedRealtime() + OPEN_MS)
            if (switched) {
                candidates = ArrayDeque(candidates.toList() + fallbacks)
                return@begin
            }
            preferredQuality = previousPreferred
            prefs.edit {
                if (previousPreferred == null) remove("quality") else putString("quality", previousPreferred)
            }
            if (previousCandidate != null) {
                openStream(previousCandidate, at, 12_000L)
            }
            refreshTrackOptions()
            showNotice("Couldn’t switch to ${option.label}.")
        }
    }

    /** Queries /api/v1/subtitles and merges newly found tracks into the active player item. */
    fun findOnlineSubtitles(lang: String = "en") {
        val d = detail ?: return
        if (subtitleSearchBusy || isWebStage) return
        val item = d.item
        val mode = when {
            d.isAnime -> "anime"
            d.isSeries -> "tv"
            else -> "movies"
        }
        val tmdbId = item.tmdbId ?: item.imdbId
        subtitleSearchBusy = true
        subtitleSearchMessage = null
        viewModelScope.launch {
            try {
                val res = container.api.subtitles(
                    mode = mode,
                    title = item.title.takeIf { it.isNotBlank() },
                    tmdbId = tmdbId,
                    season = if (d.isSeries && !d.isAnime) season ?: 1 else null,
                    episode = if (d.isSeries) episode ?: 1 else null,
                    lang = lang,
                )
                if (!res.configured) {
                    subtitleSearchMessage = "Online subtitle search isn't set up"
                    return@launch
                }
                val fetched = res.subtitles.mapNotNull { s ->
                    if (SniffRules.isPreviewSubtitle(s.url)) return@mapNotNull null
                    val resolved = container.apiClient.resolve(s.url)?.takeUnless(SniffRules::isPreviewSubtitle)
                        ?: return@mapNotNull null
                    val baseLabel = s.label?.takeIf { it.isNotBlank() }
                        ?: s.lang?.takeIf { it.isNotBlank() }
                        ?: res.lang.uppercase(Locale.US)
                    val label = s.providerName?.takeIf { it.isNotBlank() && !baseLabel.contains(it, ignoreCase = true) }
                        ?.let { "$baseLabel · $it" }
                        ?: baseLabel
                    SubtitleTrack(resolved, label, s.default)
                }
                val existingUrls = (activeCandidate?.subtitles.orEmpty() + extraSubtitles).map { it.url }.toSet()
                val added = fetched.filter { it.url !in existingUrls }
                if (added.isEmpty()) {
                    subtitleSearchMessage = "No extra subtitles found"
                    return@launch
                }
                extraSubtitles = extraSubtitles + added
                val first = added.first()
                preferredSubLang = lang
                prefs.edit { putString("sub_lang", lang) }
                mergeSubtitlesIntoCurrentPlayer(extraSubtitles, selectUrl = first.url, selectLabel = first.label)
                subtitleSearchMessage = if (added.size == 1) "Added ${first.label ?: "1 subtitle"}" else "Added ${added.size} subtitles"
            } catch (e: CancellationException) {
                throw e
            } catch (e: Exception) {
                subtitleSearchMessage = e.friendly()
            } finally {
                subtitleSearchBusy = false
            }
        }
    }

    private fun mergeSubtitlesIntoCurrentPlayer(added: List<SubtitleTrack>, selectUrl: String?, selectLabel: String?) {
        val currentItem = player.currentMediaItem ?: return
        if (isWebStage) return
        val at = player.currentPosition.coerceAtLeast(0L)
        val wasPlaying = player.playWhenReady
        val merged = (activeCandidate?.subtitles.orEmpty() + added).distinctBy { it.url }
        activeCandidate = activeCandidate?.copy(subtitles = merged)
        val configs = merged.map { t ->
            MediaItem.SubtitleConfiguration.Builder(Uri.parse(t.url))
                .setMimeType(if (t.url.contains(".srt", ignoreCase = true)) MimeTypes.APPLICATION_SUBRIP else MimeTypes.TEXT_VTT)
                .setLabel(t.label)
                .setSelectionFlags(if (selectUrl != null) { if (t.url == selectUrl) C.SELECTION_FLAG_DEFAULT else 0 } else { if (t.isDefault) C.SELECTION_FLAG_DEFAULT else 0 })
                .build()
        }
        if (selectLabel != null) {
            wanted[C.TRACK_TYPE_TEXT] = selectLabel
            mustChoose = true
            player.trackSelectionParameters = player.trackSelectionParameters.buildUpon()
                .setTrackTypeDisabled(C.TRACK_TYPE_TEXT, false)
                .build()
        }
        val updated = currentItem.buildUpon().setSubtitleConfigurations(configs).build()
        player.setMediaItem(updated, at)
        player.prepare()
        player.playWhenReady = wasPlaying
    }

    private fun refreshTrackOptions() {
        sourceAudios = buildSourceAudios(allCandidates, preferredQuality)
        val activeAudioKey = activeCandidate?.let(::streamAudioKey) ?: preferredAudioLang?.trim()?.lowercase(Locale.ROOT)
        val built = buildQualities(embeddedVideos, allCandidates, preferredQuality, activeAudioKey)
        qualities = built
        activeQuality = built.firstOrNull { it.chosen }?.label ?: "Auto"
    }

    private fun showNotice(message: String) {
        noticeJob?.cancel()
        notice = message
        noticeJob = viewModelScope.launch {
            delay(3_000)
            if (notice == message) notice = null
        }
    }

    /** A new stream has its own tracks: take the language and quality picked before, if it has them. */
    private fun chooseAgain() {
        if (!mustChoose || (texts.isEmpty() && audios.isEmpty() && embeddedVideos.isEmpty())) return
        mustChoose = false
        for ((type, name) in wanted.toMap()) (if (type == C.TRACK_TYPE_TEXT) texts else audios).firstOrNull { it.label == name && !it.chosen }?.let { select(type, it.id) }
        val qKey = qualityKey(preferredQuality)
        if (qKey != null) {
            val match = qualities.firstOrNull { it.trackId != null && qualityMatches(it.label, qKey) }
            match?.trackId?.let(::applyVideoTrackOverride)
        }
    }

    private fun applyVideoTrackOverride(id: String) {
        val (g, t) = id.split(':').map { it.toInt() }
        val group = player.currentTracks.groups.getOrNull(g) ?: return
        player.trackSelectionParameters = player.trackSelectionParameters.buildUpon()
            .setTrackTypeDisabled(C.TRACK_TYPE_VIDEO, false)
            .setOverrideForType(TrackSelectionOverride(group.mediaTrackGroup, t))
            .build()
    }

    private fun select(type: Int, id: String?) {
        val b = player.trackSelectionParameters.buildUpon()
        if (id == null) b.setTrackTypeDisabled(type, true).clearOverridesOfType(type) else {
            val (g, t) = id.split(':').map { it.toInt() }
            val group = player.currentTracks.groups.getOrNull(g) ?: return
            b.setTrackTypeDisabled(type, false).setOverrideForType(TrackSelectionOverride(group.mediaTrackGroup, t))
            val language = group.getTrackFormat(t).language
            if (type == C.TRACK_TYPE_TEXT) {
                b.setPreferredTextLanguage(language)
                val clean = language?.takeIf { it.isNotBlank() && it != C.LANGUAGE_UNDETERMINED }
                if (clean != null) {
                    preferredSubLang = clean
                    prefs.edit { putString("sub_lang", clean) }
                }
            } else {
                b.setPreferredAudioLanguage(language)
                val clean = language?.takeIf { it.isNotBlank() && it != C.LANGUAGE_UNDETERMINED }
                if (clean != null && detail?.isAnime != true) {
                    preferredAudioLang = clean
                    prefs.edit { putString("audio_lang", clean) }
                }
            }
        }
        player.trackSelectionParameters = b.build()
    }

    private fun Tracks.videoList(): List<VideoTrackInfo> = buildList {
        groups.forEachIndexed { g, group ->
            if (group.type != C.TRACK_TYPE_VIDEO) return@forEachIndexed
            for (i in 0 until group.length) {
                if (!group.isTrackSupported(i)) continue
                val f = group.getTrackFormat(i)
                if (f.height <= 0) continue
                add(VideoTrackInfo(id = "$g:$i", height = f.height, bitrate = f.bitrate.coerceAtLeast(0), chosen = group.isTrackSelected(i)))
            }
        }
    }

    private fun Tracks.list(type: Int): List<Track> {
        val all = buildList {
            groups.forEachIndexed { g, group ->
                if (group.type != type) return@forEachIndexed
                for (i in 0 until group.length) {
                    if (!group.isTrackSupported(i)) continue
                    val f = group.getTrackFormat(i)
                    val language = f.language?.takeIf { it.isNotBlank() && it != C.LANGUAGE_UNDETERMINED }?.let { Locale.forLanguageTag(it).displayLanguage.ifBlank { it } }
                    val fallback = if (type == C.TRACK_TYPE_AUDIO) "Default" else "Track ${size + 1}"
                    add(Track("$g:$i", f.label ?: language ?: fallback, group.isTrackSelected(i)))
                }
            }
        }
        // The same language in several qualities is one choice
        return all.groupBy { it.label }.values.map { same -> same.firstOrNull { it.chosen } ?: same.first() }
    }

    // ---------------------------------------------------------------- episodes

    fun play(s: Int?, e: Int?) {
        saveNow()
        player.pause()
        extraSubtitles = emptyList()
        subtitleSearchBusy = false
        subtitleSearchMessage = null
        setPlace(s, e)
        prefetch?.cancel()
        if (!isPrefetched()) prefetched = null
        prefetch = null
        party.episodeChanged()
        val target = activeSource
        begin { find(0, target) }
    }

    fun playNext() { next?.let { play(it.season, it.episode) } }

    fun keepWatching() { cardDismissed = true; hideCard(); if (ended) isFinished = true }

    private fun hideCard() { showsNext = false; countdown = null; cardUntil = null }

    private fun isPrefetched() = prefetched?.first.let { it != null && it.season == season && it.episode == episode }
    private fun takePrefetched(audio: String): List<ResolvedStream>? =
        prefetched?.takeIf { isPrefetched() && it.second == audio }?.third.also { prefetched = null }

    private fun onEnded() {
        if (ended || phase != Phase.PLAYING) return
        ended = true
        if (duration > 0) position = duration
        saveNow()
        when {
            next == null || cardDismissed -> isFinished = true
            container.prefs.autoNext.value -> playNext()
            else -> { showsNext = true; countdown = null }
        }
    }

    // ---------------------------------------------------------------- while it plays

    private fun tick() {
        if (phase != Phase.PLAYING || ended) return
        if (!isWebStage) {
            position = player.currentPosition
            duration = player.duration.coerceAtLeast(0)
            buffered = player.bufferedPosition
        }
        val now = SystemClock.elapsedRealtime()
        val moving = if (isWebStage) isGoing && !isStopped else player.isPlaying
        if (moving && position >= 5_000 && now - recordedAt >= 5_000) {
            recordedAt = now
            history()?.let { h -> viewModelScope.launch { try { container.progress.record(profileId, h) } catch (e: CancellationException) { throw e } catch (_: Exception) { } } }
        }
        if (now - flushedAt >= 15_000) { flushedAt = now; container.progress.flushInBackground(profileId) }
        if (isWebStage) return

        val marker = markers.at(position)
        val n = next
        val curDirect = activeSource as? PlaybackSource.Direct
        if (n != null && !cardDismissed && duration > 30_000) {
            if (curDirect != null && prefetch == null && (position >= duration * 85 / 100 || duration - position <= 90_000)) {
                val d = detail
                if (d != null) prefetch = viewModelScope.launch {
                    try {
                        val streams = if (d.isAnime) resolveAnimeVersion(d, curDirect.audio == PlaybackSource.AUDIO_DUB, n.season, n.episode)
                        else resolver.resolve(
                            detail = d,
                            source = curDirect,
                            season = n.season,
                            episode = n.episode,
                            quality = preferredQuality,
                            audioLang = preferredAudioLang,
                            subLang = preferredSubLang,
                        )
                        if (streams.isNotEmpty()) prefetched = Triple(n, curDirect.audio, streams)
                    } catch (e: CancellationException) { throw e } catch (_: Exception) { }
                }
            }
            // In a party nobody's credits are cut short
            if (position >= cardFrom(duration, if (party.isOn) null else markers.firstOrNull { it.isCredits })) {
                val until = cardUntil(position, duration, cardUntil)
                cardUntil = until
                showsNext = true
                countdown = if (container.prefs.autoNext.value) secondsLeft(until, position) else null
                if (countdown == 0 && until < duration && player.isPlaying) return playNext()
            } else if (showsNext) hideCard()
        }
        skip = marker?.takeUnless { it.isCredits && showsNext }
    }

    private fun history(): HistoryRequest? {
        val d = detail ?: return null
        val key = d.historyKey() ?: return null
        val r = ref ?: return null
        return HistoryRequest(
            mediaType = key.type, mediaId = key.id, title = d.item.title, href = r.href, posterUrl = d.item.posterUrl,
            season = if (d.isSeries) season else null, episode = if (d.isSeries) episode else null,
            progressSeconds = position / 1000, durationSeconds = duration / 1000,
        )
    }

    /** Sends where the viewer is; finishes even when the player is closing. */
    private fun saveNow() {
        if (phase != Phase.PLAYING && phase != Phase.LOST) return
        if (phase == Phase.PLAYING && !ended && !isWebStage) position = player.currentPosition
        if (position < 5_000 || duration <= 0 || position == savedPosition) return
        savedPosition = position
        container.progress.saveNow(profileId, history())
    }

    fun onStop() {
        isStopped = true
        party.away = true // before the pause, which is not one for the others
        if (!isWebStage) player.pause()
        saveNow()
    }

    fun onStart() {
        if (!isStopped) return
        isStopped = false
        party.away = false
        if (phase == Phase.LOST && connectivity?.activeNetwork != null) retry()
    }

    override fun onCleared() {
        party.leave()
        saveNow()
        noticeJob?.cancel()
        sniffUrl = null
        sniffAttempt++
        webUrl = null
        webAttempt++
        isWebStage = false
        stopWaitingForNetwork()
        opening = null
        session?.release()
        session = null
        player.removeListener(listener)
        cine.release()
    }

    // ---------------------------------------------------------------- for the party

    override val href: String? get() = ref?.href
    override val isAnime: Boolean get() = isAnimeTitle
    override val place: Pair<Int, Int> get() = if (detail?.isSeries == true) (if (isAnimeTitle) 1 else season ?: 1) to (episode ?: 1) else 0 to 0
    override val follows: Boolean get() = !isWebStage && (phase == Phase.FINDING || phase == Phase.PLAYING)
    override val isReady: Boolean get() = !isWebStage && phase == Phase.PLAYING
    override val at: Double get() = (if (phase == Phase.PLAYING && !isWebStage) player.currentPosition else position) / 1000.0
    override val length: Double get() = duration / 1000.0
    override val isOn: Boolean get() = if (isWebStage) false else player.playWhenReady
    override val isMoving: Boolean get() = if (isWebStage) false else player.isPlaying
    override fun setOn(on: Boolean) { if (!isWebStage) player.playWhenReady = on }
    override fun jump(to: Double) { if (!isWebStage) seekTo((to * 1000).toLong()) }
    override fun goTo(season: Int, episode: Int) = play(if (isAnimeTitle) detail?.let { EpisodeNavigator.animeTab(it, episode) } ?: 1 else season, episode)

    private companion object {
        const val QUICK_FIND_MS = 20_000L
        const val ALL_FIND_MS = 30_000L
        const val OPEN_MS = 20_000L
    }
}
