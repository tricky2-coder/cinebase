package com.cinebase.mobile.account

import com.cinebase.core.model.CatalogItem
import com.cinebase.core.model.Profile
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Test

class LogicTest {
    private val me = Profile(1, "Me")
    private val locked = Profile(2, "Locked", hasPin = true)
    private val kid = Profile(3, "Kid", isKids = true)
    private val all = listOf(me, locked, kid)

    @Test fun pins() {
        assertNull(pinFor(me, locked, all))
        assertEquals(PinAsk(locked), pinFor(locked, me, all))
        assertEquals("leaving Kids needs a grown-up", PinAsk(me, listOf(locked)), pinFor(me, kid, all))
        assertNull("nobody has a PIN: never lock somebody in", pinFor(me, kid, listOf(me, kid)))
        assertNull(pinFor(kid, me, all))
    }

    @Test fun whoMayEdit() {
        assertNull(managerFor(kid, me, all))
        assertNull(managerFor(null, me, all))
        assertEquals("a PIN is only changed by its own profile", locked, managerFor(locked, me, all))
        assertNull(managerFor(locked, locked, all))
        assertEquals("nobody chosen yet", me, managerFor(null, null, all))
        assertEquals(me, managerFor(kid, kid, all))
        assertEquals(locked, managerFor(kid, kid, listOf(locked, kid)))
        assertTrue(mayBeKids(null, all)); assertFalse(mayBeKids(2, all))
    }

    @Test fun partyCodes() {
        assertEquals("abcdefgh23", partyCode(" ABCDEFGH23 "))
        assertEquals("abcdefgh23", partyCode("https://cinebase.example/party/abcdefgh23"))
        assertEquals("abcdefgh23", partyCode("https://cinebase.example/watch/m/5?party=abcdefgh23&x=1"))
        assertNull(partyCode("hello")); assertNull(partyCode("abcdefgh234")); assertNull(partyCode(""))
    }

    @Test fun myList() {
        fun card(type: String, id: String, title: String, year: String?) = CatalogItem(id = id, mediaType = type, title = title, releaseYear = year)
        val items = listOf(card("movie", "1", "beta", "2001"), card("series", "2", "Alpha", null), card("anime", "3", "Gamma", "2020"), card("movie", "4", "Gone", "2025"))
        val saved = setOf("movie:1", "series:2", "anime:3")
        assertEquals(listOf("1", "2", "3"), arrange(items, saved, Kind.ALL, SavedSort.ADDED).map { it.id })
        assertEquals(listOf("2", "1", "3"), arrange(items, saved, Kind.ALL, SavedSort.TITLE).map { it.id })
        assertEquals(listOf("3", "1", "2"), arrange(items, saved, Kind.ALL, SavedSort.YEAR).map { it.id })
        assertEquals(listOf("1"), arrange(items, saved, Kind.MOVIES, SavedSort.ADDED).map { it.id })
    }

    @Test fun listEntries() {
        assertEquals("series:5", CatalogItem(id = "5", href = "/tv/5", type = "Series").listKey?.joined)
        assertEquals("anime:7", CatalogItem(id = "7", href = "/t/7", type = "Anime").listKey?.joined)
        assertEquals(listOf(2, 3, 1), listOf(1, 2, 3).moved(0, 2)); assertEquals(listOf(1, 2), listOf(1, 2).moved(0, 5))
    }

    @Test fun captions() {
        assertEquals("S2 E6 · The Return", Airing(CatalogItem(episodeText = "S2 E6"), "The Return").what())
        assertEquals("Episode 12", Airing(CatalogItem(episodeText = "12"), null).what())
        assertEquals("Drama", Airing(CatalogItem(genre = "Drama", type = "Movie"), null).what())
    }
}
