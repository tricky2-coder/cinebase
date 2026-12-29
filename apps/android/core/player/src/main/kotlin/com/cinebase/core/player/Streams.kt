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
    val quality: String? = null,
    val audioLabel: String? = null,
    val language: String? = null,
    val preferredAudio: String? = null,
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
    suspend fun resolve(
        detail: TitleDetail,
        source: PlaybackSource.Direct,
        season: Int?,
        episode: Int?,
        all: Boolean = false,
        quality: String? = null,
        audioLang: String? = null,
        subLang: String? = null,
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
                quality = quality,
                audioLang = audioLang,
                subLang = subLang,
            )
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
                all = all,
                quality = quality,
                audioLang = audioLang,
                subLang = subLang,
            )
        }
        val subtitles = response.subtitles.mapNotNull { s ->
            if (SniffRules.isPreviewSubtitle(s.url)) return@mapNotNull null
            apiClient.resolve(s.url)?.takeUnless(SniffRules::isPreviewSubtitle)?.let {
                SubtitleTrack(it, s.label?.takeIf(String::isNotBlank) ?: s.lang, s.default)
            }
        }
        return response.sources.flatMap { s ->
            buildCandidates(s, userAgent, subtitles, apiClient::resolve)
        }
    }

    companion object {
        /**
         * Candidate order per [StreamSource]:
         *  1. [StreamSource.directUrl] (when non-blank and `!hasReferer`)
         *  2. [StreamSource.withHeaders] (custom headers straight to ExoPlayer — bypasses proxy)
         *  3. Proxy fallback (`resolveUrl(source.url)`) for HLS or when neither direct nor withHeaders exists.
         */
        fun buildCandidates(
            source: StreamSource,
            userAgent: String,
            subtitles: List<SubtitleTrack>,
            resolveUrl: (String?) -> String?,
        ): List<ResolvedStream> {
            val direct = source.directUrl?.takeUnless { it.isBlank() || source.hasReferer }
            val withHeaders = source.withHeaders?.takeUnless { it.url.isBlank() }
            val proxyUrl = resolveUrl(source.url)?.takeIf { it.isNotBlank() }
            val isHls = source.isM3U8 ||
                (direct != null && SniffRules.isHls(direct)) ||
                (withHeaders != null && SniffRules.isHls(withHeaders.url))
            val quality = source.quality?.takeIf { it.isNotBlank() }
            val audioLabel = source.audioLabel?.takeIf { it.isNotBlank() }
                ?: source.marks?.audioLabel?.takeIf { it.isNotBlank() }
                ?: source.audio?.takeIf { it.isNotBlank() }
                ?: source.marks?.audio?.takeIf { it.isNotBlank() }
            val language = source.language?.takeIf { it.isNotBlank() }
                ?: source.marks?.language?.takeIf { it.isNotBlank() }
                ?: source.audioInfo?.languages?.firstOrNull { it.isNotBlank() }
            val preferredAudio = source.preferredAudio?.takeIf { it.isNotBlank() }
                ?: source.marks?.preferredAudio?.takeIf { it.isNotBlank() }

            val out = ArrayList<ResolvedStream>(3)
            if (direct != null) {
                out += ResolvedStream(
                    url = direct,
                    isHls = isHls || SniffRules.isHls(direct),
                    headers = emptyMap(),
                    userAgent = userAgent,
                    subtitles = subtitles,
                    quality = quality,
                    audioLabel = audioLabel,
                    language = language,
                    preferredAudio = preferredAudio,
                )
            }
            if (withHeaders != null) {
                val whUserAgent = withHeaders.headers.entries
                    .firstOrNull { it.key.equals("User-Agent", ignoreCase = true) }
                    ?.value?.takeIf { it.isNotBlank() } ?: userAgent
                val whHeaders = withHeaders.headers.filterKeys { !it.equals("User-Agent", ignoreCase = true) }
                val sameAsDirect = direct == withHeaders.url && whHeaders.isEmpty() && whUserAgent == userAgent
                if (!sameAsDirect) {
                    out += ResolvedStream(
                        url = withHeaders.url,
                        isHls = isHls || SniffRules.isHls(withHeaders.url),
                        headers = whHeaders,
                        userAgent = whUserAgent,
                        subtitles = subtitles,
                        quality = quality,
                        audioLabel = audioLabel,
                        language = language,
                        preferredAudio = preferredAudio,
                    )
                }
            }
            val needsProxy = proxyUrl != null &&
                ((direct == null && withHeaders == null) || isHls) &&
                proxyUrl != direct &&
                proxyUrl != withHeaders?.url
            if (needsProxy && proxyUrl != null) {
                out += ResolvedStream(
                    url = proxyUrl,
                    isHls = isHls || SniffRules.isHls(proxyUrl),
                    headers = emptyMap(),
                    userAgent = userAgent,
                    subtitles = subtitles,
                    quality = quality,
                    audioLabel = audioLabel,
                    language = language,
                    preferredAudio = preferredAudio,
                )
            }
            return out
        }
    }
}
