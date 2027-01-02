package com.cinebase.mobile.browse

import com.cinebase.core.data.recentWith
import com.cinebase.core.model.CatalogItem
import com.cinebase.core.model.Choice
import com.cinebase.mobile.Catalogue
import org.junit.Assert.assertEquals
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Test
import java.time.LocalDate
import java.time.ZoneId
import java.time.ZoneOffset

class LogicTest {
    private fun c(vararg ids: String) = ids.map { Choice(id = it, name = it.uppercase()) }
    private val set = FilterSet(sorts = c("popular", "rating"), genres = c("28"), themes = listOf(Choice(slug = "heist", name = "Heist")), certs = c("PG"), minYear = 1950, maxYear = 2027)
    private val groups = Filters.groups(Catalogue.MOVIE, set)
    private fun group(key: String) = groups.first { it.key == key }

    @Test fun `only filters with choices are offered`() {
        assertEquals(listOf("sort", "genre", "year", "theme", "cert"), groups.map { it.key })
        assertTrue(Filters.groups(Catalogue.TV, set).none { it.key == "cert" })
    }

    @Test fun `the usual order is not a parameter`() {
        val q = Filters.with(emptyMap(), group("sort"), "rating")
        assertEquals(mapOf("sort" to "rating"), q)
        assertEquals(emptyMap<String, String>(), Filters.with(q, group("sort"), "popular"))
        assertNull(Filters.chosen(group("sort"), mapOf("sort" to "popular")))
        assertEquals("RATING", Filters.chosen(group("sort"), q))
    }

    @Test fun `a filter can be set and taken away`() {
        val q = Filters.with(mapOf("genre" to "28"), group("theme"), "heist")
        assertEquals(mapOf("genre" to "28", "theme" to "heist"), q)
        assertEquals("Heist", Filters.chosen(group("theme"), q))
        assertEquals(mapOf("theme" to "heist"), Filters.with(q, group("genre"), null))
    }

    @Test fun `one year and a range of years replace each other`() {
        val range = Filters.withYears(mapOf("year" to "1999", "genre" to "28"), 2001..2010, set)
        assertEquals(mapOf("genre" to "28", "from" to "2001", "to" to "2010"), range)
        assertEquals("2001–2010", Filters.yearText(range))
        assertEquals(2001..2010, Filters.years(range, set))
        assertEquals(mapOf("genre" to "28", "year" to "2005"), Filters.with(range, group("year"), "2005"))
        assertEquals(mapOf("genre" to "28"), Filters.with(range, group("year"), null))
    }

    @Test fun `the ends of the slider are no limit`() {
        assertEquals(emptyMap<String, String>(), Filters.withYears(mapOf("from" to "1990"), 1950..2027, set))
        assertEquals("Since 1990", Filters.yearText(Filters.withYears(emptyMap(), 1990..2027, set)))
        assertEquals("Until 1990", Filters.yearText(Filters.withYears(emptyMap(), 1950..1990, set)))
        assertEquals(mapOf("year" to "2000"), Filters.withYears(emptyMap(), 2000..2000, set))
        assertEquals(1950..2027, Filters.years(mapOf("from" to "1900"), set))
    }

    @Test fun `count and clear leave the order and the search alone`() {
        val q = mapOf("q" to "one", "sort" to "rating", "genre" to "28", "from" to "1990", "to" to "2000")
        assertEquals(2, Filters.count(q))
        assertEquals(mapOf("q" to "one"), Filters.cleared(q))
    }

    @Test fun `a filter from the sheet joins the line`() {
        assertEquals(listOf("sort", "genre", "year"), Filters.inLine(groups, emptyMap()).map { it.key })
        assertTrue(Filters.inLine(groups, mapOf("cert" to "PG")).any { it.key == "cert" })
    }

    @Test fun `recent searches are kept once, newest first`() {
        assertEquals(listOf("Dune", "alien"), recentWith(listOf("alien", "dune"), " Dune "))
        assertEquals(listOf("alien"), recentWith(listOf("alien"), "x"))
        assertEquals(3, recentWith(listOf("aa", "bb", "cc"), "dd", max = 3).size)
    }

    // Monday 21 December 2026, 00:00 UTC
    private val monday = 1797811200L
    private fun ep(id: String, at: Long) = CatalogItem(id = id, href = "/a/$id", episodeText = "1", airingAt = at.toDouble())
    private val schedule = Schedule(List(7) { i -> ScheduleDay(monday + i * 86400L, listOf(ep("${i + 1}", monday + i * 86400L + 20 * 3600))) })

    @Test fun `episodes are under the day they air on here`() {
        val utc = weekOf(schedule, LocalDate.of(2026, 12, 23), ZoneOffset.UTC)
        assertEquals(LocalDate.of(2026, 12, 21), utc.first().date)
        assertEquals("1", utc[0].episodes.single().id)
        val tokyo = weekOf(schedule, LocalDate.of(2026, 12, 23), ZoneId.of("Asia/Tokyo"))
        assertTrue(tokyo[0].episodes.isEmpty())
        assertEquals("1", tokyo[1].episodes.single().id)
    }

    @Test fun `today is always one of the seven days`() {
        val late = weekOf(schedule, LocalDate.of(2026, 12, 28), ZoneId.of("Asia/Tokyo"))
        assertEquals(LocalDate.of(2026, 12, 28), late.last().date)
        assertEquals("7", late.last().episodes.single().id)
        assertEquals(LocalDate.of(2026, 12, 20), weekOf(schedule, LocalDate.of(2026, 12, 20), ZoneId.of("America/Los_Angeles")).first().date)
        assertEquals(7, weekOf(Schedule(), LocalDate.of(2026, 12, 23), ZoneOffset.UTC).size)
    }
}
