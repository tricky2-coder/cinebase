@file:androidx.annotation.OptIn(androidx.media3.common.util.UnstableApi::class)

package com.cinebase.mobile.player

import android.content.Context
import android.net.ConnectivityManager
import android.net.Network
import android.net.Uri
import android.os.SystemClock
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableFloatStateOf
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
import androidx.media3.common.MediaMetadata
import androidx.media3.common.PlaybackException
import androidx.media3.common.Player
import androidx.media3.common.TrackSelectionOverride
import androidx.media3.common.Tracks
import androidx.media3.common.VideoSize
import androidx.media3.exoplayer.ExoPlayer
import androidx.media3.session.MediaSession
import com.cinebase.core.model.Episode
import com.cinebase.core.model.TitleDetail
import com.cinebase.core.model.TitleRef
import com.cinebase.core.network.ApiException
import com.cinebase.core.network.HistoryRequest
import com.cinebase.core.player.CinePlayer
import com.cinebase.core.player.DirectStreamResolver
import com.cinebase.core.player.EpisodeNavigator
import com.cinebase.core.player.EpisodeRef
import com.cinebase.core.player.PlaybackSource
import com.cinebase.core.player.ResolvedStream
import com.cinebase.mobile.BuildConfig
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
import java.util.Locale
import java.util.UUID

enum class Phase {
    /** Looking for a stream, or waiting for it to start. */
    FINDING,
    PLAYING,
    /** The connection broke halfway. */
    LOST,
    /** The server has no direct stream. */
    NO_STREAM,
    /** The title could not be loaded, or its streams don't play; see [PhonePlayerViewModel.trouble]. */
    TROUBLE,
}

data class Track(val id: String, val label: String, val chosen: Boolean)

/** Plays the server's own direct streams of one title and keeps track of where the viewer is. */
class PhonePlayerViewModel(
    context: Context,
    private val container: MobileContainer,
    private val profileId: Int,
    private val saved: SavedStateHandle,
) : ViewModel(), PartyPlayer {
    private val cine = CinePlayer(context, container.apiClient.mediaHttpClient)
    val player: ExoPlayer get() = cine.exoPlayer
    private val resolver = DirectStreamResolver(container.api, container.apiClient, "CineBase/${BuildConfig.VERSION_NAME} (Android)")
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
    /** Anime: the dubbed version is chosen. */
    var dub by mutableStateOf(prefs.getBoolean("dub", false)); private set
    var skip by mutableStateOf<SkipMarker?>(null); private set
    var showsNext by mutableStateOf(false); private set
    /** Seconds until the next episode starts by itself, null = it waits for a tap. */
    var countdown by mutableStateOf<Int?>(null); private set
    var videoSize by mutableStateOf(VideoSize.UNKNOWN); private set
    /** The film or the last episode is over: close the player. */
    var isFinished by mutableStateOf(false); private set

    private var ref: TitleRef? = null
    private var request: Triple<TitleRef, Int?, Int?>? = null
    private var work: Job? = null
    private var infoJob: Job? = null
    private var opening: CompletableDeferred<Boolean>? = null
    private var candidates = ArrayDeque<ResolvedStream>()
    private var refoundAt = 0L
    private var markers: List<SkipMarker> = emptyList()
    private var cardDismissed = false
    private var cardUntil: Long? = null
    private var ended = false
    private var prefetch: Job? = null
    private var prefetched: Pair<EpisodeRef, List<ResolvedStream>>? = null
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

    private val listener = object : Player.Listener {
        override fun onPlayWhenReadyChanged(playWhenReady: Boolean, reason: Int) {
            isGoing = playWhenReady
            if (!playWhenReady) saveNow()
        }

        override fun onPlaybackStateChanged(state: Int) {
            isBuffering = state == Player.STATE_BUFFERING
            val o = opening
            when (state) {
                Player.STATE_READY -> o?.complete(true)
                Player.STATE_ENDED -> if (o != null) o.complete(true) else onEnded()
            }
        }

        override fun onPlayerError(error: PlaybackException) { broke = error; opening?.complete(false) ?: brokeOff(error) }
        override fun onRenderedFirstFrame() { hasPicture = true }
        override fun onTracksChanged(tracks: Tracks) { texts = tracks.list(C.TRACK_TYPE_TEXT); audios = tracks.list(C.TRACK_TYPE_AUDIO); chooseAgain() }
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
        stopWaitingForNetwork()
        work = viewModelScope.launch { block() }
    }

    private suspend fun load(ref: TitleRef, askedSeason: Int?, askedEpisode: Int?, code: String?, restore: Boolean) = coroutineScope {
        phase = Phase.FINDING
        trouble = null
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

    // ---------------------------------------------------------------- finding a stream

    private suspend fun find(from: Long) {
        phase = Phase.FINDING
        trouble = null
        position = from; duration = 0; buffered = 0; savedPosition = -1
        markers = emptyList(); skip = null; ended = false
        hideCard(); cardDismissed = false
        candidates.clear()
        cine.stop()
        val found = try {
            withTimeoutOrNull(FIND_MS) { takePrefetched() ?: resolve(season, episode, tell = true) } ?: return fail(SLOW)
        } catch (e: CancellationException) { throw e } catch (e: Exception) { return fail(streamTrouble(e)) }
        if (found.isEmpty()) return fail(null)
        candidates = ArrayDeque(found)
        // Nobody waits longer than this, however many streams there are
        if (!openFirst(from, SystemClock.elapsedRealtime() + OPEN_MS)) wontPlay()
    }

    /** [why] null = the server has no stream. */
    private fun fail(why: String?) {
        cine.stop()
        trouble = why
        phase = if (why == null) Phase.NO_STREAM else Phase.TROUBLE
        findTrailer()
    }

    /** There were streams, but none of them started. */
    private fun wontPlay() {
        if (broke?.isConnection == true && connectivity?.activeNetwork == null) { cine.stop(); phase = Phase.LOST; waitForNetwork() }
        else fail("The server found a stream, but it doesn’t start. Try again later.")
    }

    private fun findTrailer() {
        val r = ref ?: return
        if (trailer != null) return
        viewModelScope.launch {
            val key = try { container.api.titlePage(r).trailer } catch (e: CancellationException) { throw e } catch (_: Exception) { null }
            if (ref == r) trailer = key
        }
    }

    private suspend fun resolve(s: Int?, e: Int?, tell: Boolean): List<ResolvedStream> {
        val d = detail ?: return emptyList()
        if (!d.isAnime) return resolver.resolve(d, PlaybackSource.Direct(), s, e)
        suspend fun version(dubbed: Boolean) = try {
            resolver.resolve(d, PlaybackSource.Direct(if (dubbed) PlaybackSource.AUDIO_DUB else PlaybackSource.AUDIO_SUB, anime = true), s, e)
        } catch (e: ApiException) { if (streamTrouble(e) == null) emptyList() else throw e }
        return version(dub).ifEmpty {
            // Rather the other version than none
            version(!dub).also { if (it.isNotEmpty() && tell) party.say(if (dub) "No dub for this episode. Playing with subtitles." else "Only the dub is available for this episode.") }
        }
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
        cine.stop()
        hasPicture = false; mustChoose = true; broke = null
        val done = CompletableDeferred<Boolean>()
        opening = done
        cine.play(stream, if (party.isOn) (party.target * 1000).toLong() else from)
        if (party.isOn || isStopped) player.pause()
        showMetadata()
        val ok = withTimeoutOrNull(patience) { done.await() } == true
        if (opening === done) opening = null
        if (!ok) return false
        val d = player.duration.coerceAtLeast(0)
        // This copy is shorter than the one the viewer left
        if (d > 0 && player.currentPosition > d - 5_000) player.seekTo(0)
        duration = d
        position = player.currentPosition
        phase = Phase.PLAYING
        // Sound without a picture, or no screen to draw on: don't wait for ever
        if (!hasPicture) viewModelScope.launch { delay(1_500); if (player.currentMediaItem != null && phase == Phase.PLAYING) hasPicture = true }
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
        if (phase != Phase.PLAYING) return
        val at = position
        saveNow()
        if (error.isConnection) {
            phase = Phase.LOST
            hideCard()
            waitForNetwork()
            return
        }
        // Go on at the same moment with the next stream; addresses also run out, so then ask for new ones, once a minute at most
        begin {
            phase = Phase.FINDING
            position = at
            if (openFirst(at, SystemClock.elapsedRealtime() + OPEN_MS)) return@begin
            val now = SystemClock.elapsedRealtime()
            if (now - refoundAt > 60_000 || refoundAt == 0L) { refoundAt = now; find(at) } else wontPlay()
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
        if (detail == null) begin { load(r.first, r.second, r.third, null, restore = true) } else { val at = position; begin { find(at) } }
    }

    // ---------------------------------------------------------------- buttons

    val isPlaying: Boolean get() = phase == Phase.PLAYING
    fun toggle() {
        if (!isPlaying) return
        if (player.playbackState == Player.STATE_ENDED) { seekTo(0); player.play() } else if (player.playWhenReady) player.pause() else player.play()
    }
    fun pause() = player.pause()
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
        begin { find(at) }
    }

    /** [id] from [Track.id]; null = no subtitles. The language is kept for the next episodes. */
    fun choose(type: Int, id: String?) {
        val name = (if (type == C.TRACK_TYPE_TEXT) texts else audios).firstOrNull { it.id == id }?.label
        if (name == null) wanted -= type else wanted[type] = name
        select(type, id)
    }

    /** A new stream has its own tracks: take the language picked before, if it has it. */
    private fun chooseAgain() {
        if (!mustChoose || texts.isEmpty() && audios.isEmpty()) return
        mustChoose = false
        for ((type, name) in wanted.toMap()) (if (type == C.TRACK_TYPE_TEXT) texts else audios).firstOrNull { it.label == name && !it.chosen }?.let { select(type, it.id) }
    }

    private fun select(type: Int, id: String?) {
        val b = player.trackSelectionParameters.buildUpon()
        if (id == null) b.setTrackTypeDisabled(type, true).clearOverridesOfType(type) else {
            val (g, t) = id.split(':').map { it.toInt() }
            val group = player.currentTracks.groups.getOrNull(g) ?: return
            b.setTrackTypeDisabled(type, false).setOverrideForType(TrackSelectionOverride(group.mediaTrackGroup, t))
            val language = group.getTrackFormat(t).language
            if (type == C.TRACK_TYPE_TEXT) b.setPreferredTextLanguage(language) else b.setPreferredAudioLanguage(language)
        }
        player.trackSelectionParameters = b.build()
    }

    private fun Tracks.list(type: Int): List<Track> {
        val all = buildList {
            groups.forEachIndexed { g, group ->
                if (group.type != type) return@forEachIndexed
                for (i in 0 until group.length) {
                    if (!group.isTrackSupported(i)) continue
                    val f = group.getTrackFormat(i)
                    val language = f.language?.takeIf { it.isNotBlank() && it != C.LANGUAGE_UNDETERMINED }?.let { Locale.forLanguageTag(it).displayLanguage.ifBlank { it } }
                    add(Track("$g:$i", f.label ?: language ?: "Track ${size + 1}", group.isTrackSelected(i)))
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
        setPlace(s, e)
        prefetch?.cancel()
        if (!isPrefetched()) prefetched = null
        prefetch = null
        party.episodeChanged()
        begin { find(0) }
    }

    fun playNext() { next?.let { play(it.season, it.episode) } }

    fun keepWatching() { cardDismissed = true; hideCard(); if (ended) isFinished = true }

    private fun hideCard() { showsNext = false; countdown = null; cardUntil = null }

    private fun isPrefetched() = prefetched?.first.let { it != null && it.season == season && it.episode == episode }
    private fun takePrefetched(): List<ResolvedStream>? = prefetched?.takeIf { isPrefetched() }?.second.also { prefetched = null }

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
        position = player.currentPosition
        duration = player.duration.coerceAtLeast(0)
        buffered = player.bufferedPosition
        val now = SystemClock.elapsedRealtime()
        if (player.isPlaying && position >= 5_000 && now - recordedAt >= 5_000) {
            recordedAt = now
            history()?.let { h -> viewModelScope.launch { try { container.progress.record(profileId, h) } catch (e: CancellationException) { throw e } catch (_: Exception) { } } }
        }
        if (now - flushedAt >= 15_000) { flushedAt = now; container.progress.flushInBackground(profileId) }

        val marker = markers.at(position)
        val n = next
        if (n != null && !cardDismissed && duration > 30_000) {
            if (prefetch == null && (position >= duration * 85 / 100 || duration - position <= 90_000)) prefetch = viewModelScope.launch {
                try { resolve(n.season, n.episode, tell = false).let { if (it.isNotEmpty()) prefetched = n to it } }
                catch (e: CancellationException) { throw e } catch (_: Exception) { }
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
        if (phase == Phase.PLAYING && !ended) position = player.currentPosition
        if (position < 5_000 || duration <= 0 || position == savedPosition) return
        savedPosition = position
        container.progress.saveNow(profileId, history())
    }

    fun onStop() {
        isStopped = true
        party.away = true // before the pause, which is not one for the others
        player.pause()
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
    override val follows: Boolean get() = phase == Phase.FINDING || phase == Phase.PLAYING
    override val isReady: Boolean get() = phase == Phase.PLAYING
    override val at: Double get() = (if (phase == Phase.PLAYING) player.currentPosition else position) / 1000.0
    override val length: Double get() = duration / 1000.0
    override val isOn: Boolean get() = player.playWhenReady
    override val isMoving: Boolean get() = player.isPlaying
    override fun setOn(on: Boolean) { player.playWhenReady = on }
    override fun jump(to: Double) = seekTo((to * 1000).toLong())
    override fun goTo(season: Int, episode: Int) = play(if (isAnimeTitle) detail?.let { EpisodeNavigator.animeTab(it, episode) } ?: 1 else season, episode)

    private companion object {
        /** The server asks several places, one after the other. */
        const val FIND_MS = 30_000L
        const val OPEN_MS = 20_000L
    }
}
