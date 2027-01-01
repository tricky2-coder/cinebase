package com.cinebase.mobile.home

import com.cinebase.core.model.Feed
import com.cinebase.core.model.RowsResponse
import com.cinebase.core.network.CineApi
import kotlinx.serialization.Serializable
import kotlinx.serialization.json.JsonObject

/** What was taken off Continue Watching. It goes back unchanged when somebody taps Undo. */
@Serializable
internal data class RemovedHistory(val removed: List<JsonObject> = emptyList())

@Serializable
internal data class RestoreHistory(val items: List<JsonObject>)

/** Home, and its JSON for the next cold start. */
internal suspend fun CineApi.feed(): Pair<Feed, String> = client.getRaw("feed")
internal suspend fun CineApi.feedRows(keys: List<String>): RowsResponse = client.get("rows", mapOf("keys" to keys.joinToString(",")))
internal suspend fun CineApi.forgetHistory(href: String): RemovedHistory = client.delete("history", mapOf("href" to href))
internal suspend fun CineApi.restoreHistory(items: List<JsonObject>) { client.post<RestoreHistory, JsonObject>("history/restore", RestoreHistory(items)) }
