package com.cinebase.core.network

import kotlinx.coroutines.runBlocking
import okhttp3.mockwebserver.MockResponse
import okhttp3.mockwebserver.MockWebServer
import org.junit.After
import org.junit.Assert.assertEquals
import org.junit.Assert.assertTrue
import org.junit.Before
import org.junit.Test

class StreamsAndSubtitlesApiTest {
    private lateinit var server: MockWebServer

    @Before fun setUp() { server = MockWebServer().apply { start() } }
    @After fun tearDown() { server.shutdown() }

    @Test
    fun `mediaStreams and animeStreams forward quality, audioLang, and subLang`() = runBlocking {
        server.enqueue(MockResponse().setBody("""{"sources":[],"subtitles":[]}"""))
        server.enqueue(MockResponse().setBody("""{"sources":[],"subtitles":[]}"""))
        val api = CineApi(ApiClient(server.url("/").toString(), InMemoryTokenStorage("tok", "ref")))

        api.mediaStreams(
            title = "Inception",
            year = "2010",
            tmdbId = "27205",
            type = "Movie",
            season = null,
            episode = null,
            all = true,
            quality = "1080p",
            audioLang = "hi",
            subLang = "en",
        )
        val mediaUrl = server.takeRequest().requestUrl!!
        assertEquals("/api/v1/streams/media", mediaUrl.encodedPath)
        assertEquals("1080p", mediaUrl.queryParameter("quality"))
        assertEquals("hi", mediaUrl.queryParameter("audioLang"))
        assertEquals("en", mediaUrl.queryParameter("subLang"))
        assertEquals("1", mediaUrl.queryParameter("all"))

        api.animeStreams(
            anilistId = "16498",
            episode = 3,
            audio = "dub",
            title = "Attack on Titan",
            year = "2013",
            quality = "720p",
            audioLang = "en",
            subLang = "en",
        )
        val animeUrl = server.takeRequest().requestUrl!!
        assertEquals("/api/v1/streams/anime/16498/3", animeUrl.encodedPath)
        assertEquals("dub", animeUrl.queryParameter("audio"))
        assertEquals("720p", animeUrl.queryParameter("quality"))
        assertEquals("en", animeUrl.queryParameter("audioLang"))
        assertEquals("en", animeUrl.queryParameter("subLang"))
    }

    @Test
    fun `subtitles queries api v1 subtitles endpoint`() = runBlocking {
        server.enqueue(
            MockResponse().setBody(
                """{"configured":true,"lang":"en","subtitles":[{"url":"/api/v1/streams/proxy?s=1","label":"English","code":"en","default":true,"providerName":"OpenSubtitles"}]}"""
            )
        )
        val api = CineApi(ApiClient(server.url("/").toString(), InMemoryTokenStorage("tok", "ref")))

        val res = api.subtitles(
            mode = "tv",
            title = "Breaking Bad",
            tmdbId = "1396",
            season = 2,
            episode = 5,
            lang = "en",
        )
        val reqUrl = server.takeRequest().requestUrl!!
        assertEquals("/api/v1/subtitles", reqUrl.encodedPath)
        assertEquals("tv", reqUrl.queryParameter("mode"))
        assertEquals("Breaking Bad", reqUrl.queryParameter("title"))
        assertEquals("1396", reqUrl.queryParameter("tmdbId"))
        assertEquals("2", reqUrl.queryParameter("season"))
        assertEquals("5", reqUrl.queryParameter("episode"))
        assertEquals("en", reqUrl.queryParameter("lang"))
        assertTrue(res.configured)
        assertEquals(1, res.subtitles.size)
        assertEquals("OpenSubtitles", res.subtitles.single().providerName)
    }
}
