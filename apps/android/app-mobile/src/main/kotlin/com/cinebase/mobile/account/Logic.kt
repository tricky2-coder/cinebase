package com.cinebase.mobile.account

import com.cinebase.core.model.CatalogItem
import com.cinebase.core.model.Profile

// Decisions without any drawing, so they can be tested

/** Who has to type a PIN before [target] opens. Empty [adults]: its own PIN; otherwise one of these grown-ups', to leave Kids. */
data class PinAsk(val target: Profile, val adults: List<Profile> = emptyList(), val edit: Int? = null)

/** Null: no PIN needed. The rules are the server's (library.verifyProfileSwitch). */
fun pinFor(target: Profile, active: Profile?, all: List<Profile>): PinAsk? = when {
    target.hasPin -> PinAsk(target)
    active?.isKids == true && !target.isKids -> all.filter { !it.isKids && it.hasPin }.takeIf { it.isNotEmpty() }?.let { PinAsk(target, it) }
    else -> null
}

/**
 * Which profile the device has to be on to edit [target] (null: to add one). Only grown-ups may edit, and
 * only the profile itself may change its PIN. Null: the active one is fine.
 */
fun managerFor(target: Profile?, active: Profile?, all: List<Profile>): Profile? = when {
    target != null && target.hasPin && !target.isKids -> target.takeIf { it.id != active?.id }
    active != null && !active.isKids -> null
    else -> all.firstOrNull { !it.isKids && !it.hasPin } ?: all.firstOrNull { !it.isKids }
}

/** A Kids profile needs another grown-up with a PIN, or children could leave it. */
fun mayBeKids(id: Int?, all: List<Profile>) = all.any { it.id != id && !it.isKids && it.hasPin }

private val PARTY = Regex("(?:^|/party/|[?&]party=)([a-z2-9]{10})(?=$|[/?&#])")
/** The code in what somebody typed or pasted: the code itself, or an invite link. */
fun partyCode(text: String): String? = text.trim().lowercase().let { t -> PARTY.find(t)?.groupValues?.get(1) }

enum class Kind(val label: String, val type: String?) { ALL("All", null), MOVIES("Movies", "movie"), SHOWS("Shows", "series"), ANIME("Anime", "anime") }
enum class SavedSort(val label: String) { ADDED("Last added"), TITLE("Title"), YEAR("Newest first") }

/** My List as shown. [items] come from the server with the last added first. */
fun arrange(items: List<CatalogItem>, saved: Set<String>, kind: Kind, sort: SavedSort): List<CatalogItem> {
    // Titles taken off anywhere in the app go away here too
    val shown = items.filter { "${it.mediaType}:${it.id}" in saved && (kind.type == null || it.mediaType == kind.type) }
    return when (sort) {
        SavedSort.ADDED -> shown
        SavedSort.TITLE -> shown.sortedBy { it.name.lowercase() }
        SavedSort.YEAR -> shown.sortedByDescending { it.releaseYear?.take(4)?.toIntOrNull() ?: 0 }
    }
}

fun <T> List<T>.moved(from: Int, to: Int): List<T> = if (from == to || from !in indices || to !in indices) this else toMutableList().apply { add(to, removeAt(from)) }

fun titles(n: Int) = if (n == 1) "1 title" else "$n titles"

/** "S2 E6 · The Return", or the genre for a film. */
fun Airing.what(): String = listOfNotNull(
    item.episodeText?.let { e -> if (e.all(Char::isDigit)) "Episode $e" else e }, episodeName,
).joinToString(" · ").ifEmpty { item.genre ?: item.type ?: "" }
