package com.cinebase.core.player

import com.cinebase.core.model.PlayerOption
import okhttp3.HttpUrl.Companion.toHttpUrlOrNull

/** Builds the embed page URL for a season/episode and resume position from a server PlayerOption. */
object EmbedUrls {

    /**
     * Query flags that make an embed jump to the next episode by itself. In the WebView fallback
     * the app runs auto-next (and records progress per episode), so the embed must not.
     */
    private val VIDY_DISABLE_AUTO_NEXT = listOf(
        "autoplayNextEpisode" to "false",
        "nextEpisode" to "false",
        "episodeSelector" to "false",
    )
    private val PSTREAM_DISABLE_AUTO_NEXT = listOf(
        "autonext" to "0",
        "episodes" to "0",
    )

    /**
     * @param season  TMDB season (ignored by anime templates, which have no {s})
     * @param episode episode number ({e}); movies have neither placeholder
     * @param startSeconds resume position, sent as the option's start parameter when it has one
     * @param forWebView true when the page itself will be shown (Stage B)
     * @param audio anime P-Stream audio language ("en" or "ja")
     * @return the URL, or null if the template is unusable
     */
    fun build(
        option: PlayerOption,
        season: Int?,
        episode: Int?,
        startSeconds: Long,
        forWebView: Boolean,
        audio: String? = null,
    ): String? {
        val template = option.urlTemplate?.takeIf { it.isNotBlank() } ?: return null
        val filled = template
            .replace("{s}", (season ?: 1).toString())
            .replace("{e}", (episode ?: 1).toString())
        val url = filled.toHttpUrlOrNull() ?: return null
        val builder = url.newBuilder()
        val isVidy = PlaybackSources.isVidyHost(url.host)
        val isPstream = url.host.equals(PlaybackSources.SERVER_1, ignoreCase = true)
        if (url.host.equals("vidy.st", ignoreCase = true)) builder.host(PlaybackSources.VIDY) // saves a redirect
        // Vidy's anime player takes the same `progress` parameter as its movie/TV player
        val startParam = option.startParam ?: if (isVidy) "progress" else null
        if (startParam != null && startSeconds > 0) builder.setQueryParameter(startParam, startSeconds.toString())
        if (isPstream && url.encodedPath.startsWith("/anime/") && !audio.isNullOrBlank()) {
            builder.setQueryParameter("audio", audio)
        }
        if (forWebView) {
            val flags = when {
                isVidy -> VIDY_DISABLE_AUTO_NEXT
                isPstream -> PSTREAM_DISABLE_AUTO_NEXT
                else -> emptyList()
            }
            flags.forEach { (name, value) ->
                if (url.queryParameter(name) != null) builder.setQueryParameter(name, value)
            }
        }
        return builder.build().toString()
    }
}
