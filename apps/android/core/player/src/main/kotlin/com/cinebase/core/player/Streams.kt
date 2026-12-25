package com.cinebase.core.player

import android.content.Context
import android.webkit.WebSettings
import com.cinebase.core.model.StreamSource
import com.cinebase.core.model.TitleDetail
import com.cinebase.core.network.ApiClient
import com.cinebase.core.network.CineApi

/** A stream ready for ExoPlayer. */
data class ResolvedStream(
    val url: String,
    val isHls: Boolean,
    /** Extra request headers (Referer / Origin / Cookie) the stream host expects. */
    val headers: Map<String, String> = emptyMap(),
    val userAgent: String? = null,
    val subtitles: List<SubtitleTrack> = emptyList(),
)

data class SubtitleTrack(val url: String, val label: String?, val isDefault: Boolean)

object UserAgents {
    /**
     * The device's Chrome WebView user agent without the markers that identify an in-app WebView
     * ("; wv" and "Version/4.0"), which some stream hosts refuse.
     */
    fun browser(webViewUserAgent: String): String =
        webViewUserAgent.replace("; wv)", ")").replace("Version/4.0 ", "")

    fun browser(context: Context): String = browser(WebSettings.getDefaultUserAgent(context))
}

/**
 * Expands one server [StreamSource] into ExoPlayer candidates in priority order:
 * 1. [StreamSource.directUrl] when non-blank and `!hasReferer`
 * 2. [StreamSource.withHeaders] when non-null and its URL is non-blank (bypasses proxy relays)
 * 3. Resolved [StreamSource.url] proxy fallback when non-blank
 */
internal fun streamCandidates(
    source: StreamSource,
    subtitles: List<SubtitleTrack>,
    userAgent: String,
    resolveUrl: (String) -> String?,
): List<ResolvedStream> {
    val result = mutableListOf<ResolvedStream>()
    fun addIfNew(url: String, headers: Map<String, String> = emptyMap(), ua: String = userAgent) {
        if (url.isBlank()) return
        if (result.any { it.url == url && it.headers == headers && it.userAgent == ua }) return
        result += ResolvedStream(
            url = url,
            isHls = source.isM3U8 || SniffRules.isHls(url),
            headers = headers,
            userAgent = ua,
            subtitles = subtitles,
        )
    }

    if (!source.hasReferer && !source.directUrl.isNullOrBlank()) {
        addIfNew(source.directUrl!!)
    }
    source.withHeaders?.takeIf { it.url.isNotBlank() }?.let { wh ->
        val whUa = wh.headers.entries
            .firstOrNull { it.key.equals("User-Agent", ignoreCase = true) }
            ?.value?.takeIf { it.isNotBlank() } ?: userAgent
        val whHeaders = wh.headers.filterKeys { !it.equals("User-Agent", ignoreCase = true) }
        addIfNew(wh.url, headers = whHeaders, ua = whUa)
    }
    if (source.url.isNotBlank()) {
        resolveUrl(source.url)?.let { addIfNew(it) }
    }
    return result
}

/** Turns the /api/v1/streams endpoints answers into playable streams. */
class DirectStreamResolver(
    private val api: CineApi,
    private val apiClient: ApiClient,
    private val userAgent: String,
) {
    /**
     * Candidate streams in the server's order (the first answered fastest). Throws ApiException /
     * IOException when no server has the title.
     */
    suspend fun resolve(
        detail: TitleDetail,
        source: PlaybackSource.Direct,
        season: Int?,
        episode: Int?,
        all: Boolean = false,
    ): List<ResolvedStream> {
        val item = detail.item
        val response = if (detail.isAnime) {
            api.animeStreams(
                anilistId = item.anilistId ?: return emptyList(),
                episode = episode ?: 1,
                audio = source.audio,
                title = item.title,
                year = item.releaseYear,
                tmdbId = item.tmdbId,
            )
        } else {
            val isSeries = item.type == "Series"
            val mediaId = item.tmdbId ?: item.imdbId ?: return emptyList()
            api.mediaStreams(
                title = item.title,
                year = item.releaseYear,
                tmdbId = mediaId,
                type = if (isSeries) "Series" else "Movie",
                season = if (isSeries) season ?: 1 else null,
                episode = if (isSeries) episode ?: 1 else null,
                all = all,
            )
        }
        val subtitles = response.subtitles.mapNotNull { s ->
            apiClient.resolve(s.url)?.let { SubtitleTrack(it, s.lang, s.default) }
        }
        return response.sources.flatMap { s ->
            streamCandidates(s, subtitles, userAgent, apiClient::resolve)
        }
    }
}
