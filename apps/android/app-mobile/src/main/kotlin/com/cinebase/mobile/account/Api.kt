package com.cinebase.mobile.account

import com.cinebase.core.model.CatalogItem
import com.cinebase.core.model.Choice
import com.cinebase.core.model.CineJson
import com.cinebase.core.model.LenientBoolean
import com.cinebase.core.model.LenientInt
import com.cinebase.core.model.LenientString
import com.cinebase.core.model.MediaKey
import com.cinebase.core.model.PersonSource
import com.cinebase.core.model.PersonRef
import com.cinebase.core.model.Profile
import com.cinebase.core.model.TitleRef
import com.cinebase.core.network.CineApi
import kotlinx.serialization.SerialName
import kotlinx.serialization.Serializable
import kotlinx.serialization.json.JsonArray
import kotlinx.serialization.json.JsonObject
import kotlinx.serialization.json.JsonPrimitive
import kotlinx.serialization.json.add
import kotlinx.serialization.json.buildJsonObject
import kotlinx.serialization.json.contentOrNull
import kotlinx.serialization.json.put
import kotlinx.serialization.json.putJsonArray

// Everything the account pages ask the server for that CineApi does not have

// ---------------------------------------------------------------- PROFILES

@Serializable
data class Avatar(val id: String = "", val name: String = "", val path: String = "")

@Serializable
data class ProfilesPage(val profiles: List<Profile> = emptyList(), val avatars: List<Avatar> = emptyList())

data class ProfileForm(val name: String, val avatar: String, val kids: Boolean, val newPin: String? = null, val oldPin: String? = null, val removePin: Boolean = false)

private fun ProfileForm.body() = buildJsonObject {
    put("name", name.trim()); put("avatar", avatar); put("is_kids", kids)
    if (newPin != null) put("pin", newPin)
    if (oldPin != null) put("old_pin", oldPin)
    if (removePin) put("remove_pin", true)
}

suspend fun CineApi.profilesPage(): ProfilesPage = client.get("profiles")
/** [id] null: a new one. */
suspend fun CineApi.saveProfile(id: Int?, form: ProfileForm): Profile =
    if (id == null) client.post<JsonObject, Profile>("profiles", form.body()) else client.put<JsonObject, Profile>("profiles/$id", form.body())
suspend fun CineApi.deleteProfile(id: Int) { client.delete<JsonObject>("profiles/$id") }

// ---------------------------------------------------------------- CHRISTMAS

@Serializable
private data class Extras(val christmas: Boolean = false)

suspend fun CineApi.isChristmas(): Boolean = client.get<Extras>("me/bootstrap").christmas
suspend fun CineApi.setChristmas(on: Boolean) { client.post<JsonObject, JsonObject>("admin/christmas", buildJsonObject { put("enabled", on) }) }

// ---------------------------------------------------------------- LISTS

@Serializable
data class ListCard(
    @Serializable(LenientString::class) val id: String? = null,
    val name: String = "",
    @Serializable(LenientString::class) val by: String? = null,
    @Serializable(LenientInt::class) val count: Int? = null,
    val posters: List<String?> = emptyList(),
    /** Not put together yet: /lists/cards does that. */
    @Serializable(LenientBoolean::class) val load: Boolean = false,
    @SerialName("priv") @Serializable(LenientBoolean::class) val isPrivate: Boolean = false,
    @Serializable(LenientBoolean::class) val mine: Boolean = false,
)

@Serializable
data class ListIndex(val cards: List<ListCard> = emptyList(), val tabs: List<Choice> = emptyList(), val sorts: List<Choice> = emptyList())

@Serializable
data class ListInfo(
    @Serializable(LenientString::class) val id: String? = null,
    val name: String = "",
    @Serializable(LenientString::class) val by: String? = null,
    @Serializable(LenientString::class) val description: String? = null,
    @Serializable(LenientBoolean::class) val isPublic: Boolean = false,
)

@Serializable
data class ListPage(
    val list: ListInfo = ListInfo(),
    val items: List<CatalogItem> = emptyList(),
    val own: Boolean = false,
    val canDelete: Boolean = false,
    val canSave: Boolean = false,
)

@Serializable
data class OwnList(@Serializable(LenientString::class) val id: String? = null, val name: String = "", @Serializable(LenientBoolean::class) val has: Boolean = false, @Serializable(LenientBoolean::class) val isPublic: Boolean = false)

@Serializable
private data class OwnLists(val lists: List<OwnList> = emptyList())

@Serializable
private data class Made(@Serializable(LenientString::class) val id: String? = null)

suspend fun CineApi.listIndex(tab: String, sort: String, q: String): ListIndex = client.get("lists/index", mapOf("tab" to tab, "sort" to sort, "q" to q))
suspend fun CineApi.listCards(ids: List<String>): List<ListCard> = client.get<ListIndex>("lists/cards", mapOf("ids" to ids.joinToString(","))).cards
suspend fun CineApi.listPage(id: String): ListPage = client.get("lists/$id")
/** The profile's lists, saying which of them hold [key]. */
suspend fun CineApi.ownLists(key: MediaKey): List<OwnList> = client.get<OwnLists>("lists", mapOf("type" to key.type, "id" to key.id)).lists

/** [first] is put on the new list; [copyOf] copies another list. Returns the new list's id. */
suspend fun CineApi.createList(name: String, about: String, public: Boolean, first: CatalogItem? = null, copyOf: String? = null): String? =
    client.post<JsonObject, Made>("lists", buildJsonObject {
        put("name", name.trim()); put("description", about.trim()); put("is_public", public)
        first?.let { put("item", it.listEntry()) }
        copyOf?.let { put("from", it) }
    }).id
suspend fun CineApi.changeList(id: String, name: String, about: String, public: Boolean) {
    client.patch<JsonObject, JsonObject>("lists/$id", buildJsonObject { put("name", name.trim()); put("description", about.trim()); put("is_public", public) })
}
suspend fun CineApi.deleteList(id: String) { client.delete<JsonObject>("lists/$id") }
suspend fun CineApi.addToList(id: String, item: CatalogItem) { client.post<JsonObject, JsonObject>("lists/$id/items", item.listEntry()) }
suspend fun CineApi.removeFromList(id: String, key: MediaKey) { client.delete<JsonObject>("lists/$id/items/${key.type}/${key.id}") }
suspend fun CineApi.orderList(id: String, entries: List<Int>) {
    client.put<JsonObject, JsonObject>("lists/$id/order", buildJsonObject { putJsonArray("order") { entries.forEach { add(it) } } })
}

/** How a list stores this title. Cards from a list say it themselves; others follow their address. */
val CatalogItem.listKey: MediaKey?
    get() {
        val r = ref ?: return null
        val kind = when {
            r.href.startsWith("/m/") -> "movie"
            r.href.startsWith("/a/") -> "anime"
            r.href.startsWith("/tv/") -> "series"
            type.equals("Anime", ignoreCase = true) -> "anime"
            type.equals("Movie", ignoreCase = true) -> "movie"
            else -> "series"
        }
        return MediaKey(kind, r.id)
    }

private fun CatalogItem.listEntry(): JsonObject = buildJsonObject {
    val key = listKey ?: return@buildJsonObject
    put("media_type", key.type); put("media_id", key.id); put("title", name); put("href", ref?.href)
    put("poster_url", posterUrl); put("year", releaseYear); put("rating", rating)
}

// ---------------------------------------------------------------- CONTINUE WATCHING

@Serializable
private data class Removed(val removed: JsonArray = JsonArray(emptyList()))
@Serializable
private data class Art(@Serializable(LenientString::class) val image: String? = null)

/** Takes one title, or with null everything, off Continue Watching. The answer brings it back with [restoreHistory]. */
suspend fun CineApi.clearHistory(href: String?): JsonArray =
    client.delete<Removed>("history", if (href == null) mapOf("all" to "1") else mapOf("href" to href)).removed
suspend fun CineApi.restoreHistory(items: JsonArray) { client.post<JsonObject, JsonObject>("history/restore", JsonObject(mapOf("items" to items))) }
suspend fun CineApi.wideArt(ref: TitleRef): String? = client.get<Art>("art/${ref.source.path}/${ref.id}").image

// ---------------------------------------------------------------- CALENDAR

data class Airing(val item: CatalogItem, val episodeName: String?)

/** A kind that is null could not be loaded. */
data class CalendarDay(val movies: List<Airing>?, val shows: List<Airing>?, val anime: List<Airing>?)

@Serializable
private data class RawDay(val movies: List<JsonObject>? = null, val shows: List<JsonObject>? = null, val anime: List<JsonObject>? = null)

suspend fun CineApi.calendarDay(date: String, minutesEast: Int): CalendarDay {
    val raw = client.get<RawDay>("calendar/$date", mapOf("tz" to minutesEast.toString()))
    fun List<JsonObject>.read() = map { o ->
        Airing(CineJson.decodeFromJsonElement(CatalogItem.serializer(), o), (o["episode_name"] as? JsonPrimitive)?.contentOrNull?.ifBlank { null })
    }
    return CalendarDay(raw.movies?.read(), raw.shows?.read(), raw.anime?.read())
}

// ---------------------------------------------------------------- PEOPLE

@Serializable
data class FollowedPerson(
    @Serializable(LenientString::class) val source: String? = null,
    @SerialName("person_id") @Serializable(LenientString::class) val personId: String? = null,
    val name: String = "",
    @Serializable(LenientString::class) val photo: String? = null,
    @SerialName("notify_enabled") @Serializable(LenientBoolean::class) val alerts: Boolean = false,
    @SerialName("last_known_work_title") @Serializable(LenientString::class) val latest: String? = null,
) {
    val ref: PersonRef? get() = PersonSource.fromPath(source)?.let { s -> personId?.let { PersonRef(s, it) } }
}

@Serializable
private data class Following(val items: List<FollowedPerson> = emptyList())

suspend fun CineApi.following(): List<FollowedPerson> = client.get<Following>("people/following").items
suspend fun CineApi.deleteNotification(id: Int) { client.delete<JsonObject>("notifications/$id") }
