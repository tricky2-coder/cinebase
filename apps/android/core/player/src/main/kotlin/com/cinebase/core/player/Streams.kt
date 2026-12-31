package com.cinebase.core.player

import android.content.Context
import android.webkit.WebSettings
import com.cinebase.core.model.StreamSource
import com.cinebase.core.model.StreamSubtitle
import com.cinebase.core.model.TitleDetail
import com.cinebase.core.network.ApiClient
import com.cinebase.core.network.CineApi
import java.util.Locale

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

data class SubtitleTrack(
    val url: String,
    val label: String?,
    val isDefault: Boolean,
    val code: String? = null,
)

/** Distinct audio language choice inferred from server [ResolvedStream] metadata. */
data class StreamAudioChoice(
    val code: String,
    val label: String,
)

object StreamOptions {
    private val QUALITY_NUMBER = Regex("""(\d{3,4})p?""", RegexOption.IGNORE_CASE)
    private val ISO_LANG_TAG = Regex("""^[a-z]{2,3}(-[a-z0-9]{2,4})?$""", RegexOption.IGNORE_CASE)

    private val LANG_ALIASES = mapOf(
        "en" to ("en" to "English"),
        "eng" to ("en" to "English"),
        "english" to ("en" to "English"),
        "hi" to ("hi" to "Hindi"),
        "hin" to ("hi" to "Hindi"),
        "hindi" to ("hi" to "Hindi"),
        "ja" to ("ja" to "Japanese"),
        "jp" to ("ja" to "Japanese"),
        "jpn" to ("ja" to "Japanese"),
        "japanese" to ("ja" to "Japanese"),
        "ko" to ("ko" to "Korean"),
        "kor" to ("ko" to "Korean"),
        "korean" to ("ko" to "Korean"),
        "zh" to ("zh" to "Chinese"),
        "zho" to ("zh" to "Chinese"),
        "chi" to ("zh" to "Chinese"),
        "chinese" to ("zh" to "Chinese"),
        "es" to ("es" to "Spanish"),
        "spa" to ("es" to "Spanish"),
        "spanish" to ("es" to "Spanish"),
        "fr" to ("fr" to "French"),
        "fra" to ("fr" to "French"),
        "fre" to ("fr" to "French"),
        "french" to ("fr" to "French"),
        "de" to ("de" to "German"),
        "deu" to ("de" to "German"),
        "ger" to ("de" to "German"),
        "german" to ("de" to "German"),
        "it" to ("it" to "Italian"),
        "ita" to ("it" to "Italian"),
        "italian" to ("it" to "Italian"),
        "pt" to ("pt" to "Portuguese"),
        "por" to ("pt" to "Portuguese"),
        "portuguese" to ("pt" to "Portuguese"),
        "ru" to ("ru" to "Russian"),
        "rus" to ("ru" to "Russian"),
        "russian" to ("ru" to "Russian"),
        "ar" to ("ar" to "Arabic"),
        "ara" to ("ar" to "Arabic"),
        "arabic" to ("ar" to "Arabic"),
        "ta" to ("ta" to "Tamil"),
        "tam" to ("ta" to "Tamil"),
        "tamil" to ("ta" to "Tamil"),
        "te" to ("te" to "Telugu"),
        "tel" to ("te" to "Telugu"),
        "telugu" to ("te" to "Telugu"),
        "ml" to ("ml" to "Malayalam"),
        "mal" to ("ml" to "Malayalam"),
        "malayalam" to ("ml" to "Malayalam"),
        "bn" to ("bn" to "Bengali"),
        "ben" to ("bn" to "Bengali"),
        "bengali" to ("bn" to "Bengali"),
        "tr" to ("tr" to "Turkish"),
        "tur" to ("tr" to "Turkish"),
        "turkish" to ("tr" to "Turkish"),
        "th" to ("th" to "Thai"),
        "tha" to ("th" to "Thai"),
        "thai" to ("th" to "Thai"),
        "vi" to ("vi" to "Vietnamese"),
        "vie" to ("vi" to "Vietnamese"),
        "vietnamese" to ("vi" to "Vietnamese"),
        "id" to ("id" to "Indonesian"),
        "ind" to ("id" to "Indonesian"),
        "indonesian" to ("id" to "Indonesian"),
        "pl" to ("pl" to "Polish"),
        "pol" to ("pl" to "Polish"),
        "polish" to ("pl" to "Polish"),
    )

    fun normalizeAudioCode(raw: String?): String? {
        val cleaned = raw?.trim()?.lowercase().orEmpty()
        if (cleaned.isEmpty() || cleaned == "und" || cleaned == "unknown") return null
        LANG_ALIASES[cleaned]?.let { return it.first }
        if (ISO_LANG_TAG.matches(cleaned)) return cleaned.substringBefore('-')
        return cleaned
    }

    fun isApiAudioCode(code: String?): Boolean {
        val normalized = code?.trim()?.lowercase().orEmpty()
        return ISO_LANG_TAG.matches(normalized) && normalized != "und"
    }

    fun audioDisplayLabel(rawCode: String?, rawLabel: String? = null): String {
        val labelTrim = rawLabel?.trim()?.takeIf { it.isNotEmpty() }
        val codeClean = rawCode?.trim()?.lowercase().orEmpty()
        LANG_ALIASES[codeClean]?.let { return it.second }
        if (labelTrim != null) {
            LANG_ALIASES[labelTrim.lowercase()]?.let { return it.second }
            if (!ISO_LANG_TAG.matches(labelTrim)) return labelTrim
        }
        if (codeClean.isNotEmpty() && ISO_LANG_TAG.matches(codeClean)) {
            val display = Locale.forLanguageTag(codeClean).displayLanguage
            if (display.isNotBlank() && !display.equals(codeClean, ignoreCase = true)) return display
        }
        return labelTrim ?: rawCode?.trim()?.replaceFirstChar { it.uppercase() }.orEmpty()
    }

    fun audioChoice(stream: ResolvedStream): StreamAudioChoice? {
        val primary = stream.language?.takeIf { it.isNotBlank() }
            ?: stream.preferredAudio?.takeIf { it.isNotBlank() }
            ?: stream.audioLabel?.takeIf { it.isNotBlank() }
            ?: return null
        val code = normalizeAudioCode(primary) ?: return null
        val label = audioDisplayLabel(code, stream.audioLabel ?: stream.language ?: stream.preferredAudio)
        if (label.isBlank()) return null
        return StreamAudioChoice(code, label)
    }

    fun serverAudioChoices(candidates: List<ResolvedStream>): List<StreamAudioChoice> =
        candidates.mapNotNull(::audioChoice).distinctBy { it.code.lowercase() }

    fun normalizeQuality(raw: String?): String? {
        val cleaned = raw?.trim().orEmpty()
        if (cleaned.isEmpty() || cleaned.equals("auto", ignoreCase = true) || cleaned.equals("unknown", ignoreCase = true)) {
            return null
        }
        return cleaned
    }

    fun qualityRank(label: String): Int {
        val clean = label.trim().lowercase()
        return when {
            clean == "4k" || clean == "uhd" || clean.contains("2160") -> 2160
            clean == "2k" || clean == "qhd" || clean.contains("1440") -> 1440
            clean == "fhd" || clean.contains("1080") -> 1080
            clean == "hd" || clean.contains("720") -> 720
            clean == "sd" || clean.contains("480") -> 480
            else -> QUALITY_NUMBER.find(clean)?.groupValues?.get(1)?.toIntOrNull() ?: 0
        }
    }

    fun serverQualities(candidates: List<ResolvedStream>): List<String> =
        candidates.mapNotNull { normalizeQuality(it.quality) }
            .distinctBy { q ->
                val rank = qualityRank(q)
                if (rank > 0) "r:$rank" else "l:${q.lowercase()}"
            }
            .sortedByDescending(::qualityRank)

    fun qualitiesMatch(a: String?, b: String?): Boolean {
        val qa = normalizeQuality(a) ?: return false
        val qb = normalizeQuality(b) ?: return false
        val ra = qualityRank(qa)
        val rb = qualityRank(qb)
        return if (ra > 0 && rb > 0) ra == rb else qa.equals(qb, ignoreCase = true)
    }

    fun findBestCandidate(
        candidates: List<ResolvedStream>,
        audioCode: String? = null,
        quality: String? = null,
    ): ResolvedStream? {
        if (candidates.isEmpty()) return null
        val targetAudio = normalizeAudioCode(audioCode)
        val targetQuality = normalizeQuality(quality)
        if (targetAudio != null && targetQuality != null) {
            candidates.firstOrNull {
                audioChoice(it)?.code.equals(targetAudio, ignoreCase = true) && qualitiesMatch(it.quality, targetQuality)
            }?.let { return it }
        }
        if (targetAudio != null) {
            candidates.firstOrNull { audioChoice(it)?.code.equals(targetAudio, ignoreCase = true) }?.let { return it }
        }
        if (targetQuality != null) {
            candidates.firstOrNull { qualitiesMatch(it.quality, targetQuality) }?.let { return it }
        }
        return null
    }

    /** Remaining fallback candidates after [selected], keeping matching-audio candidates ahead of others. */
    fun remainingCandidates(
        allCandidates: List<ResolvedStream>,
        selected: ResolvedStream,
        audioCode: String? = null,
    ): ArrayDeque<ResolvedStream> {
        val targetAudio = normalizeAudioCode(audioCode)
        val others = allCandidates.filter { it !== selected && it != selected }
        if (targetAudio == null) return ArrayDeque(others)
        val (sameAudio, diffAudio) = others.partition {
            audioChoice(it)?.code.equals(targetAudio, ignoreCase = true)
        }
        return ArrayDeque(sameAudio + diffAudio)
    }
}

/** Filters preview/sprite tracks, resolves relative URLs, and maps [StreamSubtitle] DTOs to [SubtitleTrack]. */
fun mapSubtitles(
    raw: List<StreamSubtitle>,
    resolveUrl: (String) -> String?,
): List<SubtitleTrack> = raw.mapNotNull { s ->
    val label = s.label?.takeIf { it.isNotBlank() } ?: s.lang?.takeIf { it.isNotBlank() }
    if (s.url.isBlank() || SniffRules.isPreviewSubtitle(s.url, label.orEmpty())) return@mapNotNull null
    resolveUrl(s.url)?.let { resolved ->
        SubtitleTrack(
            url = resolved,
            label = label,
            isDefault = s.default,
            code = s.code?.takeIf { it.isNotBlank() },
        )
    }
}.distinctBy { it.url }

object UserAgents {
    /**
     * The device's Chrome WebView user agent without the markers that identify an in-app WebView
     * ("; wv" and "Version/4.0"), which some stream hosts refuse.
     */
    fun browser(webViewUserAgent: String): String =
        webViewUserAgent.replace("; wv)", ")").replace("Version/4.0 ", "")

    /**
     * Never throws: while Amazon WebView is missing or being updated, getDefaultUserAgent fails,
     * and Direct playback (which only needs the string) must still work.
     */
    fun browser(context: Context): String =
        runCatching { browser(WebSettings.getDefaultUserAgent(context)) }.getOrDefault(FALLBACK)

    /** A current desktop-class Chrome on Android TV, used only when the WebView can't be asked. */
    private const val FALLBACK =
        "Mozilla/5.0 (Linux; Android 11; AFTKA) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/130.0.0.0 Safari/537.36"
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
    val quality = source.quality?.takeIf { it.isNotBlank() }
    val audioLabel = source.audioLabel?.takeIf { it.isNotBlank() }
        ?: source.marks?.audioLabel?.takeIf { it.isNotBlank() }
    val language = source.language?.takeIf { it.isNotBlank() }
        ?: source.marks?.language?.takeIf { it.isNotBlank() }
    val preferredAudio = source.preferredAudio?.takeIf { it.isNotBlank() }
        ?: source.marks?.preferredAudio?.takeIf { it.isNotBlank() }
    fun addIfNew(url: String, headers: Map<String, String> = emptyMap(), ua: String = userAgent) {
        if (url.isBlank()) return
        if (result.any { it.url == url && it.headers == headers && it.userAgent == ua }) return
        result += ResolvedStream(
            url = url,
            isHls = source.isM3U8 || SniffRules.isHls(url),
            headers = headers,
            userAgent = ua,
            subtitles = subtitles,
            quality = quality,
            audioLabel = audioLabel,
            language = language,
            preferredAudio = preferredAudio,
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
            val mediaId = item.tmdbId ?: item.imdbId ?: return emptyList()
            api.mediaStreams(
                title = item.title,
                year = item.releaseYear,
                tmdbId = mediaId,
                type = if (isSeries) "Series" else "Movie",
                season = if (isSeries) season ?: 1 else null,
                episode = if (isSeries) episode ?: 1 else null,
                all = all,
                quality = quality,
                audioLang = audioLang,
                subLang = subLang,
            )
        }
        val subtitles = mapSubtitles(response.subtitles, apiClient::resolve)
        return response.sources.flatMap { s ->
            streamCandidates(s, subtitles, userAgent, apiClient::resolve)
        }
    }
}
