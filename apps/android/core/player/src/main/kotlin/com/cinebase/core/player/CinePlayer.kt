package com.cinebase.core.player

import android.content.Context
import android.net.Uri
import androidx.annotation.OptIn
import androidx.media3.common.C
import androidx.media3.common.MediaItem
import androidx.media3.common.MimeTypes
import androidx.media3.common.util.UnstableApi
import androidx.media3.datasource.okhttp.OkHttpDataSource
import androidx.media3.exoplayer.DefaultLoadControl
import androidx.media3.exoplayer.ExoPlayer
import androidx.media3.exoplayer.source.DefaultMediaSourceFactory
import okhttp3.OkHttpClient

/**
 * One ExoPlayer per player screen, tuned for TV sticks (plan.md §3.3):
 *  - 15-50 s buffer, playback starts after 1.5 s (3 s after a rebuffer);
 *  - all HTTP through [httpClient] (ApiClient.mediaHttpClient), which adds the Bearer token
 *    only for the CineBase proxy and leaves third-party hosts untouched;
 *  - per-stream headers (Referer/Origin/Cookie from the sniffer) set before each item.
 */
@OptIn(UnstableApi::class)
class CinePlayer(context: Context, httpClient: OkHttpClient) {

    private val dataSourceFactory = OkHttpDataSource.Factory(httpClient)

    val exoPlayer: ExoPlayer = ExoPlayer.Builder(context.applicationContext)
        .setLoadControl(
            DefaultLoadControl.Builder()
                .setBufferDurationsMs(
                    /* minBufferMs = */ 15_000,
                    /* maxBufferMs = */ 50_000,
                    /* bufferForPlaybackMs = */ 1_500,
                    /* bufferForPlaybackAfterRebufferMs = */ 3_000,
                )
                .build()
        )
        .setMediaSourceFactory(DefaultMediaSourceFactory(dataSourceFactory))
        .setHandleAudioBecomingNoisy(true)
        .setSeekBackIncrementMs(10_000)
        .setSeekForwardIncrementMs(10_000)
        .build()

    /** Starts [stream] at [startMs]. */
    fun play(stream: ResolvedStream, startMs: Long) {
        dataSourceFactory
            .setUserAgent(stream.userAgent)
            .setDefaultRequestProperties(stream.headers.filterKeys { !it.equals("User-Agent", ignoreCase = true) })

        val subtitles = stream.subtitles.map { t ->
            MediaItem.SubtitleConfiguration.Builder(Uri.parse(t.url))
                .setMimeType(if (t.url.contains(".srt", ignoreCase = true)) MimeTypes.APPLICATION_SUBRIP else MimeTypes.TEXT_VTT)
                .setLabel(t.label)
                .apply { if (!t.code.isNullOrBlank()) setLanguage(t.code) }
                .setSelectionFlags(if (t.isDefault) C.SELECTION_FLAG_DEFAULT else 0)
                .build()
        }
        val item = MediaItem.Builder()
            .setUri(stream.url)
            // Proxy URLs don't end in .m3u8, so say what it is instead of letting ExoPlayer guess
            .apply { if (stream.isHls) setMimeType(MimeTypes.APPLICATION_M3U8) }
            .setSubtitleConfigurations(subtitles)
            .build()

        exoPlayer.setMediaItem(item, startMs.coerceAtLeast(0))
        exoPlayer.prepare()
        exoPlayer.playWhenReady = true
    }

    fun stop() {
        exoPlayer.stop()
        exoPlayer.clearMediaItems()
    }

    fun release() = exoPlayer.release()
}
