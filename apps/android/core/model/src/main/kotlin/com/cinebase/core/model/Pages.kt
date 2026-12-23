package com.cinebase.core.model

import kotlinx.serialization.Serializable

// The website's own pages as data (/feed, /rows, /browse, /anime, /calendar …), used by the phone app.

/** A service, genre, theme or sort: something to pick. */
@Serializable
data class Choice(
    @Serializable(LenientString::class) val id: String? = null,
    val name: String = "",
    @Serializable(LenientString::class) val slug: String? = null,
    @Serializable(LenientString::class) val logo: String? = null,
    @Serializable(LenientString::class) val image: String? = null,
    @Serializable(LenientString::class) val href: String? = null,
) {
    val key: String get() = id ?: slug ?: name
    val picture: String? get() = logo ?: image
}

/** "Movies on [Netflix ▾]": another service or genre for the same row. [key] goes to /rows. */
@Serializable
data class RowOption(
    val label: String = "",
    val key: String = "",
    @Serializable(LenientString::class) val icon: String? = null,
    @Serializable(LenientString::class) val href: String? = null,
    @Serializable(LenientBoolean::class) val on: Boolean = false,
)

/** A row of a page. [items] is null while the server is still putting it together: ask /rows for it. */
@Serializable
data class FeedRow(
    val key: String = "",
    @Serializable(LenientString::class) val title: String? = null,
    @Serializable(LenientString::class) val prefix: String? = null,
    @Serializable(LenientString::class) val label: String? = null,
    @Serializable(LenientString::class) val link: String? = null,
    val items: List<CatalogItem>? = null,
    val options: List<RowOption?> = emptyList(),
    /** "Browse by theme": pictures that open [base]?theme=<slug>. */
    val tiles: List<Choice> = emptyList(),
    @Serializable(LenientString::class) val base: String? = null,
)

@Serializable
data class Feed(
    val christmas: Boolean = false,
    val hero: List<CatalogItem> = emptyList(),
    val top10: List<CatalogItem> = emptyList(),
    val providers: List<Choice> = emptyList(),
    val continueWatching: List<CatalogItem> = emptyList(),
    val myList: List<CatalogItem> = emptyList(),
    val rows: List<FeedRow> = emptyList(),
)

/** A key that is missing failed (try again); a null row has nothing to show. */
@Serializable
data class RowsResponse(val rows: Map<String, FeedRow?> = emptyMap())

/** One page of a grid: /browse, /anime/browse, /find. */
@Serializable
data class ItemsPage(
    @Serializable(LenientString::class) val title: String? = null,
    val items: List<CatalogItem> = emptyList(),
    @Serializable(LenientInt::class) val page: Int? = 1,
    @Serializable(LenientInt::class) val pages: Int? = 1,
    @Serializable(LenientInt::class) val total: Int? = null,
    val anime: List<CatalogItem> = emptyList(),
    val local: List<CatalogItem> = emptyList(),
)
