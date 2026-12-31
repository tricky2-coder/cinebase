package com.cinebase.core.network

import com.cinebase.core.model.CineJson
import com.cinebase.core.model.LenientBoolean
import com.cinebase.core.model.LenientInt
import com.cinebase.core.model.LenientString
import kotlinx.coroutines.CoroutineExceptionHandler
import kotlinx.coroutines.CoroutineScope
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.SupervisorJob
import kotlinx.coroutines.launch
import kotlinx.coroutines.sync.Mutex
import kotlinx.coroutines.sync.withLock
import kotlinx.coroutines.withContext
import kotlinx.serialization.KSerializer
import kotlinx.serialization.Serializable
import kotlinx.serialization.builtins.ListSerializer
import kotlinx.serialization.builtins.MapSerializer
import kotlinx.serialization.builtins.serializer
import kotlinx.serialization.encoding.Decoder
import kotlinx.serialization.encoding.Encoder
import kotlinx.serialization.json.JsonArray
import kotlinx.serialization.json.JsonDecoder
import kotlinx.serialization.json.JsonObject
import kotlinx.serialization.json.JsonPrimitive
import okhttp3.Authenticator
import okhttp3.CookieJar
import okhttp3.HttpUrl
import okhttp3.HttpUrl.Companion.toHttpUrlOrNull
import okhttp3.OkHttpClient
import okhttp3.Request
import java.io.IOException
import java.io.InterruptedIOException
import java.text.Normalizer
import java.util.concurrent.TimeUnit
import java.util.concurrent.atomic.AtomicLong

/**
 * Client for Kari (kari-api), the stream finder the website's player asks first. Same REST calls as
 * public/js/player.js: a quick or full `/api/stream` for a TMDB id, else `/api/search` ->
 * `/api/episodes` -> `/api/stream`.
 *
 * Where Kari is: [configuredUrl] (BuildConfig) when set, else the CineBase server says
 * (`GET /api/v1/kari`, asked once per process; "none" is remembered for 10 minutes, a failed
 * question is asked again next time).
 *
 * Kari is another host: requests go out on [ApiClient.externalHttpClient] and never carry the
 * CineBase token or cookies. Every call throws [KariException] (or CancellationException).
 */
class KariApi(
    private val apiClient: ApiClient,
    configuredUrl: String? = null,
    httpClient: OkHttpClient = apiClient.externalHttpClient,
    private val clock: () -> Long = System::currentTimeMillis,
) {
    private val configured: HttpUrl? = parseBaseUrl(configuredUrl)

    // Whatever client was passed in: no authenticator, no cookies, and no Authorization header on the wire.
    private val plain: OkHttpClient = httpClient.newBuilder()
        .cookieJar(CookieJar.NO_COOKIES)
        .authenticator(Authenticator.NONE)
        .addNetworkInterceptor { chain -> chain.proceed(chain.request().newBuilder().removeHeader("Authorization").build()) }
        .build()

    // A sleeping free host needs about a minute to answer the first question
    private val slowClient = plain.newBuilder()
        .readTimeout(STREAM_TIMEOUT_SEC, TimeUnit.SECONDS)
        .callTimeout(STREAM_TIMEOUT_SEC, TimeUnit.SECONDS)
        .build()
    private val fastClient = plain.newBuilder()
        .readTimeout(LOOKUP_TIMEOUT_SEC, TimeUnit.SECONDS)
        .callTimeout(LOOKUP_TIMEOUT_SEC, TimeUnit.SECONDS)
        .build()
    private val healthClient = plain.newBuilder()
        .readTimeout(HEALTH_TIMEOUT_SEC, TimeUnit.SECONDS)
        .callTimeout(HEALTH_TIMEOUT_SEC, TimeUnit.SECONDS)
        .build()

    @Volatile private var known: HttpUrl? = configured
    @Volatile private var noneUntil = 0L
    private val lookupLock = Mutex()

    @Volatile private var downUntil = 0L
    private val lastWarmUp = AtomicLong(0)
    // A warm-up must never crash the app, whatever goes wrong in it
    private val scope = CoroutineScope(SupervisorJob() + Dispatchers.IO + CoroutineExceptionHandler { _, _ -> })

    /** Kari failed as a whole a moment ago (no answer, 5xx, rate limit): ask the CineBase server instead for now. */
    val isCoolingDown: Boolean get() = clock() < downUntil

    /** Kari's address, or null when there is none (or the server can't be asked right now). */
    suspend fun baseUrl(): HttpUrl? {
        known?.let { return it }
        if (clock() < noneUntil) return null
        return lookupLock.withLock {
            known ?: if (clock() < noneUntil) null else lookUp()
        }
    }

    private suspend fun lookUp(): HttpUrl? {
        val answer = try {
            apiClient.get<KariConfig>("kari")
        } catch (e: ApiException) {
            // An older server without the route won't have one in a minute either
            if (e.status == 404) noneUntil = clock() + NONE_TTL_MS
            return null
        } catch (e: IOException) {
            return null // offline: ask again next time
        } catch (e: IllegalArgumentException) {
            return null // an answer that can't be read (kotlinx.serialization errors extend it)
        }
        val url = parseBaseUrl(answer.url)
        if (url == null) noneUntil = clock() + NONE_TTL_MS else known = url
        return url
    }

    /**
     * Free hosts put Kari to sleep; a question now may have it up by the time somebody presses Play.
     * Fire and forget, at most every 5 minutes. An answer also ends [isCoolingDown].
     */
    fun warmUp() {
        val now = clock()
        val last = lastWarmUp.get()
        if (last != 0L && now - last < WARM_UP_EVERY_MS) return
        if (!lastWarmUp.compareAndSet(last, now)) return
        scope.launch {
            val base = try {
                baseUrl()
            } catch (e: Exception) {
                null
            }
            if (base == null) {
                lastWarmUp.set(0) // perhaps there is one next time
                return@launch
            }
            try {
                val request = Request.Builder().url(endpoint(base, "api/health", emptyList())).get().build()
                healthClient.newCall(request).await().use { r -> if (r.isSuccessful) downUntil = 0 }
            } catch (e: Exception) {
                lastWarmUp.set(clock() - WARM_UP_EVERY_MS + WARM_UP_RETRY_MS) // again in a minute
            }
        }
    }

    // ------------------------------------------------------------ typed calls

    /**
     * Kari's quick answer for a TMDB title: a startup snapshot whose first stream it has checked.
     * [mode] is [MODE_MOVIES] or [MODE_TV] (then [season] and [episode] are sent).
     */
    suspend fun quickStream(tmdbId: String, mode: String, season: Int? = null, episode: Int? = null): KariStreamResponse =
        getJson(slowClient, STREAM_PATH, tmdbQuery(tmdbId, mode, season, episode, "quick"), KariStreamResponse.serializer(), timeoutIsDown = true)
            .absolutized()

    /** Every source Kari has for a TMDB title (`startup=full&all=1`): slower than [quickStream]. */
    suspend fun fullStream(tmdbId: String, mode: String, season: Int? = null, episode: Int? = null): KariStreamResponse =
        getJson(
            slowClient,
            STREAM_PATH,
            tmdbQuery(tmdbId, mode, season, episode, "full") + listOf("all" to "1"),
            KariStreamResponse.serializer(),
            timeoutIsDown = true,
        ).absolutized()

    /** `/api/search?q&mode`. Pick from the results with [matches]. */
    suspend fun search(query: String, mode: String): List<KariSearchResult> =
        getJson(fastClient, "api/search", listOf("q" to query, "mode" to mode), KariSearchResponse.serializer(), timeoutIsDown = true)
            .results

    /** `/api/episodes` of one search result. [audio] ("sub" / "dub") only for anime. */
    suspend fun episodes(
        id: String,
        provider: String,
        mode: String,
        title: String?,
        tmdbId: String?,
        anilistId: String?,
        audio: String? = null,
    ): List<KariEpisode> =
        getJson(
            fastClient,
            "api/episodes",
            listOf(
                "id" to id,
                "provider" to provider,
                "mode" to mode,
                "title" to title,
                "tmdbId" to tmdbId,
                "anilistId" to anilistId,
                "audio" to audio,
            ),
            KariEpisodesResponse.serializer(),
            timeoutIsDown = true,
        ).episodes

    /**
     * `/api/stream` for one search result ([mediaId]) or one of its episodes ([id]). A timeout here is
     * this source being slow, not Kari being down.
     */
    suspend fun stream(
        id: String,
        mediaId: String,
        provider: String,
        mode: String,
        title: String?,
        season: Int? = null,
        episode: Int? = null,
        tmdbId: String? = null,
        anilistId: String? = null,
        audio: String? = null,
        all: Boolean = false,
    ): KariStreamResponse =
        getJson(
            slowClient,
            STREAM_PATH,
            listOf(
                "id" to id,
                "mediaId" to mediaId,
                "provider" to provider,
                "mode" to mode,
                "title" to title,
                "season" to season?.toString(),
                "episode" to episode?.toString(),
                "tmdbId" to tmdbId,
                "anilistId" to anilistId,
                "audio" to audio,
                "all" to if (all) "1" else null,
                "externalSkip" to "1",
            ),
            KariStreamResponse.serializer(),
            timeoutIsDown = false,
        ).absolutized()

    // ------------------------------------------------------------ plumbing

    private fun tmdbQuery(tmdbId: String, mode: String, season: Int?, episode: Int?, startup: String): List<Pair<String, String?>> {
        // Same as quickQuery in public/js/stream-language.js, plus externalSkip=1 like the player adds
        val tv = mode == MODE_TV
        return listOf(
            "id" to tmdbId,
            "mediaId" to tmdbId,
            "tmdbId" to tmdbId,
            "provider" to "vidrift",
            "mode" to mode,
            "startup" to startup,
            "season" to if (tv) (season ?: 1).toString() else null,
            "episode" to if (tv) (episode ?: 1).toString() else null,
            "externalSkip" to "1",
        )
    }

    private suspend fun KariStreamResponse.absolutized(): KariStreamResponse {
        val base = baseUrl() ?: return this
        fun KariSubtitle.abs() = copy(proxyUrl = absolutize(proxyUrl, base))
        return copy(
            sources = sources.map { s -> s.copy(proxyUrl = absolutize(s.proxyUrl, base), subtitles = s.subtitles.map { it.abs() }) },
            subtitles = subtitles.map { it.abs() },
        )
    }

    private suspend fun <T> getJson(
        client: OkHttpClient,
        path: String,
        query: List<Pair<String, String?>>,
        serializer: KSerializer<T>,
        timeoutIsDown: Boolean,
    ): T = withContext(Dispatchers.IO) {
        val base = baseUrl() ?: throw KariException("Kari is not configured")
        val request = Request.Builder()
            .url(endpoint(base, path, query))
            .header("Accept", "application/json")
            .get()
            .build()
        // Only Kari as a whole having a problem counts as down. A title it lacks, or one slow source, doesn't.
        fun failed(e: IOException): KariException {
            val down = e !is InterruptedIOException || timeoutIsDown
            if (down) markDown()
            return KariException("/$path: ${e::class.simpleName}: ${e.message}", down = down, cause = e)
        }
        val response = try {
            client.newCall(request).await()
        } catch (e: IOException) {
            throw failed(e)
        }
        response.use { r ->
            val text = try {
                r.body?.string().orEmpty()
            } catch (e: IOException) {
                throw failed(e)
            }
            if (!r.isSuccessful) {
                val oneSource = path == STREAM_PATH
                val down = r.code == 401 || r.code == 429 || (!oneSource && (r.code == 403 || r.code >= 500))
                if (down) markDown()
                throw KariException("/$path: HTTP ${r.code}${errorOf(text)}", status = r.code, down = down)
            }
            try {
                CineJson.decodeFromString(serializer, text)
            } catch (e: IllegalArgumentException) {
                markDown()
                throw KariException("/$path: the answer is not JSON", status = r.code, down = true, cause = e)
            }
        }
    }

    private fun markDown() {
        downUntil = clock() + COOLDOWN_MS
    }

    private fun errorOf(text: String): String {
        val error = runCatching { (CineJson.parseToJsonElement(text) as? JsonObject)?.get("error") as? JsonPrimitive }
            .getOrNull()?.takeIf { it.isString }?.content ?: return ""
        return " (" + error.replace(TOKEN_PARAM, "token=...").take(200) + ")"
    }

    companion object {
        const val MODE_MOVIES = "movies"
        const val MODE_TV = "tv"
        const val MODE_ANIME = "anime"

        private const val STREAM_PATH = "api/stream"
        private const val STREAM_TIMEOUT_SEC = 60L
        private const val LOOKUP_TIMEOUT_SEC = 20L
        private const val HEALTH_TIMEOUT_SEC = 30L
        private const val NONE_TTL_MS = 10 * 60 * 1000L
        private const val COOLDOWN_MS = 2 * 60 * 1000L
        private const val WARM_UP_EVERY_MS = 5 * 60 * 1000L
        private const val WARM_UP_RETRY_MS = 60 * 1000L
        private val TOKEN_PARAM = Regex("""token=[\w.-]+""")
        private val NOT_LETTER_OR_DIGIT = Regex("""[^\p{L}\p{N}]+""")
        private val JS_NUMBER = Regex("""^[+-]?(\d+\.?\d*|\.\d+)([eE][+-]?\d+)?$""")

        /** "https://kari.example/" -> https://kari.example ; null for blank or anything not http(s). */
        fun parseBaseUrl(raw: String?): HttpUrl? {
            val trimmed = raw?.trim()?.trimEnd('/')?.takeIf { it.isNotEmpty() } ?: return null
            return trimmed.toHttpUrlOrNull()
        }

        private fun endpoint(base: HttpUrl, path: String, query: List<Pair<String, String?>>): HttpUrl {
            val b = base.newBuilder().query(null).fragment(null).addPathSegments(path)
            query.forEach { (k, v) -> if (!v.isNullOrBlank()) b.addQueryParameter(k, v) }
            return b.build()
        }

        /**
         * Kari's `proxyUrl` may be relative to Kari ("/api/proxy?..."): made absolute the way the
         * website does it (`${base}/${path}`, so a base with a path keeps it). Absolute ones stay.
         */
        fun absolutize(proxyUrl: String?, base: HttpUrl): String? {
            val raw = proxyUrl?.trim()?.takeIf { it.isNotEmpty() } ?: return null
            if (raw.startsWith("http://", ignoreCase = true) || raw.startsWith("https://", ignoreCase = true)) return raw
            val root = base.newBuilder().query(null).fragment(null).build().toString().trimEnd('/')
            return root + (if (raw.startsWith("/")) "" else "/") + raw
        }

        /**
         * The search results worth trying, best first. Same rules as `kariMatches` in public/js/player.js
         * (and `searchMatches` in services/kari-client.js): a known, different AniList / TMDB id never
         * plays; the same id scores 4, the same title 3 (1 when the years differ), another title 0.
         * When nothing scores above 0, only the top-rated one is tried.
         */
        fun matches(
            results: List<KariSearchResult>,
            tmdbId: String?,
            anilistId: String?,
            title: String?,
            year: String?,
        ): List<KariSearchResult> {
            fun known(ours: String?, theirs: String?) = jsNumber(ours) > 0 && jsNumber(theirs) > 0
            fun score(r: KariSearchResult): Int {
                if (known(anilistId, r.anilistId)) return if (jsNumber(r.anilistId) == jsNumber(anilistId)) 4 else -1
                if (known(tmdbId, r.tmdbId)) return if (jsNumber(r.tmdbId) == jsNumber(tmdbId)) 4 else -1
                if (plainTitle(r.title) != plainTitle(title)) return 0
                return if (year.isNullOrEmpty() || r.year.isNullOrEmpty() || r.year == year) 3 else 1
            }
            val rated = results
                .filter { it.id != null && it.provider != null }
                .map { it to score(it) }
                .filter { it.second >= 0 }
                .sortedByDescending { it.second } // stable, like Array.prototype.sort
            val best = rated.filter { it.second > 0 }
            return (best.ifEmpty { rated.take(1) }).map { it.first }
        }

        /**
         * The wanted episode from `/api/episodes`, or null when Kari's list doesn't have it (then that
         * search result must not play: another episode is never a stand-in). Anime ignore the season.
         */
        fun pickEpisode(episodes: List<KariEpisode>, season: Int, episode: Int, anime: Boolean): KariEpisode? {
            // JS: Number(e.episode) === epNum && (isAnime || !e.season || Number(e.season) === epSeason)
            val picked = episodes.firstOrNull { e ->
                val noSeason = e.season == null || jsNumber(e.season) == 0.0
                jsNumber(e.episode) == episode.toDouble() && (anime || noSeason || jsNumber(e.season) == season.toDouble())
            }
            return picked?.takeIf { it.id != null } // the first one that fits decides, as on the website
        }

        /** Title compared the website's way: NFKD, lower case, letters and digits only. */
        fun plainTitle(title: String?): String =
            Normalizer.normalize(title.orEmpty(), Normalizer.Form.NFKD).lowercase().replace(NOT_LETTER_OR_DIGIT, "")

        /** JavaScript's Number(): "" and null are 0, anything that isn't a number is NaN. */
        fun jsNumber(raw: String?): Double {
            val s = raw?.trim() ?: return 0.0
            if (s.isEmpty()) return 0.0
            return if (JS_NUMBER.matches(s)) s.toDouble() else Double.NaN
        }
    }
}

/**
 * A Kari call that failed. [down] = Kari itself has a problem (no answer, 5xx on a lookup, 401 / 429,
 * an answer that isn't JSON): stop asking it for now. Otherwise only this question failed.
 */
class KariException(
    message: String,
    val status: Int = 0,
    val down: Boolean = false,
    cause: Throwable? = null,
) : IOException(message, cause)

@Serializable
internal data class KariConfig(@Serializable(LenientString::class) val url: String? = null)

/** One answer of `/api/stream`. [KariSource.proxyUrl] and subtitle `proxyUrl`s are absolute. */
@Serializable
data class KariStreamResponse(
    @Serializable(KariSourceList::class) val sources: List<KariSource> = emptyList(),
    @Serializable(KariSubtitleList::class) val subtitles: List<KariSubtitle> = emptyList(),
)

@Serializable
data class KariSource(
    @Serializable(LenientString::class) val url: String? = null,
    @Serializable(LenientString::class) val proxyUrl: String? = null,
    /** "hls", "mp4" or "dash". */
    @Serializable(LenientString::class) val type: String? = null,
    @Serializable(LenientString::class) val quality: String? = null,
    @Serializable(LenientInt::class) val height: Int? = null,
    /** Headers the stream's own host wants (Referer, Origin, User-Agent...). Only string values are kept. */
    @Serializable(KariHeaders::class) val headers: Map<String, String> = emptyMap(),
    @Serializable(KariSubtitleList::class) val subtitles: List<KariSubtitle> = emptyList(),
    @Serializable(LenientString::class) val resolver: String? = null,
    @Serializable(LenientString::class) val resolverDisplayName: String? = null,
    @Serializable(LenientString::class) val preferredAudio: String? = null,
    @Serializable(LenientString::class) val language: String? = null,
    @Serializable(LenientString::class) val audioLabel: String? = null,
)

@Serializable
data class KariSubtitle(
    @Serializable(LenientString::class) val url: String? = null,
    @Serializable(LenientString::class) val proxyUrl: String? = null,
    @Serializable(LenientString::class) val label: String? = null,
    @Serializable(LenientString::class) val lang: String? = null,
    @Serializable(LenientBoolean::class) val default: Boolean = false,
)

@Serializable
data class KariSearchResult(
    @Serializable(LenientString::class) val id: String? = null,
    @Serializable(LenientString::class) val provider: String? = null,
    @Serializable(LenientString::class) val title: String? = null,
    @Serializable(LenientString::class) val year: String? = null,
    @Serializable(LenientString::class) val tmdbId: String? = null,
    @Serializable(LenientString::class) val anilistId: String? = null,
)

@Serializable
internal data class KariSearchResponse(
    @Serializable(KariSearchResultList::class) val results: List<KariSearchResult> = emptyList(),
)

@Serializable
data class KariEpisode(
    @Serializable(LenientString::class) val id: String? = null,
    @Serializable(LenientString::class) val season: String? = null,
    @Serializable(LenientString::class) val episode: String? = null,
)

@Serializable
internal data class KariEpisodesResponse(
    @Serializable(KariEpisodeList::class) val episodes: List<KariEpisode> = emptyList(),
)

/** A list where an entry that can't be read is left out instead of failing the whole answer; not a list = empty. */
abstract class LenientListSerializer<T>(private val element: KSerializer<T>) : KSerializer<List<T>> {
    private val strict = ListSerializer(element)
    override val descriptor = strict.descriptor
    override fun deserialize(decoder: Decoder): List<T> {
        val json = decoder as? JsonDecoder ?: return strict.deserialize(decoder)
        val array = json.decodeJsonElement() as? JsonArray ?: return emptyList()
        return array.mapNotNull { runCatching { json.json.decodeFromJsonElement(element, it) }.getOrNull() }
    }
    override fun serialize(encoder: Encoder, value: List<T>) = strict.serialize(encoder, value)
}

object KariSourceList : LenientListSerializer<KariSource>(KariSource.serializer())
object KariSubtitleList : LenientListSerializer<KariSubtitle>(KariSubtitle.serializer())
object KariSearchResultList : LenientListSerializer<KariSearchResult>(KariSearchResult.serializer())
object KariEpisodeList : LenientListSerializer<KariEpisode>(KariEpisode.serializer())

/** Header names to their string values; anything else (numbers, objects, not an object at all) is dropped. */
object KariHeaders : KSerializer<Map<String, String>> {
    private val strict = MapSerializer(String.serializer(), String.serializer())
    override val descriptor = strict.descriptor
    override fun deserialize(decoder: Decoder): Map<String, String> {
        val json = decoder as? JsonDecoder ?: return strict.deserialize(decoder)
        val obj = json.decodeJsonElement() as? JsonObject ?: return emptyMap()
        return obj.mapNotNull { (k, v) -> (v as? JsonPrimitive)?.takeIf { it.isString }?.let { k to it.content } }.toMap()
    }
    override fun serialize(encoder: Encoder, value: Map<String, String>) = strict.serialize(encoder, value)
}
