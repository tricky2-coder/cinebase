package com.cinebase.core.model

import kotlinx.serialization.KSerializer
import kotlinx.serialization.SerialName
import kotlinx.serialization.Serializable
import kotlinx.serialization.descriptors.PrimitiveKind
import kotlinx.serialization.descriptors.PrimitiveSerialDescriptor
import kotlinx.serialization.encoding.Decoder
import kotlinx.serialization.encoding.Encoder
import kotlinx.serialization.json.Json

/** Shared JSON settings: tolerate unknown/missing fields so server additions never break old apps. */
val CineJson: Json = Json {
    ignoreUnknownKeys = true
    explicitNulls = false
    coerceInputValues = true
    isLenient = true
}

// ---------------------------------------------------------------- AUTH

@Serializable
data class User(
    val id: Int,
    val name: String = "",
    val username: String = "",
    val role: String = "user",
)

@Serializable
data class Profile(
    val id: Int,
    val name: String = "",
    val avatar: String? = null,
    @SerialName("is_kids") @Serializable(LenientBoolean::class) val isKids: Boolean = false,
    @SerialName("has_pin") @Serializable(LenientBoolean::class) val hasPin: Boolean = false,
)

@Serializable
data class SignInResponse(
    val accessToken: String,
    val expiresIn: Int = 900,
    val refreshToken: String,
    val user: User,
    val profiles: List<Profile> = emptyList(),
)

@Serializable
data class RefreshResponse(
    val accessToken: String,
    val expiresIn: Int = 900,
    val refreshToken: String,
    val activeProfileId: Int? = null,
)

@Serializable
data class DeviceCodeResponse(
    val deviceCode: String,
    val userCode: String,
    val verificationUri: String,
    val verificationUriComplete: String,
    val expiresIn: Int = 600,
    val interval: Int = 5,
)

@Serializable
data class ProfilesResponse(
    val profiles: List<Profile> = emptyList(),
    val activeProfileId: Int? = null,
)

@Serializable
data class SwitchProfileResponse(
    val success: Boolean = false,
    val profile: Profile,
    val accessToken: String? = null,
    val expiresIn: Int? = null,
)

@Serializable
data class Bootstrap(
    val user: User,
    val profiles: List<Profile> = emptyList(),
    val activeProfile: Profile? = null,
    val continueWatching: List<CatalogItem> = emptyList(),
    val watchlistIds: List<String> = emptyList(),
    val unreadNotificationCount: Int = 0,
)

/** Error body of every non-2xx /api/v1 response. */
@Serializable
data class ApiErrorBody(
    val error: String = "unknown",
    val pinRequired: Boolean = false,
    val incorrectPin: Boolean = false,
)

// ---------------------------------------------------------------- CATALOG

/** A poster card. Same shape for TMDB, AniList, local titles, watchlist and history rows. */
@Serializable
data class CatalogItem(
    @Serializable(LenientString::class) val id: String? = null,
    val title: String = "",
    val type: String? = null,
    val href: String? = null,
    @SerialName("media_type") val mediaType: String? = null,
    @SerialName("tmdb_id") @Serializable(LenientString::class) val tmdbId: String? = null,
    @SerialName("anilist_id") @Serializable(LenientString::class) val anilistId: String? = null,
    @SerialName("poster_url") @Serializable(LenientString::class) val posterUrl: String? = null,
    @SerialName("backdrop_url") @Serializable(LenientString::class) val backdropUrl: String? = null,
    @SerialName("release_year") @Serializable(LenientString::class) val releaseYear: String? = null,
    @Serializable(LenientDouble::class) val rating: Double? = null,
    val genre: String? = null,
    @Serializable(LenientString::class) val synopsis: String? = null,
    @Serializable(LenientInt::class) val season: Int? = null,
    /** A number in history and the anime schedule, "S2 E6" on the calendar. */
    @SerialName("episode") @Serializable(LenientString::class) val episodeText: String? = null,
    @SerialName("progress_seconds") @Serializable(LenientDouble::class) val progressSeconds: Double? = null,
    @SerialName("duration_seconds") @Serializable(LenientDouble::class) val durationSeconds: Double? = null,
    @SerialName("title_en") @Serializable(LenientString::class) val titleEn: String? = null,
    @SerialName("title_jp") @Serializable(LenientString::class) val titleJp: String? = null,
    @SerialName("logo_url") @Serializable(LenientString::class) val logoUrl: String? = null,
    /** The poster without lettering, for behind the logo. */
    @SerialName("clean_poster_url") @Serializable(LenientString::class) val cleanPosterUrl: String? = null,
    @SerialName("poster_large") @Serializable(LenientString::class) val posterLarge: String? = null,
    @SerialName("art_color") @Serializable(LenientString::class) val artColor: String? = null,
    @Serializable(LenientDouble::class) val airingAt: Double? = null,
    /** Its place in somebody's own list. */
    @SerialName("item_id") @Serializable(LenientInt::class) val listEntryId: Int? = null,
    @Serializable(LenientString::class) val network: String? = null,
    /** Person pages: the character / job in this credit. */
    @Serializable(LenientString::class) val role: String? = null,
    /** Person pages: not released yet. */
    @Serializable(LenientBoolean::class) val upcoming: Boolean = false,
) {
    /**
     * Which /api/v1/title/{source}/{id} page this card opens. Mirrors the web card
     * (`c.href || /t/${c.id}`): TMDB/AniList/watchlist cards carry an href; local catalogue
     * rows from SQL don't, and open the local title.
     */
    val ref: TitleRef?
        get() = TitleRef.fromHref(href)
            ?: TitleSource.fromPath(mediaType)?.let { s -> id?.let { TitleRef(s, it) } }
            ?: id?.let { TitleRef(TitleSource.LOCAL, it) }

    val episode: Int? get() = episodeText?.toIntOrNull()

    /** Schedule entries only carry the English / Japanese names. */
    val name: String get() = title.ifBlank { titleEn ?: titleJp ?: "" }

    /** Stable key for lists and focus restoration. */
    val key: String get() = ref?.key ?: "${type}:${id}:${title}"

    val progressFraction: Float?
        get() {
            val p = progressSeconds ?: return null
            val d = durationSeconds ?: return null
            return if (d > 0 && p > 0) (p / d).toFloat().coerceIn(0f, 1f) else null
        }
}

enum class TitleSource(val path: String, val mediaType: String) {
    MOVIE("movie", "movie"), TV("tv", "tv"), ANIME("anime", "anime"), LOCAL("local", "local");

    companion object {
        fun fromPath(p: String?): TitleSource? = entries.firstOrNull { it.path == p }
    }
}

data class TitleRef(val source: TitleSource, val id: String) {
    val key: String get() = "${source.path}:$id"

    /** The website page for this title (stored with watchlist / history rows). */
    val href: String
        get() = when (source) {
            TitleSource.MOVIE -> "/m/$id"
            TitleSource.TV -> "/tv/$id"
            TitleSource.ANIME -> "/a/$id"
            TitleSource.LOCAL -> "/t/$id"
        }

    companion object {
        private val HREF = Regex("^/(m|tv|a|t)/(\\d+)")

        fun fromHref(href: String?): TitleRef? {
            val m = HREF.find(href ?: return null) ?: return null
            val source = when (m.groupValues[1]) {
                "m" -> TitleSource.MOVIE
                "tv" -> TitleSource.TV
                "a" -> TitleSource.ANIME
                else -> TitleSource.LOCAL
            }
            return TitleRef(source, m.groupValues[2])
        }
    }
}

@Serializable
data class CatalogRow(
    val name: String,
    val link: String? = null,
    val items: List<CatalogItem> = emptyList(),
)

@Serializable
data class HomeResponse(
    val hero: List<CatalogItem> = emptyList(),
    val rows: List<CatalogRow> = emptyList(),
)

@Serializable
data class PersonalRowsResponse(val rows: List<CatalogRow> = emptyList())

@Serializable
data class Genre(
    @Serializable(LenientString::class) val id: String? = null,
    val name: String = "",
)

@Serializable
data class DiscoverResponse(
    val heading: String = "",
    val items: List<CatalogItem> = emptyList(),
    @Serializable(LenientInt::class) val page: Int? = 1,
    @Serializable(LenientInt::class) val pages: Int? = 1,
    @Serializable(LenientInt::class) val total: Int? = 0,
    val genres: List<Genre> = emptyList(),
    @Serializable(LenientString::class) val genre: String? = null,
    val sort: String? = null,
    val type: String? = null,
)

@Serializable
data class SearchResponse(
    val heading: String = "",
    val items: List<CatalogItem> = emptyList(),
    val local: List<CatalogItem> = emptyList(),
    val anime: List<CatalogItem> = emptyList(),
    @Serializable(LenientInt::class) val page: Int? = 1,
    @Serializable(LenientInt::class) val pages: Int? = 1,
    /** Every title in one list, best match first. A server from before January 2027 doesn't send it. */
    @SerialName("all") val ranked: List<CatalogItem> = emptyList(),
    val people: List<FoundPerson> = emptyList(),
    val corrected: Correction? = null,
    @Serializable(LenientString::class) val didYouMean: String? = null,
) {
    /** In the server's order, or else local titles first, then TMDB, then anime. Duplicates removed. */
    val all: List<CatalogItem> get() = ranked.ifEmpty { local + items + anime }.distinctBy { it.key }
}

/** Nothing matched [from]; these are the results for [to]. */
@Serializable
data class Correction(val from: String = "", val to: String = "")

@Serializable
data class FoundPerson(
    val name: String = "",
    @Serializable(LenientString::class) val href: String? = null,
    @Serializable(LenientString::class) val photo: String? = null,
) {
    /** Null for somebody who is only named in the library: they have no page. */
    val ref: PersonRef? get() = Regex("^/person/(anime/)?(\\d+)$").find(href.orEmpty())?.let {
        PersonRef(if (it.groupValues[1].isEmpty()) PersonSource.TMDB else PersonSource.ANIME, it.groupValues[2])
    }
}

// ---------------------------------------------------------------- TITLE DETAIL

@Serializable
data class TitleInfo(
    @Serializable(LenientString::class) val id: String? = null,
    val title: String = "",
    val type: String? = null,
    @Serializable(LenientString::class) val synopsis: String? = null,
    @SerialName("poster_url") @Serializable(LenientString::class) val posterUrl: String? = null,
    @SerialName("backdrop_url") @Serializable(LenientString::class) val backdropUrl: String? = null,
    @SerialName("release_year") @Serializable(LenientString::class) val releaseYear: String? = null,
    @Serializable(LenientDouble::class) val rating: Double? = null,
    @Serializable(LenientString::class) val genre: String? = null,
    @Serializable(LenientString::class) val language: String? = null,
    @SerialName("duration_min") @Serializable(LenientInt::class) val durationMin: Int? = null,
    @SerialName("episode_count") @Serializable(LenientInt::class) val episodeCount: Int? = null,
    @Serializable(LenientString::class) val status: String? = null,
    @Serializable(LenientString::class) val director: String? = null,
    @SerialName("tmdb_id") @Serializable(LenientString::class) val tmdbId: String? = null,
    @SerialName("anilist_id") @Serializable(LenientString::class) val anilistId: String? = null,
    @SerialName("imdb_id") @Serializable(LenientString::class) val imdbId: String? = null,
)

@Serializable
data class CastMember(
    @Serializable(LenientString::class) val id: String? = null,
    @Serializable(LenientString::class) val vaId: String? = null,
    val name: String = "",
    @Serializable(LenientString::class) val character: String? = null,
    @Serializable(LenientString::class) val photo: String? = null,
)

@Serializable
data class SeasonInfo(
    val n: Int,
    val name: String = "",
    @Serializable(LenientInt::class) val episodes: Int? = null,
    @Serializable(LenientInt::class) val start: Int? = null,
)

@Serializable
data class Episode(
    val n: Int,
    val name: String = "",
    @Serializable(LenientString::class) val still: String? = null,
    @Serializable(LenientInt::class) val runtime: Int? = null,
    @SerialName("air_date") @Serializable(LenientString::class) val airDate: String? = null,
    val aired: Boolean = true,
    @Serializable(LenientString::class) val overview: String? = null,
)

/** One playback choice, in server priority order (Vidy -> Server 1 -> Direct -> others). */
@Serializable
data class PlayerOption(
    val key: String,
    val label: String = "",
    val kind: String = "embed", // "embed" (iframe/WebView player) or "direct" (ask the /api/v1/streams endpoints)
    @Serializable(LenientString::class) val id: String? = null,
    val urlTemplate: String? = null,
    val startParam: String? = null,
)

@Serializable
data class TitleDetail(
    val item: TitleInfo,
    val similar: List<CatalogItem> = emptyList(),
    val related: List<CatalogItem> = emptyList(),
    val cast: List<CastMember> = emptyList(),
    val castTitle: String? = null,
    val animeHref: String? = null,
    val seasons: List<SeasonInfo>? = null,
    val initialEpisodes: List<Episode>? = null,
    val playerOptions: List<PlayerOption> = emptyList(),
) {
    val isSeries: Boolean get() = !seasons.isNullOrEmpty()
    val isAnime: Boolean get() = item.anilistId != null

    /**
     * Watchlist row key, computed exactly like the website's watchlist button
     * (views/site/detail.ejs `data-media-type` / `data-media-id`) so a title saved on the TV
     * shows as saved on the web and vice versa.
     */
    fun watchlistKey(): MediaKey? {
        val type = when {
            item.type == "Movie" -> "movie"
            item.type == "Series" && (item.genre == "Anime" || item.anilistId != null) -> "anime"
            else -> "series"
        }
        val id = item.id ?: item.tmdbId ?: item.anilistId ?: return null
        return MediaKey(type, id)
    }

    /**
     * Watch-history row key, computed exactly like the website player (public/js/site.js
     * `syncHistoryToServer`): anime by AniList id, everything else by the first player's id
     * (TMDB id, else IMDb id), typed "series" or "movie".
     */
    fun historyKey(): MediaKey? {
        item.anilistId?.let { return MediaKey("anime", it) }
        val id = item.tmdbId ?: item.imdbId ?: return null
        return MediaKey(if (item.type == "Series") "series" else "movie", id)
    }
}

/** A (media_type, media_id) pair as stored in the watchlists / watch_history tables. */
data class MediaKey(val type: String, val id: String) {
    /** "series:1396" — the format of Bootstrap.watchlistIds. */
    val joined: String get() = "$type:$id"
}

// ---------------------------------------------------------------- LIBRARY

@Serializable
data class ItemsResponse(val items: List<CatalogItem> = emptyList())

@Serializable
data class WatchlistStatus(val inWatchlist: Boolean = false)

@Serializable
data class Progress(
    @Serializable(LenientInt::class) val season: Int? = null,
    @Serializable(LenientInt::class) val episode: Int? = null,
    @SerialName("progress_seconds") @Serializable(LenientDouble::class) val progressSeconds: Double? = null,
    @SerialName("duration_seconds") @Serializable(LenientDouble::class) val durationSeconds: Double? = null,
    @SerialName("updated_at") val updatedAt: String? = null,
)

@Serializable
data class ProgressResponse(val progress: Progress? = null)

// ---------------------------------------------------------------- DIRECT STREAMS

/** Optional direct stream URL with custom HTTP headers so ExoPlayer can bypass the server proxy. */
@Serializable
data class StreamWithHeaders(
    val url: String = "",
    val headers: Map<String, String> = emptyMap(),
)

/** Audio language metadata optionally reported for a [StreamSource]. */
@Serializable
data class StreamAudioInfo(
    val languages: List<String> = emptyList(),
    @Serializable(LenientString::class) val track: String? = null,
)

/** Extra audio/language tags optionally attached to a [StreamSource]. */
@Serializable
data class StreamMarks(
    @Serializable(LenientString::class) val preferredAudio: String? = null,
    @Serializable(LenientString::class) val language: String? = null,
    @Serializable(LenientString::class) val audioLabel: String? = null,
    @Serializable(LenientString::class) val audio: String? = null,
)

/**
 * One playable stream from the /api/v1/streams endpoints. [url] is either a server-relative
 * `/api/v1/streams/proxy?...` URL (when the host needs a Referer, or the playlist is encrypted)
 * or equal to [directUrl]. [withHeaders] lets the player fetch a protected stream directly
 * without routing video bytes through a relay proxy.
 */
@Serializable
data class StreamSource(
    // One entry without an address must not cost the others
    val url: String = "",
    val directUrl: String? = null,
    val withHeaders: StreamWithHeaders? = null,
    val hasReferer: Boolean = false,
    val isM3U8: Boolean = false,
    @Serializable(LenientString::class) val quality: String? = null,
    @Serializable(LenientString::class) val label: String? = null,
    @Serializable(LenientString::class) val language: String? = null,
    @Serializable(LenientString::class) val audioLabel: String? = null,
    @Serializable(LenientString::class) val preferredAudio: String? = null,
    @Serializable(LenientString::class) val audio: String? = null,
    val marks: StreamMarks? = null,
    val audioInfo: StreamAudioInfo? = null,
)

@Serializable
data class StreamSubtitle(
    val url: String = "",
    val lang: String? = null,
    @Serializable(LenientString::class) val code: String? = null,
    @Serializable(LenientString::class) val label: String? = null,
    val default: Boolean = false,
    @Serializable(LenientString::class) val providerName: String? = null,
)

@Serializable
data class SubtitlesResponse(
    @Serializable(LenientBoolean::class) val configured: Boolean = false,
    val lang: String = "en",
    val subtitles: List<StreamSubtitle> = emptyList(),
)

@Serializable
data class StreamsResponse(
    val sources: List<StreamSource> = emptyList(),
    val subtitles: List<StreamSubtitle> = emptyList(),
    val providerLabel: String? = null,
)

// ---------------------------------------------------------------- PLAYBACK

/**
 * What the Play / episode buttons ask the player to start. [season] for anime is the 100-episode
 * tab index (as on the website); [episode] is the absolute episode number.
 */
data class PlayRequest(
    val ref: TitleRef,
    val detail: TitleDetail,
    val season: Int?,
    val episode: Int?,
    val resumeSeconds: Double?,
)

// ---------------------------------------------------------------- PEOPLE (V1.1)

enum class PersonSource(val path: String) {
    TMDB("tmdb"), ANIME("anime");

    companion object {
        fun fromPath(p: String?): PersonSource? = entries.firstOrNull { it.path == p }
    }
}

data class PersonRef(val source: PersonSource, val id: String) {
    val key: String get() = "${source.path}:$id"
}

@Serializable
data class PersonInfo(
    @Serializable(LenientString::class) val id: String? = null,
    val name: String = "",
    @Serializable(LenientString::class) val department: String? = null,
    @Serializable(LenientString::class) val birthday: String? = null,
    @Serializable(LenientString::class) val deathday: String? = null,
    @Serializable(LenientInt::class) val age: Int? = null,
    @Serializable(LenientString::class) val birthplace: String? = null,
    @Serializable(LenientString::class) val biography: String? = null,
    @Serializable(LenientString::class) val photo: String? = null,
)

@Serializable
data class Filmography(
    val acting: List<CatalogItem> = emptyList(),
    val production: List<CatalogItem> = emptyList(),
    val crew: List<CatalogItem> = emptyList(),
    val appearances: List<CatalogItem> = emptyList(),
)

@Serializable
data class PersonDetail(
    val person: PersonInfo,
    val knownFor: List<CatalogItem> = emptyList(),
    val filmography: Filmography = Filmography(),
)

@Serializable
data class FollowState(
    val following: Boolean = false,
    val notifyEnabled: Boolean = false,
)

/** A new release by someone the profile follows. */
@Serializable
data class PersonNotification(
    val id: Int,
    @SerialName("person_name") val personName: String = "",
    @SerialName("person_photo") @Serializable(LenientString::class) val personPhoto: String? = null,
    @SerialName("work_title") val workTitle: String = "",
    @SerialName("poster_url") @Serializable(LenientString::class) val posterUrl: String? = null,
    @SerialName("release_date") @Serializable(LenientString::class) val releaseDate: String? = null,
    val href: String? = null,
    @SerialName("is_read") @Serializable(LenientBoolean::class) val isRead: Boolean = false,
) {
    val titleRef: TitleRef? get() = TitleRef.fromHref(href)
}

@Serializable
data class NotificationsResponse(
    val unreadCount: Int = 0,
    val notifications: List<PersonNotification> = emptyList(),
)

@Serializable
data class UnreadCountResponse(val unreadCount: Int = 0)

// ---------------------------------------------------------------- APP UPDATES

/** Non-null lenient int serializer matching [LenientInt], defaulting invalid/null values to 0. */
internal object LenientIntOrZero : KSerializer<Int> {
    override val descriptor = PrimitiveSerialDescriptor("LenientIntOrZero", PrimitiveKind.INT)
    override fun deserialize(decoder: Decoder): Int = LenientInt.deserialize(decoder) ?: 0
    override fun serialize(encoder: Encoder, value: Int) = encoder.encodeInt(value)
}

/** Non-null lenient string serializer matching [LenientString], defaulting blank/null values to "". */
internal object LenientStringOrEmpty : KSerializer<String> {
    override val descriptor = PrimitiveSerialDescriptor("LenientStringOrEmpty", PrimitiveKind.STRING)
    override fun deserialize(decoder: Decoder): String = LenientString.deserialize(decoder).orEmpty()
    override fun serialize(encoder: Encoder, value: String) = encoder.encodeString(value)
}

@Serializable
data class AppPlatformUpdate(
    @Serializable(LenientIntOrZero::class) val latestCode: Int = 0,
    @Serializable(LenientStringOrEmpty::class) val latestName: String = "",
    @Serializable(LenientIntOrZero::class) val minSupportedCode: Int = 0,
    @Serializable(LenientStringOrEmpty::class) val url: String = "",
    @Serializable(LenientStringOrEmpty::class) val sha256: String = "",
    @Serializable(LenientStringOrEmpty::class) val downloaderCode: String = "",
    @Serializable(LenientStringOrEmpty::class) val notes: String = "",
)

@Serializable
data class AppVersionResponse(
    val tv: AppPlatformUpdate = AppPlatformUpdate(),
    val mobile: AppPlatformUpdate = AppPlatformUpdate(),
)
