package com.cinebase.core.player

import android.content.Context
import android.webkit.WebSettings
import com.cinebase.core.model.StreamSource
import com.cinebase.core.model.StreamSubtitle
import com.cinebase.core.model.TitleDetail
import com.cinebase.core.network.ApiClient
import com.cinebase.core.network.CineApi
import com.cinebase.core.network.KariApi
import com.cinebase.core.network.KariException
import com.cinebase.core.network.KariSearchResult
import com.cinebase.core.network.KariSource
import com.cinebase.core.network.KariStreamResponse
import com.cinebase.core.network.KariSubtitle
import kotlinx.coroutines.withTimeoutOrNull
import okhttp3.HttpUrl.Companion.toHttpUrlOrNull
import java.util.Locale
import java.util.concurrent.ConcurrentHashMap
import kotlin.coroutines.cancellation.CancellationException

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
    /** Which of Kari's sources found it (e.g. "Vidrift"); null for streams from the CineBase server. */
    val provider: String? = null,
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

// Headers OkHttp / ExoPlayer set themselves, or that only make sense hop by hop: never taken from Kari
private val KARI_DROPPED_HEADERS = setOf(
    "host", "content-length", "connection", "keep-alive", "proxy-connection", "proxy-authenticate",
    "proxy-authorization", "te", "trailer", "transfer-encoding", "upgrade", "accept-encoding", "range",
)
private val HEADER_NAME = Regex("""^[!#$%&'*+.^_`|~0-9A-Za-z-]+$""")
private val MP4_URL = Regex("""\.mp4(?:[?#]|$)""", RegexOption.IGNORE_CASE)
private val ENGLISH = Regex("eng", RegexOption.IGNORE_CASE)
private val VIDORA = Regex("""\bvidora\b""", RegexOption.IGNORE_CASE)

/** Vidora goes last, as in the website's `providerOrder` (public/js/stream-language.js) and services/kari-tv.js. */
private fun KariSource.providerTier(): Int =
    if (VIDORA.containsMatchIn(listOfNotNull(resolver, resolverDisplayName).joinToString(" "))) 1 else 0

/**
 * Kari's headers for a stream's own host, as (headers, User-Agent): the User-Agent goes apart (else
 * [appUserAgent]); hop-by-hop ones and anything OkHttp would refuse (CR / LF, non-ASCII) are dropped.
 */
internal fun kariHeaders(raw: Map<String, String>, appUserAgent: String): Pair<Map<String, String>, String> {
    var ua = appUserAgent
    val headers = LinkedHashMap<String, String>()
    for ((rawName, rawValue) in raw) {
        val name = rawName.trim()
        val value = rawValue.trim()
        if (!HEADER_NAME.matches(name) || value.isEmpty() || !value.all { it == '\t' || it in ' '..'~' }) continue
        when {
            name.equals("User-Agent", ignoreCase = true) -> if (value.length <= 512) ua = value
            name.lowercase() in KARI_DROPPED_HEADERS -> Unit
            else -> headers[name] = value
        }
    }
    return headers to ua
}

/**
 * Subtitles of a Kari answer the website's way: through Kari when it has a `proxyUrl` (already
 * absolute), each file once, "English" when unnamed, default when flagged or English. Seek-preview
 * tracks are left out, as in [mapSubtitles].
 */
internal fun kariSubtitles(subs: List<KariSubtitle>): List<SubtitleTrack> {
    val files = HashSet<String>() // the same file comes through Kari and, for each source, without
    return subs.mapNotNull { s ->
        val url = s.proxyUrl ?: s.url ?: return@mapNotNull null
        if (!files.add(s.url ?: url)) return@mapNotNull null
        val label = s.label ?: s.lang ?: "English"
        if (url.toHttpUrlOrNull() == null || SniffRules.isPreviewSubtitle(url, label)) return@mapNotNull null
        SubtitleTrack(
            url = url,
            label = label,
            isDefault = s.default || ENGLISH.containsMatchIn(label),
            code = StreamOptions.normalizeAudioCode(s.lang ?: s.label)?.takeIf { StreamOptions.isApiAudioCode(it) },
        )
    }.distinctBy { it.url }
}

/**
 * A Kari `/api/stream` answer as ExoPlayer candidates, in Kari's order with Vidora last. Per source:
 * through Kari's proxy first, as the website and the CineBase server do (some links only work from
 * Kari's own address), then at its own host with the headers Kari names. DASH is skipped, and so is
 * anything neither HLS nor MP4 (the website's player doesn't play those either). Anime carry no
 * language marks: sub / dub is their choice, as on the website.
 */
internal fun kariCandidates(answer: KariStreamResponse, userAgent: String, anime: Boolean): List<ResolvedStream> {
    class Kept(val source: KariSource, val url: String?, val proxy: String?, val isHls: Boolean)
    val kept = answer.sources.mapNotNull { s ->
        val url = s.url?.trim()?.takeIf { it.isNotEmpty() }
        val proxy = s.proxyUrl?.trim()?.takeIf { it.isNotEmpty() }
        if (url == null && proxy == null) return@mapNotNull null
        val type = s.type?.trim()?.lowercase()
        if (type == "dash" || url.orEmpty().lowercase().contains(".mpd")) return@mapNotNull null
        val isHls = type == "hls" || url.orEmpty().contains(".m3u8")
        val isMp4 = type == "mp4" || MP4_URL.containsMatchIn(url.orEmpty())
        if (!isHls && !isMp4) return@mapNotNull null
        Kept(s, url, proxy, isHls)
    }.sortedBy { it.source.providerTier() } // stable: Kari's order otherwise
    val subtitles = kariSubtitles(answer.subtitles + kept.flatMap { it.source.subtitles })
    val result = mutableListOf<ResolvedStream>()
    for (k in kept) {
        val s = k.source
        val quality = s.quality?.trim()?.takeIf { it.isNotEmpty() } ?: s.height?.takeIf { it > 0 }?.let { "${it}p" }
        fun add(url: String, headers: Map<String, String>, ua: String) {
            if (url.toHttpUrlOrNull() == null) return
            if (result.any { it.url == url && it.headers == headers && it.userAgent == ua }) return
            result += ResolvedStream(
                url = url,
                isHls = k.isHls || SniffRules.isHls(url),
                headers = headers,
                userAgent = ua,
                subtitles = subtitles,
                quality = quality,
                audioLabel = s.audioLabel.takeUnless { anime },
                language = s.language.takeUnless { anime },
                preferredAudio = s.preferredAudio.takeUnless { anime },
                provider = s.resolverDisplayName ?: s.resolver,
            )
        }
        k.proxy?.let { add(it, emptyMap(), userAgent) }
        k.url?.let { url ->
            val (headers, ua) = kariHeaders(s.headers, userAgent)
            add(url, headers, ua)
        }
    }
    return result
}

/**
 * Direct (Auto) streams. With a [kari], Kari is asked first, the way the website's player does: a quick
 * (or, with `all`, full) answer for the TMDB id, else search -> episodes -> stream. When Kari isn't
 * there, fails, takes too long or has nothing, the /api/v1/streams endpoints answer as before.
 */
class DirectStreamResolver(
    private val api: CineApi,
    private val apiClient: ApiClient,
    private val userAgent: String,
    private val kari: KariApi? = null,
) {
    // Searches that found nothing a moment ago: the "all servers" retry right after doesn't search again
    private val kariFoundNothing = ConcurrentHashMap<String, Long>()

    /**
     * Candidate streams, Kari's first (in Kari's order), else the server's order (the first answered
     * fastest). Throws ApiException / IOException when no server has the title.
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
        val fromKari = askKari(detail, source, season, episode, all)
        if (fromKari.isNotEmpty()) return fromKari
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

    // ------------------------------------------------------------ Kari

    /** Kari's streams, or empty: then the CineBase server is asked. Only cancellation gets out of here. */
    private suspend fun askKari(
        detail: TitleDetail,
        source: PlaybackSource.Direct,
        season: Int?,
        episode: Int?,
        all: Boolean,
    ): List<ResolvedStream> {
        val kari = kari ?: return emptyList()
        if (kari.isCoolingDown) return emptyList()
        return try {
            if (kari.baseUrl() == null) return emptyList()
            // Like the website: a sleeping Kari gets about a minute, then ours is asked instead
            val budget = if (detail.isAnime) KARI_ANIME_BUDGET_MS else KARI_BUDGET_MS
            withTimeoutOrNull(budget) { kariStreams(kari, detail, source, season, episode, all) }
                ?: emptyList<ResolvedStream>().also { System.err.println("Kari: no answer after ${budget / 1000} s") }
        } catch (e: CancellationException) {
            throw e
        } catch (e: Exception) {
            System.err.println("Kari: ${e.message}")
            emptyList()
        }
    }

    private suspend fun kariStreams(
        kari: KariApi,
        detail: TitleDetail,
        source: PlaybackSource.Direct,
        season: Int?,
        episode: Int?,
        all: Boolean,
    ): List<ResolvedStream> {
        val item = detail.item
        val anime = detail.isAnime
        val series = !anime && item.type == "Series"
        val mode = when {
            anime -> KariApi.MODE_ANIME
            series -> KariApi.MODE_TV
            else -> KariApi.MODE_MOVIES
        }
        val tmdbId = item.tmdbId?.trim()
        // Films and shows with a TMDB id: one question, quick (verified start) or everything
        if (!anime && tmdbId != null && POSITIVE_ID.matches(tmdbId)) {
            val s = if (series) season ?: 1 else null
            val e = if (series) episode ?: 1 else null
            try {
                val answer = if (all) kari.fullStream(tmdbId, mode, s, e) else kari.quickStream(tmdbId, mode, s, e)
                val streams = kariCandidates(answer, userAgent, anime = false)
                if (streams.isNotEmpty()) return streams
            } catch (ex: KariException) {
                if (ex.down) throw ex
                System.err.println("Kari: ${ex.message}")
            }
        }

        // Else by name, like fetchKariDirect in public/js/player.js
        val title = item.title.trim()
        if (title.isEmpty()) return emptyList()
        val audio = if (anime) source.audio else null
        val key = "$mode:${item.anilistId ?: tmdbId ?: title}:${season ?: 1}:${episode ?: 1}:${audio.orEmpty()}"
        val now = System.currentTimeMillis()
        if ((kariFoundNothing[key] ?: 0L) > now) return emptyList()
        val found = searchKari(kari, detail, mode, title, season, episode, audio)
        if (found.isEmpty()) {
            if (kariFoundNothing.size > 100) kariFoundNothing.entries.removeIf { it.value <= now }
            kariFoundNothing[key] = now + KARI_NOTHING_TTL_MS
        }
        return found
    }

    /** Up to 3 search results, best first; the first one with a playable stream wins. */
    private suspend fun searchKari(
        kari: KariApi,
        detail: TitleDetail,
        mode: String,
        title: String,
        season: Int?,
        episode: Int?,
        audio: String?,
    ): List<ResolvedStream> {
        val item = detail.item
        val results = kari.search(title, mode)
        val matches = KariApi.matches(results, tmdbId = item.tmdbId, anilistId = item.anilistId, title = title, year = item.releaseYear)
            .take(KARI_MATCHES)
        if (matches.isEmpty()) System.err.println("Kari: nothing found for \"$title\" ($mode)")
        for (match in matches) {
            try {
                val streams = matchStreams(kari, match, detail, mode, title, season, episode, audio)
                if (streams.isNotEmpty()) return streams
            } catch (e: KariException) {
                if (e.down) throw e
                System.err.println("Kari: ${match.provider}: ${e.message}")
            }
        }
        return emptyList()
    }

    /** The streams of one search result: for a show or anime only of the very episode asked for. */
    private suspend fun matchStreams(
        kari: KariApi,
        match: KariSearchResult,
        detail: TitleDetail,
        mode: String,
        title: String,
        season: Int?,
        episode: Int?,
        audio: String?,
    ): List<ResolvedStream> {
        val item = detail.item
        val anime = detail.isAnime
        val episodic = anime || mode == KariApi.MODE_TV
        val id = match.id ?: return emptyList()
        val provider = match.provider ?: return emptyList()
        val matchTitle = match.title ?: title
        val tmdbId = match.tmdbId ?: item.tmdbId
        val anilistId = match.anilistId ?: item.anilistId
        var epId = id
        // Anime are numbered straight through (the app's anime "season" is only a 100-episode tab)
        var epSeason = if (anime) 1 else season?.takeIf { it > 0 } ?: 1
        var epNum = episode?.takeIf { it > 0 } ?: 1
        if (episodic) {
            val list = kari.episodes(id, provider, mode, matchTitle, tmdbId, anilistId, audio)
            if (list.isNotEmpty()) {
                val picked = KariApi.pickEpisode(list, epSeason, epNum, anime)
                if (picked == null) {
                    System.err.println("Kari: $provider does not have episode $epNum${if (anime) "" else " of season $epSeason"}")
                    return emptyList()
                }
                epId = picked.id ?: return emptyList()
                KariApi.jsNumber(picked.season).takeIf { it.isFinite() && it != 0.0 }?.let { epSeason = it.toInt() }
                KariApi.jsNumber(picked.episode).takeIf { it.isFinite() && it != 0.0 }?.let { epNum = it.toInt() }
            }
        }
        val answer = kari.stream(
            id = epId,
            mediaId = id,
            provider = provider,
            mode = mode,
            title = matchTitle,
            season = if (episodic) epSeason else null,
            episode = if (episodic) epNum else null,
            tmdbId = tmdbId,
            anilistId = anilistId,
            audio = audio,
            all = !anime,
        )
        return kariCandidates(answer, userAgent, anime)
    }

    private companion object {
        val POSITIVE_ID = Regex("""^[1-9]\d*$""")
        const val KARI_MATCHES = 3
        const val KARI_BUDGET_MS = 75_000L
        const val KARI_ANIME_BUDGET_MS = 45_000L
        const val KARI_NOTHING_TTL_MS = 2 * 60 * 1000L
    }
}
