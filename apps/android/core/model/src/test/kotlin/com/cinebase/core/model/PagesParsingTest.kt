package com.cinebase.core.model

import org.junit.Assert.assertEquals
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Test

class PagesParsingTest {
    @Test fun feedWithRowsThatAreNotReady() {
        val feed = CineJson.decodeFromString(Feed.serializer(), """{"christmas":false,"hero":[{"id":1,"href":"/m/1","title":"A","logo_url":"https://x/l.png","rating":null}],
            "providers":[{"id":8,"name":"Netflix","logo":"https://x/n.png","href":"/movies?provider=8"}],
            "rows":[{"key":"home:movies","title":"Trending","items":[{"id":2,"href":"/m/2","title":"B"}],"options":[null]},{"key":"home:anime","items":null,"options":[]}]}""")
        assertEquals("https://x/l.png", feed.hero.single().logoUrl)
        assertEquals("8", feed.providers.single().id)
        assertEquals(1, feed.rows[0].items?.size)
        assertNull(feed.rows[1].items)
    }

    @Test fun rowsAnswerTellsEmptyFromMissing() {
        val a = CineJson.decodeFromString(RowsResponse.serializer(), """{"rows":{"home:because":null,"home:x":{"key":"home:x","title":"X","items":[]}}}""")
        assertTrue("home:because" in a.rows)
        assertNull(a.rows["home:because"])
        assertEquals("X", a.rows["home:x"]?.title)
    }

    @Test fun episodeIsANumberOrAWord() {
        fun item(e: String) = CineJson.decodeFromString(CatalogItem.serializer(), """{"href":"/tv/1","title":"T","episode":$e}""")
        assertEquals(5, item("5").episode)
        assertNull(item("\"S2 E6\"").episode)
        assertEquals("S2 E6", item("\"S2 E6\"").episodeText)
    }

    @Test fun scheduleEntriesHaveOnlyForeignNames() {
        val i = CineJson.decodeFromString(CatalogItem.serializer(), """{"id":9,"href":"/a/9","title_en":null,"title_jp":"Xian Ni","airingAt":1797818400}""")
        assertEquals("Xian Ni", i.name)
        assertEquals(1797818400.0, i.airingAt!!, 0.0)
    }

    @Test fun searchKeepsTheServersOrderAndKnowsPeople() {
        val r = CineJson.decodeFromString(SearchResponse.serializer(), """{"items":[{"id":1,"href":"/m/1","title":"B"}],"local":[],"anime":[],"page":1,"pages":3,
            "all":[{"id":2,"href":"/a/2","title":"A"},{"id":1,"href":"/m/1","title":"B"}],"corrected":{"from":"sa","to":"A"},"didYouMean":null,
            "people":[{"id":5,"name":"P","href":"/person/5","known":["B"]},{"id":6,"name":"V","href":"/person/anime/6"},{"id":null,"name":"L","href":"/search?q=L"}]}""")
        assertEquals(listOf("A", "B"), r.all.map { it.title })
        assertEquals("A", r.corrected?.to)
        assertEquals(listOf("tmdb:5", "anime:6", null), r.people.map { it.ref?.key })
    }

    @Test fun searchFromAnOlderServer() {
        val r = CineJson.decodeFromString(SearchResponse.serializer(), """{"items":[{"id":1,"href":"/m/1","title":"B"}],"local":[{"id":9,"title":"L"}],"anime":[{"id":2,"href":"/a/2","title":"A"}]}""")
        assertEquals(listOf("L", "B", "A"), r.all.map { it.title })
    }
}
