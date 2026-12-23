package com.cinebase.core.player

import android.content.Context
import android.webkit.WebSettings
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
    suspend fun resolve(detail: TitleDetail, source: PlaybackSource.Direct, season: Int?, episode: Int?): List<ResolvedStream> {
        val item = detail.item
        val response = if (detail.isAnime) {
            api.animeStreams(item.anilistId ?: return emptyList(), episode ?: 1, source.audio, item.title, item.releaseYear, item.tmdbId)
        } else {
            val isSeries = item.type == "Series"
            api.mediaStreams(
                title = item.title,
                year = item.releaseYear,
                // The server takes an IMDb number in the same place
                tmdbId = item.tmdbId ?: item.imdbId ?: return emptyList(),
                type = if (isSeries) "Series" else "Movie",
                season = if (isSeries) season ?: 1 else null,
                episode = if (isSeries) episode ?: 1 else null,
            )
        }
        val subtitles = response.subtitles.mapNotNull { s ->
            apiClient.resolve(s.url)?.let { SubtitleTrack(it, s.lang, s.default) }
        }
        return response.sources.flatMap { s ->
            // Hosts that need a Referer (or encrypted playlists) go through the CineBase proxy;
            // everything else is fetched directly so the server isn't relaying video.
            val direct = s.directUrl?.takeUnless { it.isBlank() || s.hasReferer }
            val isHls = s.isM3U8 || (direct != null && SniffRules.isHls(direct))
            // Like the website: a playlist this device can't fetch itself (http, a host that refuses it) is tried through the
            // server next. Not whole files: the proxy doesn't pass on more than 50 MB.
            listOfNotNull(direct, apiClient.resolve(s.url).takeIf { direct == null || isHls }).distinct()
                .map { ResolvedStream(it, isHls || SniffRules.isHls(it), userAgent = userAgent, subtitles = subtitles) }
        }
    }
}
