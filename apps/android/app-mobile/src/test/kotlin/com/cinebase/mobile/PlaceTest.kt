package com.cinebase.mobile

import com.cinebase.core.model.CatalogItem
import com.cinebase.core.model.TitleRef
import com.cinebase.core.model.TitleSource
import org.junit.Assert.assertEquals
import org.junit.Assert.assertNull
import org.junit.Test

class PlaceTest {
    @Test fun titles() {
        assertEquals(Place.Title(TitleRef(TitleSource.MOVIE, "123")), Place.of("/m/123"))
        assertEquals(Place.Title(TitleRef(TitleSource.TV, "1399")), Place.of("/tv/1399?play=1"))
        assertEquals(Place.Title(TitleRef(TitleSource.ANIME, "21")), Place.of("/a/21"))
        assertEquals(Place.Title(TitleRef(TitleSource.LOCAL, "7")), Place.of("/t/7"))
    }

    @Test fun cataloguesKeepTheirFilters() {
        assertEquals(Place.Browse(Catalogue.MOVIE, mapOf("provider" to "8")), Place.of("/movies?provider=8"))
        assertEquals(Place.Browse(Catalogue.TV, emptyMap()), Place.of("/series"))
        assertEquals(Place.Browse(Catalogue.ANIME, mapOf("genre" to "Slice of Life", "sort" to "rating")), Place.of("/anime/browse?genre=Slice%20of%20Life&sort=rating&q="))
    }

    @Test fun peopleListsAndPages() {
        assertEquals(Place.Person("tmdb", "5"), Place.of("/person/5"))
        assertEquals(Place.Person("anime", "9"), Place.of("/person/anime/9"))
        assertEquals(Place.UserList("star-wars"), Place.of("/lists/star-wars"))
        assertEquals(Place.Page(Routes.SCHEDULE), Place.of("/anime/schedule"))
        assertEquals(Place.Page(Routes.MY_LIST), Place.of("/watchlist"))
    }

    @Test fun nothingForUnknownAddresses() {
        assertNull(Place.of(null))
        assertNull(Place.of("/admin"))
        assertNull(Place.of("/m/abc"))
    }

    @Test fun myListKeysMatchTheWebsite() {
        assertEquals("series:1399", CatalogItem(href = "/tv/1399", type = "Series").mediaKey?.joined)
        assertEquals("anime:21", CatalogItem(href = "/a/21", type = "Anime").mediaKey?.joined)
        assertEquals("movie:7", CatalogItem(href = "/t/7", type = "Movie").mediaKey?.joined)
        assertEquals("series:8", CatalogItem(href = "/t/8", type = "Series").mediaKey?.joined)
    }
}
