package com.cinebase.mobile.home

import com.cinebase.core.model.CatalogItem
import com.cinebase.core.model.FeedRow
import com.cinebase.core.model.RowOption

// The rules behind Home's rows, without Android in them

/** At most this many rows in one request. */
internal const val BATCH = 6
/** The feed carries this many titles of My List. */
private const val MY_LIST_MAX = 20

/** Rows without titles are left out; a row still on its way keeps its place. */
internal fun List<FeedRow>.drawable(): List<FeedRow> = filter { it.items == null || !it.items.isNullOrEmpty() || it.tiles.isNotEmpty() }

/**
 * The rows of a fresh feed. What was already loaded stays until its replacement is there, so the page does not
 * collapse on a refresh, and a picked service stays picked. Rows that [failed] get another chance.
 */
internal fun mergeRows(old: List<FeedRow>, fresh: List<FeedRow>, failed: Set<String>, picked: Map<String, String>): List<FeedRow> {
    val before = old.associateBy { it.key }
    return fresh.distinctBy { it.key }.map { r ->
        val was = before[r.key]?.takeIf { it.items != null && r.key !in failed }
        when {
            was == null -> r
            r.items == null -> was
            picked[r.key].let { p -> p != null && r.options.any { it?.key == p } } -> r.copy(items = was.items)
            else -> r
        }
    }
}

/** Row [from] is on screen: which rows to ask for now, so that scrolling on does not run into empty ones. */
internal fun nextKeys(rows: List<FeedRow>, from: Int, asked: Set<String>, ahead: Int = 3, extra: Int = 4): List<String> {
    if (from !in rows.indices) return emptyList()
    val missing = { r: FeedRow -> r.items == null && r.key !in asked }
    val first = (from..minOf(from + ahead, rows.lastIndex)).firstOrNull { missing(rows[it]) } ?: return emptyList()
    return rows.drop(first).filter(missing).take(1 + extra).map { it.key }
}

/** The option a row shows now. Null when there is nothing to choose. */
internal fun FeedRow.chosen(picked: Map<String, String>): RowOption? {
    val all = options.filterNotNull()
    if (all.size < 2) return null
    return all.firstOrNull { it.key == picked[key] } ?: all.firstOrNull { it.on } ?: all.first()
}

private val CatalogItem.savedKey get() = "$mediaType:$id"

/** Cards of titles that were just taken off My List disappear at once. */
internal fun withoutRemoved(shown: List<CatalogItem>, before: Set<String>, now: Set<String>): List<CatalogItem> {
    val gone = before - now
    return if (shown.none { it.savedKey in gone }) shown else shown.filterNot { it.savedKey in gone }
}

/** Does the My List row have to be loaded again? */
internal fun myListIsOld(shown: List<CatalogItem>, before: Set<String>, now: Set<String>): Boolean =
    shown.any { it.savedKey !in now } || (shown.size < MY_LIST_MAX && now.size > shown.size) || (before.isNotEmpty() && (now - before).isNotEmpty())

/** Upright artwork on a phone held upright, wide artwork everywhere else. */
internal fun isUpright(width: Float, height: Float) = width < 600 && height > width

/** Height of the slideshow in dp. Always leaves the start of the first row in view above the bottom bar. */
internal fun heroHeight(width: Float, height: Float, bottomBar: Float): Float {
    val room = height - bottomBar - ROW_TITLE
    return if (isUpright(width, height)) minOf(height * .8f, width * 1.72f, room).coerceAtLeast(320f)
    else minOf(height * .74f, width * .62f, room).coerceAtLeast(220f)
}
/** The title of the row below the slides, with the space above it. */
private const val ROW_TITLE = 62f
