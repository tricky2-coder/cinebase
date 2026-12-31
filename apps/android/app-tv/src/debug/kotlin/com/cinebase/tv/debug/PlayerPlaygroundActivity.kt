package com.cinebase.tv.debug

import android.os.Bundle
import androidx.activity.ComponentActivity
import androidx.activity.compose.setContent
import androidx.compose.foundation.background
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.getValue
import androidx.compose.runtime.remember
import androidx.compose.runtime.rememberCoroutineScope
import androidx.compose.ui.Modifier
import androidx.compose.ui.graphics.Color
import androidx.lifecycle.compose.collectAsStateWithLifecycle
import androidx.media3.common.C
import androidx.media3.common.MediaItem
import androidx.media3.common.MimeTypes
import androidx.media3.common.Player
import androidx.media3.common.TrackSelectionOverride
import androidx.media3.exoplayer.ExoPlayer
import com.cinebase.core.model.Episode
import com.cinebase.core.model.PlayerOption
import com.cinebase.core.model.SeasonInfo
import com.cinebase.core.model.TitleDetail
import com.cinebase.core.model.TitleInfo
import com.cinebase.core.player.EpisodeNavigator
import com.cinebase.core.player.EpisodeRef
import com.cinebase.core.player.PlaybackSource
import com.cinebase.core.data.QualityTier
import com.cinebase.core.presentation.PlayerUiState
import com.cinebase.core.presentation.QualityOption
import com.cinebase.core.presentation.Stage
import com.cinebase.core.presentation.TrackOption
import com.cinebase.core.ui.CineTheme
import com.cinebase.feature.player.PlayerActions
import com.cinebase.feature.player.TvPlayerControls
import kotlinx.coroutines.CoroutineScope
import kotlinx.coroutines.delay
import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.flow.update
import kotlinx.coroutines.launch
import java.util.Locale

/**
 * Debug-only playground for the tvOS-style player controls: Apple's public HLS test stream (it has
 * several subtitle and audio tracks) dressed up as a six-episode series, no server or sign-in needed.
 *
 *   adb shell am start -n com.cinebase.tv/.debug.PlayerPlaygroundActivity [--el startMs 590000] [--es sample bipbop]
 *
 * The default sample is Tears of Steel (Blender, CC BY); `sample bipbop` is Apple's test stream with
 * many subtitle languages, for trying the menus.
 */
class PlayerPlaygroundActivity : ComponentActivity() {
    private lateinit var player: ExoPlayer

    override fun onCreate(savedInstanceState: Bundle?) {
        super.onCreate(savedInstanceState)
        player = ExoPlayer.Builder(this).build()
        sampleUrl = if (intent.getStringExtra("sample") == "bipbop") SAMPLE_TRACKS else SAMPLE_MOVIE
        player.setMediaItem(sampleItem(), intent.getLongExtra("startMs", 0L))
        player.prepare()
        player.playWhenReady = !intent.getBooleanExtra("paused", false)
        setContent {
            CineTheme {
                Box(Modifier.fillMaxSize().background(Color.Black)) {
                    Playground(player, onExit = ::finish)
                }
            }
        }
    }

    override fun onDestroy() {
        player.release()
        super.onDestroy()
    }
}

private const val SAMPLE_TRACKS = "https://devstreaming-cdn.apple.com/videos/streaming/examples/img_bipbop_adv_example_fmp4/master.m3u8"
private const val SAMPLE_MOVIE = "https://demo.unified-streaming.com/k8s/features/stable/video/tears-of-steel/tears-of-steel.ism/.m3u8"
private var sampleUrl = SAMPLE_MOVIE
/** Stand-in artwork (picsum.photos, deterministic per seed). */
private fun still(seed: String) = "https://picsum.photos/seed/cinebase-$seed/640/360"

private fun sampleItem() = MediaItem.Builder().setUri(sampleUrl).setMimeType(MimeTypes.APPLICATION_M3U8).build()

private val sampleEpisodes = listOf(
    Episode(1, "Big Buck Bunny", still("bunny"), 10, "2008-04-10", true,
        "A giant rabbit with a heart bigger than himself takes on three bullying rodents."),
    Episode(2, "Elephants Dream", still("dream"), 11, "2006-03-24", true,
        "Two strange characters explore a capricious and seemingly infinite machine."),
    Episode(3, "Sintel", still("sintel"), 15, "2010-09-27", true,
        "A lonely young woman searches the world for the baby dragon she once rescued."),
    Episode(4, "Tears of Steel", still("steel"), 12, "2012-09-26", true,
        "A group of warriors and scientists gather in Amsterdam to save the world from robots."),
    Episode(5, "For Bigger Escapes", still("escapes"), 1, "2013-01-01", true,
        "A short escape, fully cast to the big screen."),
    Episode(6, "For Bigger Blazes", still("blazes"), 1, null, false, null),
)

private val sampleDetail = TitleDetail(
    item = TitleInfo(
        id = "playground",
        title = "Open Movie Nights",
        type = "Series",
        synopsis = "Blender's open movies, gathered into one season to try out the player.",
        posterUrl = "https://picsum.photos/seed/cinebase-poster/400/600",
        releaseYear = "2008",
        rating = 7.6,
        genre = "Animation",
        durationMin = 12,
    ),
    seasons = listOf(SeasonInfo(1, "Season 1", episodes = sampleEpisodes.size)),
    initialEpisodes = sampleEpisodes,
)

private val sampleSources = listOf(
    PlaybackSource.Embed(PlayerOption("vidy", "Vidy")),
    PlaybackSource.Embed(PlayerOption("server1", "Server 1")),
    PlaybackSource.Direct(),
)

/** Stands in for PlayerViewModel: real ExoPlayer transport, pretend servers / quality / episodes. */
private class PlaygroundSession(private val player: ExoPlayer, private val scope: CoroutineScope) : PlayerActions {
    private var quality = QualityTier.DEFAULT
    private var nextDismissed = false

    val state = MutableStateFlow(
        PlayerUiState(
            stage = Stage.Native,
            title = sampleDetail.item.title,
            episodeLabel = EpisodeNavigator.label(sampleDetail, 1, 1),
            sources = sampleSources,
            current = sampleSources.first(),
            season = 1,
            episode = 1,
            episodes = sampleEpisodes,
            episodesSeason = 1,
        ).withEpisode(1, 1)
    )

    private fun PlayerUiState.withEpisode(season: Int, episode: Int): PlayerUiState {
        val next = EpisodeNavigator.next(sampleDetail, season, episode)
        return copy(
            season = season,
            episode = episode,
            episodeLabel = EpisodeNavigator.label(sampleDetail, season, episode),
            next = next,
            nextLabel = next?.let { EpisodeNavigator.label(sampleDetail, it.season, it.episode) },
        )
    }

    private fun tracks(type: Int): List<TrackOption> = buildList {
        player.currentTracks.groups.forEachIndexed { g, group ->
            if (group.type != type) return@forEachIndexed
            for (i in 0 until group.length) {
                if (!group.isTrackSupported(i)) continue
                val format = group.getTrackFormat(i)
                val language = format.language?.let { Locale.forLanguageTag(it).displayName }
                add(TrackOption("$g:$i", format.label ?: language ?: "Track ${size + 1}", group.isTrackSelected(i)))
            }
        }
    }

    /** Called every 250 ms: copies the player's clock and tracks into the UI state. */
    fun tick() {
        val duration = player.duration.takeIf { it > 0 } ?: 0
        val position = player.currentPosition
        state.update { s ->
            val remaining = duration - position
            val offer = s.next != null && !nextDismissed && duration > 0 && remaining in 1..10_000 && player.isPlaying
            s.copy(
                isPlaying = player.isPlaying,
                playWhenReady = player.playWhenReady,
                buffering = player.playbackState == Player.STATE_BUFFERING,
                positionMs = position,
                durationMs = duration,
                speed = player.playbackParameters.speed,
                textTracks = tracks(C.TRACK_TYPE_TEXT),
                audioTracks = tracks(C.TRACK_TYPE_AUDIO),
                qualityOptions = QualityTier.entries.map { QualityOption(it.name, it.label, it == quality) },
                selectedQuality = quality.label,
                qualityNote = bestTier()?.takeIf { it != QualityTier.UHD }?.let { "This video goes up to ${it.label}." },
                serverDetail = if (s.current is PlaybackSource.Direct) "Kari" else null,
                nextOffered = offer || (s.nextOffered && player.playbackState == Player.STATE_ENDED),
                countdown = if (offer) ((remaining + 999) / 1000).toInt() else null,
            )
        }
        if (player.playbackState == Player.STATE_ENDED && state.value.next != null && !nextDismissed) playNext()
    }

    override fun togglePlay() { if (player.playWhenReady) player.pause() else player.play() }
    override fun play() = player.play()
    override fun pause() = player.pause()
    override fun seekBy(deltaMs: Long) = seekTo(player.currentPosition + deltaMs)
    override fun seekTo(positionMs: Long) {
        val end = player.duration.takeIf { it > 0 } ?: Long.MAX_VALUE
        player.seekTo(positionMs.coerceIn(0, end))
    }

    override fun playNext() { state.value.next?.let(::playEpisode) }
    override fun playEpisode(episode: EpisodeRef) {
        nextDismissed = false
        state.update { it.withEpisode(episode.season ?: 1, episode.episode).copy(nextOffered = false, countdown = null) }
        player.setMediaItem(sampleItem())
        player.prepare()
        player.play()
    }
    override fun dismissNext() {
        nextDismissed = true
        state.update { it.copy(nextOffered = false, countdown = null) }
    }

    override fun selectTrack(type: Int, id: String?) {
        val builder = player.trackSelectionParameters.buildUpon()
        if (id == null) {
            builder.setTrackTypeDisabled(type, true)
        } else {
            val (g, i) = id.split(":").map(String::toInt)
            val group = player.currentTracks.groups.getOrNull(g) ?: return
            builder.setTrackTypeDisabled(type, false)
                .setOverrideForType(TrackSelectionOverride(group.mediaTrackGroup, i))
        }
        player.trackSelectionParameters = builder.build()
    }

    override fun selectServerAudio(code: String) = Unit
    override fun selectAnimeAudio(audio: String) = Unit
    override fun selectQuality(id: String) {
        quality = QualityTier.entries.firstOrNull { it.name == id } ?: return
        player.trackSelectionParameters = player.trackSelectionParameters.buildUpon()
            .setMaxVideoSize(quality.maxWidth, quality.maxHeight)
            .build()
    }

    private fun bestTier(): QualityTier? = player.currentTracks.groups
        .filter { it.type == C.TRACK_TYPE_VIDEO }
        .flatMap { g -> (0 until g.length).filter(g::isTrackSupported).map(g::getTrackFormat) }
        .mapNotNull { QualityTier.of(it.width, it.height) }
        .maxByOrNull { it.lines }
    override fun findOnlineSubtitles() {
        state.update { it.copy(onlineSubtitlesSearching = true, onlineSubtitlesStatus = null) }
        scope.launch {
            delay(1_500)
            state.update { it.copy(onlineSubtitlesSearching = false, onlineSubtitlesStatus = "Playground: no online subtitles to add.") }
        }
    }
    override fun switchSource(source: PlaybackSource) = state.update { it.copy(current = source) }
    override fun setSpeed(speed: Float) = player.setPlaybackSpeed(speed)
}

@Composable
private fun Playground(player: ExoPlayer, onExit: () -> Unit) {
    val scope = rememberCoroutineScope()
    val session = remember { PlaygroundSession(player, scope) }
    val state by session.state.collectAsStateWithLifecycle()
    LaunchedEffect(session) {
        while (true) {
            session.tick()
            delay(250)
        }
    }
    TvPlayerControls(player, state, sampleDetail, session, onExit)
}
