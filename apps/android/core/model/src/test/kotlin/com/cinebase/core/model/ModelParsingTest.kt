package com.cinebase.core.model

import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Test

class ModelParsingTest {

    @Test
    fun `cards tolerate mixed types from TMDB, AniList and SQLite`() {
        val json = """
            [
              {"id": 27205, "title": "Inception", "href": "/m/27205", "release_year": "2010", "rating": 8.4, "poster_url": "https://x/p.jpg"},
              {"id": 16498, "anilist_id": 16498, "title": "AoT", "href": "/a/16498", "release_year": 2013, "rating": null, "backdrop_url": ""},
              {"id": 3, "title": "Local", "type": "Movie", "release_year": 2009, "rating": "8.4"},
              {"id": "1396", "media_type": "tv", "title": "BB", "href": "/tv/1396", "progress_seconds": 120, "duration_seconds": 2400}
            ]
        """.trimIndent()
        val items = CineJson.decodeFromString<List<CatalogItem>>(json)

        assertEquals(TitleRef(TitleSource.MOVIE, "27205"), items[0].ref)
        assertEquals("2010", items[0].releaseYear)
        assertEquals(TitleRef(TitleSource.ANIME, "16498"), items[1].ref)
        assertEquals("2013", items[1].releaseYear)
        assertNull("blank strings become null", items[1].backdropUrl)
        assertEquals("local rows without href open the local title", TitleRef(TitleSource.LOCAL, "3"), items[2].ref)
        assertEquals(8.4, items[2].rating!!, 0.0001)
        assertEquals(0.05f, items[3].progressFraction!!, 0.0001f)
    }

    @Test
    fun `profiles accept 0 and 1 for booleans`() {
        val p = CineJson.decodeFromString<List<Profile>>(
            """[{"id":1,"name":"Me","is_kids":0,"has_pin":1},{"id":2,"name":"Kid","is_kids":1,"has_pin":false}]"""
        )
        assertFalse(p[0].isKids)
        assertTrue(p[0].hasPin)
        assertTrue(p[1].isKids)
        assertFalse(p[1].hasPin)
    }

    @Test
    fun `media keys match the website's watchlist and history keys`() {
        fun detail(json: String) = CineJson.decodeFromString<TitleDetail>("""{"item":$json}""")
        // TMDB series not in the local catalogue: item.id is the TMDB id
        val series = detail("""{"id":1396,"tmdb_id":1396,"title":"BB","type":"Series","genre":"Crime"}""")
        assertEquals(MediaKey("series", "1396"), series.watchlistKey())
        assertEquals(MediaKey("series", "1396"), series.historyKey())
        // TMDB movie that also exists locally as title 3: watchlist uses the local id, history the TMDB id
        val movie = detail("""{"id":3,"tmdb_id":27205,"title":"Inception","type":"Movie"}""")
        assertEquals(MediaKey("movie", "3"), movie.watchlistKey())
        assertEquals(MediaKey("movie", "27205"), movie.historyKey())
        // AniList series
        val anime = detail("""{"id":16498,"anilist_id":16498,"title":"AoT","type":"Series","genre":"Action"}""")
        assertEquals(MediaKey("anime", "16498"), anime.watchlistKey())
        assertEquals(MediaKey("anime", "16498"), anime.historyKey())
        // AniList movie: the website files it under "movie" for the watchlist, "anime" for history
        val animeMovie = detail("""{"id":199,"anilist_id":199,"title":"Spirited Away","type":"Movie"}""")
        assertEquals(MediaKey("movie", "199"), animeMovie.watchlistKey())
        assertEquals(MediaKey("anime", "199"), animeMovie.historyKey())
        assertEquals("/tv/1396", TitleRef(TitleSource.TV, "1396").href)
    }

    @Test
    fun `title detail with empty strings from TMDB parses`() {
        val d = CineJson.decodeFromString<TitleDetail>(
            """
            {"item":{"id":27205,"title":"Inception","rating":"","duration_min":"","release_year":2010},
             "seasons":null,"playerOptions":[{"key":"www.vidy.st","label":"Vidy","kind":"embed","id":27205,"urlTemplate":"https://www.vidy.st/movie/27205"}],
             "unknownField": {"ignored": true}}
            """.trimIndent()
        )
        assertNull(d.item.rating)
        assertNull(d.item.durationMin)
        assertFalse(d.isSeries)
        assertEquals("27205", d.playerOptions.first().id)
    }
}

class PeopleParsingTest {
    @Test
    fun `person page and notifications parse`() {
        val person = CineJson.decodeFromString<PersonDetail>(
            """{"person":{"id":17419,"name":"Bryan Cranston","department":"Acting","age":68,"photo":"https://image.tmdb.org/t/p/w500/a.jpg","biography":"Bio"},
                "knownFor":[{"id":1396,"title":"Breaking Bad","href":"/tv/1396","role":"Walter White","upcoming":false}],
                "filmography":{"acting":[{"id":9,"title":"Soon","href":"/m/9","upcoming":true,"release_year":""}],"production":[]},
                "collaborators":[{"name":"x"}]}"""
        )
        assertEquals("Bryan Cranston", person.person.name)
        assertEquals(68, person.person.age)
        assertEquals("Walter White", person.knownFor.first().role)
        assertTrue(person.filmography.acting.first().upcoming)
        assertEquals(TitleRef(TitleSource.MOVIE, "9"), person.filmography.acting.first().ref)

        val n = CineJson.decodeFromString<NotificationsResponse>(
            """{"unreadCount":1,"notifications":[{"id":4,"person_name":"Bryan Cranston","work_title":"New Film","href":"/m/55","is_read":0,"release_date":"2027-01-01"}]}"""
        )
        assertEquals(1, n.unreadCount)
        assertFalse(n.notifications.first().isRead)
        assertEquals(TitleRef(TitleSource.MOVIE, "55"), n.notifications.first().titleRef)
    }

    @Test
    fun `extended stream source and online subtitles parse`() {
        val streams = CineJson.decodeFromString<StreamsResponse>(
            """{"sources":[{"url":"/api/v1/streams/proxy?u=1","directUrl":"https://cdn.example/a.m3u8","hasReferer":false,"isM3U8":true,"quality":"1080p","label":"Server A","language":"hi","audioLabel":"Hindi","preferredAudio":"hi","audio":"Hindi hi","marks":{"preferredAudio":"hi","language":"hi","audioLabel":"Hindi","audio":{"lang":"hi"}}}],
                "subtitles":[{"url":"/api/v1/streams/proxy?s=1","lang":"English","code":"en","label":"English (CC)","default":true,"providerName":"OpenSubtitles"}]}"""
        )
        val source = streams.sources.single()
        assertEquals("1080p", source.quality)
        assertEquals("Server A", source.label)
        assertEquals("hi", source.language)
        assertEquals("Hindi", source.audioLabel)
        assertEquals("hi", source.preferredAudio)
        assertEquals("Hindi hi", source.audio)
        assertEquals("hi", source.marks?.language)
        assertEquals("Hindi", source.marks?.audioLabel)
        assertEquals("hi", source.marks?.preferredAudio)

        val sub = streams.subtitles.single()
        assertEquals("en", sub.code)
        assertEquals("English (CC)", sub.label)
        assertEquals("OpenSubtitles", sub.providerName)
        assertTrue(sub.default)

        val online = CineJson.decodeFromString<SubtitlesResponse>(
            """{"configured":true,"lang":"en","subtitles":[{"url":"/api/v1/streams/proxy?s=2","label":"English","code":"en"}]}"""
        )
        assertTrue(online.configured)
        assertEquals("en", online.lang)
        assertEquals(1, online.subtitles.size)
    }

    @Test
    fun `extended stream source, subtitle and subtitles response parse leniently`() {
        val src = CineJson.decodeFromString<StreamSource>(
            """{
              "url": "/api/v1/streams/proxy?u=1",
              "directUrl": "https://cdn.example/1080.m3u8",
              "isM3U8": true,
              "quality": "1080p",
              "label": "Server A",
              "language": "hi",
              "audioLabel": "Hindi",
              "preferredAudio": "hi",
              "audio": "Hindi 5.1",
              "audioInfo": {"languages": ["hi", "en"], "track": "Hindi"},
              "marks": {"preferredAudio": "hi", "language": "hi", "audioLabel": "Hindi", "audio": "Hindi 5.1"},
              "extraFutureField": 42
            }"""
        )
        assertEquals("Server A", src.label)
        assertEquals("hi", src.language)
        assertEquals("Hindi", src.audioLabel)
        assertEquals("hi", src.preferredAudio)
        assertEquals("Hindi 5.1", src.audio)
        assertEquals(listOf("hi", "en"), src.audioInfo?.languages)
        assertEquals("Hindi", src.marks?.audioLabel)

        val subs = CineJson.decodeFromString<SubtitlesResponse>(
            """{"configured":1,"lang":"en","subtitles":[{"url":"/subs/en.vtt","lang":"English","code":"en","label":"English (CC)","default":true,"providerName":"OpenSubtitles"}]}"""
        )
        assertTrue(subs.configured)
        assertEquals("en", subs.lang)
        assertEquals("en", subs.subtitles.first().code)
        assertEquals("English (CC)", subs.subtitles.first().label)
        assertEquals("OpenSubtitles", subs.subtitles.first().providerName)

        val legacy = CineJson.decodeFromString<StreamSource>("""{"url":"/api/v1/streams/proxy?u=2"}""")
        assertNull(legacy.label)
        assertNull(legacy.marks)
        assertNull(legacy.audioInfo)
    }
}
