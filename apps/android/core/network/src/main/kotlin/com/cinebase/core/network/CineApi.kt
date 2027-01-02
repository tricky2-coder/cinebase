package com.cinebase.core.network

import com.cinebase.core.model.AppVersionResponse
import com.cinebase.core.model.Bootstrap
import com.cinebase.core.model.DeviceCodeResponse
import com.cinebase.core.model.DiscoverResponse
import com.cinebase.core.model.FollowState
import com.cinebase.core.model.NotificationsResponse
import com.cinebase.core.model.PersonDetail
import com.cinebase.core.model.PersonRef
import com.cinebase.core.model.UnreadCountResponse
import com.cinebase.core.model.Episode
import com.cinebase.core.model.HomeResponse
import com.cinebase.core.model.ItemsResponse
import com.cinebase.core.model.PersonalRowsResponse
import com.cinebase.core.model.ProfilesResponse
import com.cinebase.core.model.ProgressResponse
import com.cinebase.core.model.SearchResponse
import com.cinebase.core.model.SignInResponse
import com.cinebase.core.model.StreamsResponse
import com.cinebase.core.model.SubtitlesResponse
import com.cinebase.core.model.SwitchProfileResponse
import com.cinebase.core.model.TitleDetail
import com.cinebase.core.model.TitleRef
import com.cinebase.core.model.WatchlistStatus
import kotlinx.serialization.SerialName
import kotlinx.serialization.Serializable
import kotlinx.serialization.json.JsonObject

@Serializable
data class DeviceInfo(
    @SerialName("device_name") val deviceName: String,
    val platform: String,
)

@Serializable
data class LoginRequest(
    val username: String,
    val password: String,
    @SerialName("device_name") val deviceName: String,
    val platform: String,
)

@Serializable
data class DevicePollRequest(@SerialName("device_code") val deviceCode: String)

@Serializable
data class LogoutRequest(@SerialName("refresh_token") val refreshToken: String? = null)

@Serializable
data class SwitchProfileRequest(
    val pin: String? = null,
    @SerialName("auth_profile_id") val authProfileId: Int? = null,
)

@Serializable
data class WatchlistRequest(
    @SerialName("media_type") val mediaType: String,
    @SerialName("media_id") val mediaId: String,
    val title: String,
    /** Website page of the title (e.g. "/tv/1396"); the web and TV open it from My List. */
    val href: String,
    @SerialName("poster_url") val posterUrl: String? = null,
    @SerialName("release_year") val releaseYear: String? = null,
    val rating: Double? = null,
)

@Serializable
data class NotifyRequest(@SerialName("notify_enabled") val notifyEnabled: Boolean)

@Serializable
data class MarkReadRequest(val id: Int? = null, val all: Boolean = false)

/** Body of POST /api/v1/history (same fields the website player sends). */
@Serializable
data class HistoryRequest(
    @SerialName("media_type") val mediaType: String,
    @SerialName("media_id") val mediaId: String,
    val title: String,
    val href: String,
    @SerialName("poster_url") val posterUrl: String? = null,
    val season: Int? = null,
    val episode: Int? = null,
    @SerialName("progress_seconds") val progressSeconds: Long,
    @SerialName("duration_seconds") val durationSeconds: Long,
)

/** Typed /api/v1 endpoints. Every call throws [ApiException] on a non-2xx response. */
class CineApi(val client: ApiClient) {

    /** Public unauthenticated endpoint returning latest TV and Phone release metadata. */
    suspend fun appVersion(): AppVersionResponse = client.get("app-version", auth = false)

    // ---- auth (no Bearer needed)
    suspend fun requestDeviceCode(device: DeviceInfo): DeviceCodeResponse =
        client.post<DeviceInfo, DeviceCodeResponse>("auth/device-code", device, auth = false)

    suspend fun pollDeviceCode(deviceCode: String): SignInResponse =
        client.post<DevicePollRequest, SignInResponse>("auth/device-poll", DevicePollRequest(deviceCode), auth = false)

    suspend fun login(request: LoginRequest): SignInResponse =
        client.post<LoginRequest, SignInResponse>("auth/login", request, auth = false)

    /** Signs this device out. Sends the refresh token too, so it works even if the access token expired. */
    suspend fun logout(refreshToken: String?): JsonObject =
        client.post<LogoutRequest, JsonObject>("auth/logout", LogoutRequest(refreshToken))

    // ---- profiles
    suspend fun profiles(): ProfilesResponse = client.get("profiles")

    suspend fun switchProfile(profileId: Int, pin: String?, authProfileId: Int? = null): SwitchProfileResponse =
        client.post<SwitchProfileRequest, SwitchProfileResponse>("profiles/$profileId/switch", SwitchProfileRequest(pin, authProfileId))

    suspend fun bootstrap(): Pair<Bootstrap, String> = client.getRaw("me/bootstrap")

    // ---- catalog
    suspend fun home(): Pair<HomeResponse, String> = client.getRaw("home")
    suspend fun personalRows(): PersonalRowsResponse = client.get("home/personal")

    suspend fun discover(type: String, genre: String? = null, sort: String? = null, page: Int = 1): DiscoverResponse =
        client.get("discover", mapOf("type" to type, "genre" to genre, "sort" to sort, "page" to page.toString()))

    /** The website's own search (ranked, typos fixed). Without words: what is trending today. */
    suspend fun search(q: String, page: Int = 1): SearchResponse =
        client.get("find", mapOf("q" to q, "page" to page.toString()))

    suspend fun title(ref: TitleRef): TitleDetail = client.get("title/${ref.source.path}/${ref.id}")

    suspend fun seasonEpisodes(tvId: String, season: Int): List<Episode> = client.get("episodes/$tvId/$season")

    suspend fun animeEpisodes(anilistId: String, chunk: Int): List<Episode> = client.get("episodes/anime/$anilistId/$chunk")

    // ---- library (profile picked)
    suspend fun watchlist(): ItemsResponse = client.get("watchlist")

    suspend fun watchlistStatus(mediaType: String, mediaId: String): WatchlistStatus =
        client.get("watchlist/status/$mediaType/$mediaId")

    suspend fun addToWatchlist(request: WatchlistRequest): WatchlistStatus =
        client.post<WatchlistRequest, WatchlistStatus>("watchlist", request)

    suspend fun removeFromWatchlist(mediaType: String, mediaId: String): WatchlistStatus =
        client.delete("watchlist/$mediaType/$mediaId")

    suspend fun history(): ItemsResponse = client.get("history")

    suspend fun progress(mediaType: String, mediaId: String): ProgressResponse =
        client.get("history/progress/$mediaType/$mediaId")

    suspend fun saveProgress(request: HistoryRequest): JsonObject =
        client.post<HistoryRequest, JsonObject>("history", request)

    // ---- people / notifications (profile picked)

    suspend fun person(ref: PersonRef): PersonDetail = client.get("person/${ref.source.path}/${ref.id}")

    suspend fun followState(ref: PersonRef): FollowState = client.get("people/follow/${ref.source.path}/${ref.id}")

    suspend fun follow(ref: PersonRef): FollowState =
        client.put<JsonObject, FollowState>("people/follow/${ref.source.path}/${ref.id}", JsonObject(emptyMap()))

    suspend fun unfollow(ref: PersonRef): FollowState = client.delete("people/follow/${ref.source.path}/${ref.id}")

    suspend fun setNotify(ref: PersonRef, enabled: Boolean): FollowState =
        client.patch<NotifyRequest, FollowState>("people/follow/${ref.source.path}/${ref.id}/notify", NotifyRequest(enabled))

    /** [sync] = first check followed people for new releases (slower). */
    suspend fun notifications(sync: Boolean): NotificationsResponse =
        client.get("notifications", mapOf("sync" to if (sync) "1" else null))

    suspend fun markNotificationsRead(id: Int? = null, all: Boolean = false): UnreadCountResponse =
        client.post<MarkReadRequest, UnreadCountResponse>("notifications/read", MarkReadRequest(id, all))

    // ---- direct streams (profile picked)

    /** Movie / series direct sources. [type] is "Series" or "Movie" (as the server expects). */
    suspend fun mediaStreams(
        title: String,
        year: String?,
        tmdbId: String,
        type: String,
        season: Int?,
        episode: Int?,
        all: Boolean = false,
        quality: String? = null,
        audioLang: String? = null,
        subLang: String? = null,
    ): StreamsResponse =
        client.get(
            "streams/media",
            mapOf(
                "title" to title,
                "year" to year,
                "tmdbId" to tmdbId,
                "type" to type,
                "season" to season?.toString(),
                "episode" to episode?.toString(),
                "all" to if (all) "1" else null,
                "quality" to quality,
                "audioLang" to audioLang,
                "subLang" to subLang,
            ),
        )

    /** Anime direct sources. [audio] is "sub" or "dub". */
    suspend fun animeStreams(
        anilistId: String,
        episode: Int,
        audio: String,
        title: String?,
        year: String?,
        tmdbId: String? = null,
        quality: String? = null,
        audioLang: String? = null,
        subLang: String? = null,
    ): StreamsResponse =
        client.get(
            "streams/anime/$anilistId/$episode",
            mapOf(
                "audio" to audio,
                "title" to title,
                "year" to year,
                "tmdbId" to tmdbId,
                "quality" to quality,
                "audioLang" to audioLang,
                "subLang" to subLang,
            ),
        )

    /** Online subtitle search via Kari (/api/v1/subtitles). [mode] is "movies", "tv", or "anime". */
    suspend fun subtitles(
        mode: String,
        title: String? = null,
        tmdbId: String? = null,
        season: Int? = null,
        episode: Int? = null,
        lang: String = "en",
    ): SubtitlesResponse =
        client.get(
            "subtitles",
            mapOf(
                "mode" to mode,
                "title" to title,
                "tmdbId" to tmdbId,
                "season" to season?.toString(),
                "episode" to episode?.toString(),
                "lang" to lang,
            ),
        )
}
