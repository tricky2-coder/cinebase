package com.cinebase.mobile.title

import com.cinebase.core.model.CatalogItem
import com.cinebase.core.model.CineJson
import com.cinebase.core.model.Episode
import com.cinebase.core.model.MediaKey
import com.cinebase.core.model.SeasonInfo
import com.cinebase.mobile.mediaKey
import org.junit.Assert.assertEquals
import org.junit.Assert.assertNull
import org.junit.Test

class TitleLogicTest {
    private val anime = TitlePage(
        item = TitleItem(id = "21", type = "Series", anilistId = "21", releaseYear = "1999", durationMin = 24),
        facts = TitleFacts(from = "1999-10-20", running = true, episodes = 250),
        seasons = listOf(SeasonInfo(1, "1–100", 100, 1), SeasonInfo(2, "101–200", 100, 101), SeasonInfo(3, "201–250", 50, 201)),
    )
    private val show = TitlePage(
        item = TitleItem(id = "9", type = "Series", rating = 8.5), facts = TitleFacts(from = "2008-01-20", to = "2013-09-29", certificate = "TV-MA"),
        seasons = listOf(SeasonInfo(0, "Specials", 3), SeasonInfo(1, "Season 1", 7), SeasonInfo(2, "Season 2", 13)),
    )

    @Test fun htmlBecomesText() {
        assertEquals("One “two” & three.\n\nFour\nfive", plainText("<p>One “two” &amp; three.</p><p>Four<br>five</p>"))
        assertEquals("Trivia:\n\n• A\n• B's", plainText("<p><strong>Trivia:</strong></p><ul class=\"x\"><li>A</li><li>B&#39;s</li></ul>"))
        assertEquals("a <a href>", plainText("a &lt;a href&gt;"))
        assertEquals("&lt;", plainText("&amp;lt;"))
        assertEquals("1 < 2\n\nplain", plainText("1 < 2\n\nplain"))
        assertEquals("&nope; é", plainText("&nope; &#xe9;"))
    }

    @Test fun animeRangeOfAnEpisode() {
        assertEquals(1, seasonFor(anime, null))
        assertEquals(1, seasonFor(anime, TitleState.Place(s = 1, e = 100)))
        // The number alone says the range; the stored season may be 1
        assertEquals(2, seasonFor(anime, TitleState.Place(s = 1, e = 101)))
        assertEquals(3, seasonFor(anime, TitleState.Place(e = 250)))
        assertEquals(1, seasonFor(anime, TitleState.Place(e = 999)))
        assertEquals("Episodes 101–200", seasonName(anime, anime.seasonList[1]))
    }

    @Test fun seasonOfAShow() {
        assertEquals("not the specials", 1, seasonFor(show, null))
        assertEquals(2, seasonFor(show, TitleState.Place(s = 2, e = 3)))
        assertEquals(1, seasonFor(show, TitleState.Place(s = 8, e = 1)))
        assertEquals(true, isCurrent(show, TitleState.Place(s = 2, e = 3), 2, 3))
        assertEquals(false, isCurrent(show, TitleState.Place(s = 2, e = 3), 1, 3))
        assertEquals(listOf(101, 102), numbered(SeasonInfo(2, episodes = 2, start = 101)).map { it.n })
        assertEquals(emptyList<Episode>(), numbered(SeasonInfo(1)))
    }

    @Test fun factsUnderTheName() {
        assertEquals(listOf("1999", "250 episodes"), headFacts(anime))
        assertEquals(listOf("2008–2013", "TV-MA", "2 seasons"), headFacts(show))
        assertEquals(listOf("2010", "2h 28m"), headFacts(TitlePage(item = TitleItem(type = "Movie", releaseYear = "2010", durationMin = 148), facts = TitleFacts(certificate = ""))))
        assertEquals(emptyList<String>(), headFacts(TitlePage()))
    }

    @Test fun episodeWords() {
        assertEquals("Episode 4", episodeTitle(Episode(4, "Episode 4")))
        assertEquals("4. Pilot", episodeTitle(Episode(4, "Pilot")))
        assertEquals("50m • 6 Jan 2025", episodeFacts(Episode(1, runtime = 50, airDate = "2025-01-06")))
        assertEquals("Airs 7 Feb 2027", episodeFacts(Episode(1, airDate = "2027-02-07", aired = false)))
        assertEquals("Not out yet", episodeFacts(Episode(1, aired = false)))
    }

    @Test fun progress() {
        val p = TitleState.Place(t = 900.0, d = 3100.0)
        assertEquals(36, p.minutesLeft)
        assertEquals(.29f, p.fraction!!, .01f)
        assertNull(TitleState.Place(t = 10.0, d = 3100.0).fraction)
        assertNull(TitleState.Place(t = 0.0, d = 0.0).minutesLeft)
    }

    @Test fun keysAreTheWebsites() {
        // A library title opened by its TMDB address keeps the TMDB id
        assertEquals(MediaKey("movie", "27205"), CatalogItem(id = "1", href = "/m/27205", type = "Movie").mediaKey)
        assertEquals(MediaKey("series", "2"), CatalogItem(id = "2", href = "/t/2", type = "Series").mediaKey)
        // A library title that is linked to AniList is saved as that anime
        assertEquals(MediaKey("anime", "21"), CatalogItem(id = "7", href = "/t/7", type = "Series", anilistId = "21").mediaKey)
    }

    @Test fun answersOfTheServer() {
        val p = CineJson.decodeFromString<TitlePage>("""{"item":{"id":1,"title":"X","type":"Movie","rating":"","seasons":null,"duration_min":""},"facts":{"genres":[{"name":"Drama"}],"status":"Ended","networks":[],"videos":[]},"rank":null,"seasons":null,"playerOptions":[]}""")
        assertEquals(false, p.isSeries)
        assertNull(p.trailer)
        val s = CineJson.decodeFromString<TitleState>("""{"progress":{"t":2400,"d":7920,"label":"Resume"},"saved":true}""")
        assertEquals("Resume", s.progress?.label)
        val who = CineJson.decodeFromString<PersonPage>("""{"person":{"id":1,"name":"A B","birthday":"June 17, 1961","deathday":null,"age":65,"biography":"x","biography_html":"<p>y</p>"},"films":[{"id":5,"href":"/m/5","title":"F","role":"Zed","upcoming":true}]}""")
        assertEquals(listOf("Born June 17, 1961 (65)"), who.person.lines)
        assertEquals("y", who.person.story)
        assertEquals("Upcoming • Zed", credit(who.films[0]))
    }
}
