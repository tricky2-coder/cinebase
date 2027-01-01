package com.cinebase.mobile.browse

import com.cinebase.core.model.CatalogItem
import com.cinebase.core.model.Choice
import com.cinebase.core.model.FeedRow
import com.cinebase.core.model.ItemsPage
import com.cinebase.core.model.LenientInt
import com.cinebase.core.network.CineApi
import com.cinebase.mobile.Catalogue
import kotlinx.serialization.Serializable
import java.time.Instant
import java.time.LocalDate
import java.time.ZoneId
import java.time.ZoneOffset

// ---------------------------------------------------------------- THE SERVER'S ANSWERS

/** GET browse/movie/filters, browse/tv/filters and anime/filters; a kind only fills the lists it has. */
@Serializable
data class FilterSet(
    val sorts: List<Choice> = emptyList(),
    val genres: List<Choice> = emptyList(),
    val themes: List<Choice> = emptyList(),
    val lengths: List<Choice> = emptyList(),
    val certs: List<Choice> = emptyList(),
    val ratings: List<Choice> = emptyList(),
    val languages: List<Choice> = emptyList(),
    val providers: List<Choice> = emptyList(),
    val formats: List<Choice> = emptyList(),
    val statuses: List<Choice> = emptyList(),
    val seasons: List<Choice> = emptyList(),
    @Serializable(LenientInt::class) val minYear: Int? = null,
    @Serializable(LenientInt::class) val maxYear: Int? = null,
) {
    val firstYear: Int get() = minYear ?: 1950
    val lastYear: Int get() = maxOf(maxYear ?: 0, firstYear + 1)
}

@Serializable
data class AnimeHome(
    val hero: List<CatalogItem> = emptyList(),
    val top10: List<CatalogItem> = emptyList(),
    val today: List<CatalogItem> = emptyList(),
    val genres: List<String> = emptyList(),
    val rows: List<FeedRow> = emptyList(),
)

@Serializable
data class ScheduleDay(val startSec: Long = 0, val items: List<CatalogItem> = emptyList())

@Serializable
data class Schedule(val days: List<ScheduleDay> = emptyList())

suspend fun CineApi.filters(kind: Catalogue): FilterSet = client.get(kind.filters)
suspend fun CineApi.itemsPage(path: String, query: Map<String, String>, page: Int): ItemsPage = client.get(path, query + ("page" to page.toString()))
suspend fun CineApi.animeHome(): AnimeHome = client.get("anime/home")
suspend fun CineApi.animeSchedule(): Schedule = client.get("anime/schedule")
/** Something at random: "movie", "tv", "anime", or null for anything. */
suspend fun CineApi.surprise(type: String?): CatalogItem = client.get("surprise", mapOf("type" to (type ?: listOf("movie", "tv", "anime").random())))

// ---------------------------------------------------------------- FILTERS

/** One filter: [key] is the server's parameter. */
data class FilterGroup(val key: String, val label: String, val choices: List<Choice>)

/** What is chosen is a plain map of the server's parameters, so a website link and a filter are the same thing. */
object Filters {
    const val SORT = "sort"
    const val YEAR = "year"
    private const val FROM = "from"
    private const val TO = "to"
    private const val WORDS = "q"

    private val quickOnes = setOf(SORT, "genre", "provider", YEAR, "rating", "format", "status", "season")

    /** Every filter this catalogue has, in the order of the sheet. Years are not in it for films and shows: they are a range. */
    fun groups(kind: Catalogue, f: FilterSet): List<FilterGroup> = listOf(
        FilterGroup(SORT, "Sort", f.sorts), FilterGroup("genre", "Genre", f.genres),
        FilterGroup("format", "Format", f.formats), FilterGroup("status", "Status", f.statuses), FilterGroup("season", "Season", f.seasons),
        FilterGroup("provider", "Service", f.providers), FilterGroup(YEAR, "Year", years(f)), FilterGroup("rating", "Rating", f.ratings),
        FilterGroup("theme", "Theme", f.themes), FilterGroup("length", "Length", f.lengths),
        FilterGroup("cert", "Certificate", if (kind == Catalogue.MOVIE) f.certs else emptyList()), FilterGroup("language", "Language", f.languages),
    ).filter { it.choices.isNotEmpty() }

    private fun years(f: FilterSet) = (f.lastYear downTo f.firstYear).map { Choice(id = "$it", name = "$it") }

    /** The ones always in the line; the rest join it once they are used. */
    fun inLine(groups: List<FilterGroup>, query: Map<String, String>) = groups.filter { it.key in quickOnes || it.key in query }

    /** What the line shows for a filter: the chosen value, or null when it is not used. */
    fun chosen(group: FilterGroup, query: Map<String, String>): String? {
        if (group.key == YEAR) return yearText(query)
        val id = query[group.key] ?: return null
        if (group.key == SORT && id == group.choices.first().key) return null
        return group.choices.firstOrNull { it.key == id }?.name
    }

    fun yearText(q: Map<String, String>): String? {
        val from = q[FROM]; val to = q[TO]
        return q[YEAR] ?: when {
            from != null && to != null -> "$from–$to"
            from != null -> "Since $from"
            to != null -> "Until $to"
            else -> null
        }
    }

    /** [value] null takes the filter away. */
    fun with(query: Map<String, String>, group: FilterGroup, value: String?): Map<String, String> {
        // The first way to sort is how it is sorted without asking
        val v = value?.takeUnless { group.key == SORT && it == group.choices.firstOrNull()?.key }
        val rest = query - group.key - if (group.key == YEAR) setOf(FROM, TO) else emptySet()
        return if (v == null) rest else rest + (group.key to v)
    }

    /** The two ends of the range, for the slider. */
    fun years(query: Map<String, String>, f: FilterSet): IntRange {
        val one = query[YEAR]?.toIntOrNull()
        val a = (one ?: query[FROM]?.toIntOrNull() ?: f.firstYear).coerceIn(f.firstYear, f.lastYear)
        val b = (one ?: query[TO]?.toIntOrNull() ?: f.lastYear).coerceIn(f.firstYear, f.lastYear)
        return minOf(a, b)..maxOf(a, b)
    }

    /** The ends of the slider mean "no limit"; both on the same year is that year. */
    fun withYears(query: Map<String, String>, range: IntRange, f: FilterSet): Map<String, String> {
        val rest = query - YEAR - FROM - TO
        if (range.first == range.last) return rest + (YEAR to "${range.first}")
        return buildMap {
            putAll(rest)
            if (range.first > f.firstYear) put(FROM, "${range.first}")
            if (range.last < f.lastYear) put(TO, "${range.last}")
        }
    }

    /** How many filters narrow the list. The order and the words of a search don't count; a range of years is one. */
    fun count(query: Map<String, String>): Int {
        val years = if (query.keys.any { it == YEAR || it == FROM || it == TO }) 1 else 0
        return years + query.keys.count { it !in setOf(SORT, WORDS, YEAR, FROM, TO) }
    }

    /** Without filters; the words of a search stay. */
    fun cleared(query: Map<String, String>): Map<String, String> = query.filterKeys { it == WORDS }
}

// ---------------------------------------------------------------- PAGES OF CARDS

/** Catalogues shift while you scroll, so the next page can repeat cards. A grid may not have a key twice. */
fun List<CatalogItem>.plusNew(more: List<CatalogItem>): List<CatalogItem> {
    val seen = mapTo(HashSet(size + more.size)) { it.key }
    return this + more.filter { seen.add(it.key) }
}

// ---------------------------------------------------------------- SEARCHES

const val MIN_LETTERS = 2

/** The newest first, each once. */
fun recentWith(list: List<String>, words: String, max: Int = 6): List<String> {
    val w = words.trim()
    if (w.length < MIN_LETTERS) return list
    return (listOf(w) + list.filterNot { it.equals(w, ignoreCase = true) }).take(max)
}

// ---------------------------------------------------------------- SCHEDULE

data class AirDay(val date: LocalDate, val episodes: List<CatalogItem>)

fun CatalogItem.airDate(zone: ZoneId): LocalDate? = airingAt?.let { Instant.ofEpochSecond(it.toLong()).atZone(zone).toLocalDate() }

/**
 * The server's week runs from Monday to Sunday in UTC. Here it is put into the days of the phone's time zone,
 * so an episode is under the day it really airs. Today is always one of the seven.
 */
fun weekOf(schedule: Schedule, today: LocalDate, zone: ZoneId): List<AirDay> {
    val monday = schedule.days.firstOrNull { it.startSec > 0 }?.let { Instant.ofEpochSecond(it.startSec).atZone(ZoneOffset.UTC).toLocalDate() }
        ?: today.minusDays(today.dayOfWeek.value - 1L)
    val start = when {
        today < monday -> today
        today > monday.plusDays(6) -> today.minusDays(6)
        else -> monday
    }
    val byDay = schedule.days.flatMap { it.items }.distinctBy { it.key to it.episodeText }.sortedBy { it.airingAt }.groupBy { it.airDate(zone) }
    return List(7) { i -> start.plusDays(i.toLong()).let { AirDay(it, byDay[it].orEmpty()) } }
}
