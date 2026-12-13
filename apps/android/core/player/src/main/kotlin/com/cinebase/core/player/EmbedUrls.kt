package com.cinebase.core.player

import com.cinebase.core.model.PlayerOption
import okhttp3.HttpUrl.Companion.toHttpUrlOrNull

/** Builds the embed page URL for a season/episode and resume position from a server PlayerOption. */
object EmbedUrls {

    /**
     * Query flags that make an embed jump to the next episode by itself. In the WebView fallback
     * the TV app runs auto-next (and records progress per episode), so the embed must not.
     */
    private val DISABLE_AUTO_NEXT = mapOf(
        PlaybackSources.VIDY to listOf("autoplayNextEpisode" to "false", "nextEpisode" to "false", "episodeSelector" to "false"),
        PlaybackSources.SERVER_1 to listOf("autonext" to "0", "episodes" to "0"),
    )

    /**
     * @param season  TMDB season (ignored by anime templates, which have no {s})
     * @param episode episode number ({e}); movies have neither placeholder
     * @param startSeconds resume position, sent as the option's start parameter when it has one
     * @param forWebView true when the page itself will be shown (Stage B)
     * @return the URL, or null if the template is unusable
     */
    fun build(option: PlayerOption, season: Int?, episode: Int?, startSeconds: Long, forWebView: Boolean): String? {
        val template = option.urlTemplate?.takeIf { it.isNotBlank() } ?: return null
        val filled = template
            .replace("{s}", (season ?: 1).toString())
            .replace("{e}", (episode ?: 1).toString())
        val url = filled.toHttpUrlOrNull() ?: return null
        val builder = url.newBuilder()
        // Vidy's anime player takes the same `progress` parameter as its movie/TV player
        val startParam = option.startParam ?: if (url.host == PlaybackSources.VIDY) "progress" else null
        if (startParam != null && startSeconds > 0) builder.setQueryParameter(startParam, startSeconds.toString())
        if (forWebView) {
            DISABLE_AUTO_NEXT[url.host]?.forEach { (name, value) ->
                if (url.queryParameter(name) != null) builder.setQueryParameter(name, value)
            }
        }
        return builder.build().toString()
    }
}
