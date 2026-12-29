package com.cinebase.mobile.player

import com.cinebase.core.model.LenientBoolean
import com.cinebase.core.model.LenientDouble
import com.cinebase.core.model.LenientInt
import com.cinebase.core.model.LenientString
import com.cinebase.core.model.TitleDetail
import com.cinebase.core.model.TitleRef
import com.cinebase.core.network.CineApi
import kotlinx.serialization.Serializable
import kotlinx.serialization.json.JsonObject
import kotlinx.serialization.json.JsonPrimitive
import kotlinx.serialization.json.buildJsonObject
import kotlinx.serialization.json.put

/** Where this profile is in a title. After a finished episode the server already names the next one. */
@Serializable
data class SavedPlace(
    @Serializable(LenientInt::class) val s: Int? = null,
    @Serializable(LenientInt::class) val e: Int? = null,
    @Serializable(LenientDouble::class) val t: Double? = null,
    @Serializable(LenientDouble::class) val d: Double? = null,
)

@Serializable
data class SavedState(val progress: SavedPlace? = null)

suspend fun CineApi.savedPlace(ref: TitleRef): SavedPlace? = client.get<SavedState>("title/${ref.source.path}/${ref.id}/state").progress

@Serializable
data class SkipMarker(val type: String = "intro", val start: Double = 0.0, val end: Double = 0.0) {
    val isCredits: Boolean get() = type == "outro"
    val label: String get() = when (type) { "outro" -> "Skip credits"; "recap" -> "Skip recap"; "preview" -> "Skip preview"; else -> "Skip intro" }
}

@Serializable
data class SkipMarkers(val markers: List<SkipMarker> = emptyList())

suspend fun CineApi.skipMarkers(detail: TitleDetail, season: Int?, episode: Int?, durationMs: Long): List<SkipMarker> {
    val i = detail.item
    return client.get<SkipMarkers>("skip", mapOf(
        "type" to if (detail.isAnime) "anime" else if (detail.isSeries) "series" else "movie",
        "title" to i.title, "anilistId" to i.anilistId, "tmdbId" to i.tmdbId, "imdbId" to i.imdbId,
        // The seasons of an anime here are only tabs of 100 episodes, which nobody outside this app knows
        "season" to (if (detail.isAnime) 1 else season)?.toString(), "episode" to episode?.toString(), "duration" to (durationMs / 1000).toString(),
    )).markers.filter { it.end > it.start }
}

// ---------------------------------------------------------------- watch party (server: services/party.js)

/** What an invite leads to. */
@Serializable
data class PartyPlace(
    val path: String = "",
    @Serializable(LenientInt::class) val season: Int? = null,
    @Serializable(LenientInt::class) val episode: Int? = null,
    @Serializable(LenientString::class) val host: String? = null,
)

@Serializable
data class PartyPerson(
    val id: String = "",
    val name: String = "",
    @Serializable(LenientString::class) val avatar: String? = null,
    @Serializable(LenientBoolean::class) val follow: Boolean = false,
    @Serializable(LenientBoolean::class) val ready: Boolean = false,
)

@Serializable
data class PartyState(
    val rev: Int = 1,
    val s: Int = 0,
    val e: Int = 0,
    val pos: Double = 0.0,
    val playing: Boolean = true,
    /** Everybody waits until the players have loaded. */
    val waiting: Boolean = true,
    @Serializable(LenientString::class) val act: String? = null,
    @Serializable(LenientString::class) val by: String? = null,
    @Serializable(LenientString::class) val name: String? = null,
    val mine: Boolean = false,
    val people: List<PartyPerson> = emptyList(),
)

@Serializable
data class PartyCode(val code: String)

suspend fun CineApi.party(code: String): PartyPlace = client.get("party/$code")

suspend fun CineApi.startParty(path: String, s: Int, e: Int, pos: Double): String = client.post<JsonObject, PartyCode>("party", buildJsonObject {
    put("path", path); put("s", s); put("e", e); put("pos", pos); put("playing", true)
}).code

suspend fun CineApi.syncParty(code: String, body: JsonObject): PartyState = client.post<JsonObject, PartyState>("party/$code/sync", body)
suspend fun CineApi.leaveParty(code: String, id: String) { client.post<JsonObject, JsonObject>("party/$code/leave", JsonObject(mapOf("id" to JsonPrimitive(id)))) }
suspend fun CineApi.endParty(code: String) { client.delete<JsonObject>("party/$code") }
