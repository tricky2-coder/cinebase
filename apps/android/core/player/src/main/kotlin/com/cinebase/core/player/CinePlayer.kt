package com.cinebase.core.player

import android.app.ActivityManager
import android.content.Context
import android.net.Uri
import androidx.annotation.OptIn
import androidx.media3.common.AudioAttributes
import androidx.media3.common.C
import androidx.media3.common.MediaItem
import androidx.media3.common.MediaMetadata
import androidx.media3.common.MimeTypes
import androidx.media3.common.util.UnstableApi
import androidx.media3.datasource.okhttp.OkHttpDataSource
import androidx.media3.exoplayer.DefaultLoadControl
import androidx.media3.exoplayer.DefaultRenderersFactory
import androidx.media3.exoplayer.ExoPlayer
import androidx.media3.exoplayer.source.DefaultMediaSourceFactory
import okhttp3.OkHttpClient

/**
 * One ExoPlayer per player screen, tuned for TV sticks (plan.md §3.3):
 *  - 15-50 s buffer, playback starts after 1.5 s (3 s after a rebuffer); on low-memory sticks
 *    (Fire TV Stick Lite, 1 GB) the buffer is also capped in bytes;
 *  - audio focus: ducks or pauses for Alexa and other apps;
 *  - decoder fallback: a stream the hardware decoder can't open tries the next decoder;
 *  - all HTTP through [httpClient] (ApiClient.mediaHttpClient), which adds the Bearer token
 *    only for the CineBase proxy and leaves third-party hosts untouched;
 *  - per-stream headers (Referer/Origin/Cookie from the sniffer) set before each item.
 */
@OptIn(UnstableApi::class)
class CinePlayer(context: Context, httpClient: OkHttpClient) {

    private val dataSourceFactory = OkHttpDataSource.Factory(httpClient)

    val exoPlayer: ExoPlayer = ExoPlayer.Builder(
        context.applicationContext,
        DefaultRenderersFactory(context.applicationContext).setEnableDecoderFallback(true),
    )
        .setLoadControl(
            DefaultLoadControl.Builder()
                .setBufferDurationsMs(
                    /* minBufferMs = */ 15_000,
                    /* maxBufferMs = */ 50_000,
                    /* bufferForPlaybackMs = */ 1_500,
                    /* bufferForPlaybackAfterRebufferMs = */ 3_000,
                )
                .apply { if (isLowMemory(context)) setTargetBufferBytes(LOW_MEMORY_BUFFER_BYTES) }
                .build()
        )
        .setMediaSourceFactory(DefaultMediaSourceFactory(dataSourceFactory))
        .setAudioAttributes(
            AudioAttributes.Builder()
                .setUsage(C.USAGE_MEDIA)
                .setContentType(C.AUDIO_CONTENT_TYPE_MOVIE)
                .build(),
            /* handleAudioFocus = */ true,
        )
        .setHandleAudioBecomingNoisy(true)
        .setSeekBackIncrementMs(10_000)
        .setSeekForwardIncrementMs(10_000)
        .build()

    /**
     * Starts [stream] at [startMs]. [autoPlay] is false while the app is in the background (Home
     * pressed during loading), so a stream that resolves late doesn't start playing behind the
     * launcher. [title] / [subtitle] / [artworkUrl] feed the media session's "Now Playing".
     */
    fun play(
        stream: ResolvedStream,
        startMs: Long,
        autoPlay: Boolean = true,
        title: String? = null,
        subtitle: String? = null,
        artworkUrl: String? = null,
        withSubtitles: Boolean = true,
    ) {
        dataSourceFactory
            .setUserAgent(stream.userAgent)
            .setDefaultRequestProperties(stream.headers.filterKeys { !it.equals("User-Agent", ignoreCase = true) })

        val subtitles = if (!withSubtitles) emptyList() else stream.subtitles.map { t ->
            MediaItem.SubtitleConfiguration.Builder(Uri.parse(t.url))
                .setMimeType(if (t.url.contains(".srt", ignoreCase = true)) MimeTypes.APPLICATION_SUBRIP else MimeTypes.TEXT_VTT)
                .setLabel(t.label)
                .apply { if (!t.code.isNullOrBlank()) setLanguage(t.code) }
                .setSelectionFlags(if (t.isDefault) C.SELECTION_FLAG_DEFAULT else 0)
                .build()
        }
        val metadata = MediaMetadata.Builder()
            .setTitle(title)
            .setDisplayTitle(title)
            .setSubtitle(subtitle)
            .apply { artworkUrl?.let { setArtworkUri(Uri.parse(it)) } }
            .build()
        val item = MediaItem.Builder()
            .setUri(stream.url)
            // Proxy URLs don't end in .m3u8, so say what it is instead of letting ExoPlayer guess
            .apply { if (stream.isHls) setMimeType(MimeTypes.APPLICATION_M3U8) }
            .setSubtitleConfigurations(subtitles)
            .setMediaMetadata(metadata)
            .build()

        exoPlayer.setMediaItem(item, startMs.coerceAtLeast(0))
        exoPlayer.prepare()
        exoPlayer.playWhenReady = autoPlay
    }

    /** Re-prepares the current item where it stopped (after a network blip). */
    fun retry(positionMs: Long) {
        val item = exoPlayer.currentMediaItem ?: return
        exoPlayer.setMediaItem(item, positionMs.coerceAtLeast(0))
        exoPlayer.prepare()
    }

    fun stop() {
        exoPlayer.stop()
        exoPlayer.clearMediaItems()
    }

    fun release() = exoPlayer.release()

    private companion object {
        /** Media3's default target is ~144 MB of heap at 1080p; a 1 GB stick can't spare that. */
        const val LOW_MEMORY_BUFFER_BYTES = 40 * 1024 * 1024

        /** Sticks with 1.5 GB or less (Fire TV Stick Lite / 4K, Chromecast HD). */
        fun isLowMemory(context: Context): Boolean {
            val am = context.getSystemService(ActivityManager::class.java) ?: return false
            val info = ActivityManager.MemoryInfo().also(am::getMemoryInfo)
            return am.isLowRamDevice || info.totalMem in 1..1_700L * 1024 * 1024
        }
    }
}
