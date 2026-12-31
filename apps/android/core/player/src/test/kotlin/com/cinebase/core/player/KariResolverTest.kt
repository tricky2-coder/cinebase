package com.cinebase.core.player

import com.cinebase.core.model.CineJson
import com.cinebase.core.model.TitleDetail
import com.cinebase.core.network.ApiClient
import com.cinebase.core.network.CineApi
import com.cinebase.core.network.InMemoryTokenStorage
import com.cinebase.core.network.KariApi
import com.cinebase.core.network.KariSource
import com.cinebase.core.network.KariStreamResponse
import com.cinebase.core.network.KariSubtitle
import kotlinx.coroutines.runBlocking
import okhttp3.mockwebserver.Dispatcher
import okhttp3.mockwebserver.MockResponse
import okhttp3.mockwebserver.MockWebServer
import okhttp3.mockwebserver.RecordedRequest
import org.junit.After
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Before
import org.junit.Test
import java.util.concurrent.CopyOnWriteArrayList

class KariResolverTest {
    private lateinit var cine: MockWebServer
    private lateinit var kari: MockWebServer
    private val kariSeen = CopyOnWriteArrayList<RecordedRequest>()
    private val cineSeen = CopyOnWriteArrayList<RecordedRequest>()

    /** Kari's answers by path (and, for /api/stream, by a test-chosen key). */
    private var kariAnswer: (RecordedRequest) -> MockResponse = { json("""{"sources":[]}""") }
    private var cineAnswer: (RecordedRequest) -> MockResponse = { json(SERVER_STREAMS) }

    @Before fun setUp() {
        cine = MockWebServer().apply {
            dispatcher = object : Dispatcher() {
                override fun dispatch(request: RecordedRequest): MockResponse { cineSeen += request; return cineAnswer(request) }
            }
            start()
        }
        kari = MockWebServer().apply {
            dispatcher = object : Dispatcher() {
                override fun dispatch(request: RecordedRequest): MockResponse { kariSeen += request; return kariAnswer(request) }
            }
            start()
        }
    }

    @After fun tearDown() {
        cine.shutdown()
        kari.shutdown()
    }

    private fun json(body: String, code: Int = 200) =
        MockResponse().setResponseCode(code).setHeader("Content-Type", "application/json").setBody(body)

    private fun detail(body: String) = CineJson.decodeFromString<TitleDetail>(body)

    private val movie = """{"item":{"title":"Inception","type":"Movie","release_year":"2010","tmdb_id":"27205"}}"""
    private val show = """{"item":{"title":"Breaking Bad","type":"Series","release_year":"2008","tmdb_id":"1396"},"seasons":[{"n":1},{"n":2}]}"""
    private val anime = """{"item":{"title":"Attack on Titan","type":"Series","release_year":"2013","tmdb_id":"1429","anilist_id":"16498"}}"""

    private fun resolver(withKari: Boolean = true): Pair<DirectStreamResolver, KariApi> {
        val client = ApiClient(cine.url("/").toString(), InMemoryTokenStorage("tok", "ref"))
        val k = KariApi(client, configuredUrl = kari.url("/").toString())
        return DirectStreamResolver(CineApi(client), client, "AppUA", if (withKari) k else null) to k
    }

    private fun RecordedRequest.path() = requestUrl!!.encodedPath
    private fun RecordedRequest.q(name: String) = requestUrl!!.queryParameter(name)

    private fun assertNoTokenToKari() = kariSeen.forEach { assertNull("token sent to Kari: ${it.path}", it.getHeader("Authorization")) }

    @Test
    fun `a quick answer plays at once, with no search and no CineBase lookup`() = runBlocking {
        kariAnswer = { json(QUICK_ANSWER) }
        val (r, _) = resolver()
        val streams = r.resolve(detail(movie), PlaybackSource.Direct(), null, null)

        assertEquals(listOf("/api/stream"), kariSeen.map { it.path() })
        assertEquals("quick", kariSeen[0].q("startup"))
        assertEquals("movies", kariSeen[0].q("mode"))
        assertEquals("27205", kariSeen[0].q("tmdbId"))
        assertTrue(cineSeen.isEmpty())
        assertNoTokenToKari()

        // Through Kari's proxy first, then its own host with Kari's headers
        assertEquals(2, streams.size)
        val direct = streams[1]
        assertEquals("https://cdn.example/master.m3u8", direct.url)
        assertTrue(direct.isHls)
        assertEquals("KariUA/1.0", direct.userAgent)
        assertEquals(mapOf("Referer" to "https://vidrift.example/"), direct.headers)
        assertEquals("1080p", direct.quality)
        assertEquals("Vidrift", direct.provider)
        assertEquals("en", direct.language)
        val proxied = streams[0]
        assertEquals(kari.url("/api/proxy?u=1").toString(), proxied.url)
        assertTrue(proxied.headers.isEmpty())
        assertEquals("AppUA", proxied.userAgent)
        assertTrue(proxied.isHls)
        assertEquals(listOf(kari.url("/api/subtitle?u=en").toString()), direct.subtitles.map { it.url })
    }

    @Test
    fun `all asks for the full list`() = runBlocking {
        kariAnswer = { json(QUICK_ANSWER) }
        val (r, _) = resolver()
        r.resolve(detail(show), PlaybackSource.Direct(), 2, 5, all = true)
        val req = kariSeen.single()
        assertEquals("full", req.q("startup"))
        assertEquals("1", req.q("all"))
        assertEquals("tv", req.q("mode"))
        assertEquals("2", req.q("season"))
        assertEquals("5", req.q("episode"))
    }

    @Test
    fun `an empty quick answer goes on to search, and another TMDB id is never played`() = runBlocking {
        kariAnswer = { req ->
            when {
                req.path() == "/api/search" -> json(
                    """{"results":[{"id":"wrong","provider":"p1","title":"Inception","year":2010,"tmdbId":999},
                                   {"id":"right","provider":"p2","title":"Inception","year":2010,"tmdbId":27205}]}"""
                )
                req.q("startup") == "quick" -> json("""{"sources":[]}""")
                req.q("mediaId") == "right" -> json("""{"sources":[{"url":"https://cdn.example/right.mp4","type":"mp4","resolver":"p2"}]}""")
                else -> json("""{"sources":[{"url":"https://cdn.example/wrong.mp4","type":"mp4"}]}""")
            }
        }
        val (r, _) = resolver()
        val streams = r.resolve(detail(movie), PlaybackSource.Direct(), null, null)

        assertEquals(listOf("https://cdn.example/right.mp4"), streams.map { it.url })
        assertFalse(streams[0].isHls)
        assertEquals("p2", streams[0].provider)
        assertEquals(listOf("/api/stream", "/api/search", "/api/stream"), kariSeen.map { it.path() })
        val search = kariSeen[1]
        assertEquals("Inception", search.q("q"))
        assertEquals("movies", search.q("mode"))
        val stream = kariSeen[2]
        assertEquals("right", stream.q("id"))
        assertEquals("right", stream.q("mediaId"))
        assertEquals("p2", stream.q("provider"))
        assertEquals("1", stream.q("all"))
        assertEquals("1", stream.q("externalSkip"))
        assertNull(stream.q("season"))
        assertTrue(cineSeen.isEmpty())
        assertNoTokenToKari()
    }

    @Test
    fun `a match without the episode gives no stream, not another episode`() = runBlocking {
        kariAnswer = { req ->
            when {
                req.path() == "/api/search" -> json(
                    """{"results":[{"id":"a","provider":"pa","title":"Breaking Bad","tmdbId":1396},
                                   {"id":"b","provider":"pb","title":"Breaking Bad","year":2008}]}"""
                )
                req.path() == "/api/episodes" && req.q("id") == "a" ->
                    json("""{"episodes":[{"id":"a-1-5","season":1,"episode":5},{"id":"a-2-4","season":2,"episode":4}]}""")
                req.path() == "/api/episodes" -> json("""{"episodes":[{"id":"b-2-5","season":2,"episode":5}]}""")
                req.q("startup") == "quick" -> json("""{"sources":[]}""")
                else -> json("""{"sources":[{"url":"https://cdn.example/${req.q("id")}.m3u8","type":"hls"}]}""")
            }
        }
        val (r, _) = resolver()
        val streams = r.resolve(detail(show), PlaybackSource.Direct(), 2, 5)

        assertEquals(listOf("https://cdn.example/b-2-5.m3u8"), streams.map { it.url })
        val streamCalls = kariSeen.filter { it.path() == "/api/stream" && it.q("startup") == null }
        assertEquals(listOf("b"), streamCalls.map { it.q("mediaId") })
        assertEquals("2", streamCalls[0].q("season"))
        assertEquals("5", streamCalls[0].q("episode"))
        val episodesOfA = kariSeen.first { it.path() == "/api/episodes" }
        assertEquals("a", episodesOfA.q("id"))
        assertEquals("pa", episodesOfA.q("provider"))
        assertEquals("tv", episodesOfA.q("mode"))
        assertEquals("1396", episodesOfA.q("tmdbId"))
    }

    @Test
    fun `anime search by AniList id, with sub or dub, and no language marks`() = runBlocking {
        kariAnswer = { req ->
            when (req.path()) {
                "/api/search" -> json(
                    """{"results":[{"id":"x","provider":"pz","title":"Attack on Titan","anilistId":99},
                                   {"id":"aot","provider":"pz","title":"Shingeki no Kyojin","anilistId":16498}]}"""
                )
                "/api/episodes" -> json("""{"episodes":[{"id":"ep12","episode":12}]}""")
                else -> json("""{"sources":[{"url":"https://cdn.example/aot12.m3u8","type":"hls","language":"en"}]}""")
            }
        }
        val (r, _) = resolver()
        val streams = r.resolve(detail(anime), PlaybackSource.Direct(PlaybackSource.AUDIO_DUB, anime = true), season = 1, episode = 12)

        assertEquals(listOf("/api/search", "/api/episodes", "/api/stream"), kariSeen.map { it.path() })
        assertEquals("anime", kariSeen[0].q("mode"))
        assertEquals("aot", kariSeen[1].q("id"))
        assertEquals("dub", kariSeen[1].q("audio"))
        assertEquals("16498", kariSeen[1].q("anilistId"))
        val stream = kariSeen[2]
        assertEquals("ep12", stream.q("id"))
        assertEquals("aot", stream.q("mediaId"))
        assertEquals("dub", stream.q("audio"))
        assertEquals("12", stream.q("episode"))
        assertEquals("1", stream.q("season"))
        assertNull(stream.q("all"))
        assertEquals("https://cdn.example/aot12.m3u8", streams.single().url)
        assertNull(streams.single().language)
    }

    @Test
    fun `when Kari is down the CineBase server answers, and Kari rests for a while`() = runBlocking {
        val (r, k) = resolver()
        kari.shutdown()
        val streams = r.resolve(detail(movie), PlaybackSource.Direct(), null, null)

        assertEquals(listOf("https://server.example/s.m3u8"), streams.map { it.url })
        assertNull(streams[0].provider)
        assertEquals("/api/v1/streams/media", cineSeen.single().path())
        assertEquals("Bearer tok", cineSeen.single().getHeader("Authorization"))
        assertTrue(k.isCoolingDown)
    }

    @Test
    fun `when Kari has nothing the server answers, and the all-servers retry does not search Kari again`() = runBlocking {
        kariAnswer = { req ->
            if (req.path() == "/api/search") json("""{"results":[]}""") else json("""{"sources":[]}""")
        }
        val (r, _) = resolver()
        val first = r.resolve(detail(movie), PlaybackSource.Direct(), null, null)
        assertEquals(listOf("https://server.example/s.m3u8"), first.map { it.url })
        assertEquals(listOf("/api/stream", "/api/search"), kariSeen.map { it.path() })

        kariSeen.clear()
        r.resolve(detail(movie), PlaybackSource.Direct(), null, null, all = true)
        assertEquals(listOf("full"), kariSeen.map { it.q("startup") })
        assertEquals("1", cineSeen.last().q("all"))
    }

    @Test
    fun `a stream error at Kari is not the end, search goes on, and a failing search falls back`() = runBlocking {
        kariAnswer = { req -> if (req.path() == "/api/search") json("""{"error":"down"}""", 503) else json("""{"error":"x"}""", 500) }
        val (r, k) = resolver()
        val streams = r.resolve(detail(movie), PlaybackSource.Direct(), null, null)
        assertEquals(listOf("/api/stream", "/api/search"), kariSeen.map { it.path() })
        assertEquals(listOf("https://server.example/s.m3u8"), streams.map { it.url })
        assertTrue(k.isCoolingDown)

        // While it rests, Kari isn't asked at all
        kariSeen.clear()
        r.resolve(detail(movie), PlaybackSource.Direct(), null, null)
        assertTrue(kariSeen.isEmpty())
    }

    @Test
    fun `without Kari the server path is unchanged`() = runBlocking {
        val (r, _) = resolver(withKari = false)
        val streams = r.resolve(detail(movie), PlaybackSource.Direct(), null, null)
        assertEquals(listOf("https://server.example/s.m3u8"), streams.map { it.url })
        assertTrue(kariSeen.isEmpty())
    }

    // ------------------------------------------------------------ mapping

    @Test
    fun `Vidora goes last and each source is tried through Kari's proxy first`() {
        val answer = KariStreamResponse(
            sources = listOf(
                KariSource(url = "https://v.example/v.m3u8", proxyUrl = "https://kari.example/p?v", type = "hls", resolver = "vidora"),
                KariSource(url = "https://o.example/o.m3u8", proxyUrl = "https://kari.example/p?o", type = "hls", resolver = "other"),
            ),
        )
        assertEquals(
            listOf("https://kari.example/p?o", "https://o.example/o.m3u8", "https://kari.example/p?v", "https://v.example/v.m3u8"),
            kariCandidates(answer, "AppUA", anime = false).map { it.url },
        )
    }

    @Test
    fun `Kari sources become candidates the website's way`() {
        val answer = KariStreamResponse(
            sources = listOf(
                KariSource(url = "https://cdn.example/a.mpd", type = "dash"),
                KariSource(url = "https://cdn.example/b.mpd?x=1", proxyUrl = "https://kari.example/p?b"),
                KariSource(url = "https://cdn.example/page.html", type = "embed"),
                KariSource(
                    url = "https://cdn.example/c.m3u8",
                    height = 720,
                    headers = mapOf(
                        "Host" to "evil.example", "Content-Length" to "1", "Connection" to "close",
                        "Origin" to "https://vidrift.example", "X-Bad" to "a\r\nInjected: 1", "Bad Name" to "x",
                        "user-agent" to "KariUA", "Accept-Encoding" to "gzip",
                    ),
                    subtitles = listOf(
                        KariSubtitle(url = "https://subs.example/en.vtt", label = "English"),
                        KariSubtitle(url = "https://subs.example/thumbnails.vtt", label = "Thumbnails"),
                    ),
                ),
                KariSource(proxyUrl = "https://kari.example/p?d", type = "hls", quality = "4K", resolver = "movysx"),
            ),
            subtitles = listOf(
                KariSubtitle(url = "https://subs.example/en.vtt", proxyUrl = "https://kari.example/sub?en", label = "English", lang = "en"),
                KariSubtitle(url = "https://subs.example/fr.vtt", lang = "fr"),
                KariSubtitle(url = "/relative.vtt", label = "Relative"),
            ),
        )
        val streams = kariCandidates(answer, "AppUA", anime = false)

        assertEquals(listOf("https://cdn.example/c.m3u8", "https://kari.example/p?d"), streams.map { it.url })
        val c = streams[0]
        assertEquals(mapOf("Origin" to "https://vidrift.example"), c.headers)
        assertEquals("KariUA", c.userAgent)
        assertEquals("720p", c.quality)
        assertNull(c.provider)
        val d = streams[1]
        assertEquals("4K", d.quality)
        assertEquals("movysx", d.provider)
        assertEquals("AppUA", d.userAgent)

        // Each file once, through Kari when it can; previews and relative ones out; English is default
        val subs = c.subtitles
        assertEquals(listOf("https://kari.example/sub?en", "https://subs.example/fr.vtt"), subs.map { it.url })
        assertEquals(listOf(true, false), subs.map { it.isDefault })
        assertEquals(listOf("en", "fr"), subs.map { it.code })
        assertEquals(listOf("English", "fr"), subs.map { it.label })
    }
}

private const val QUICK_ANSWER = """
{"sources":[{"url":"https://cdn.example/master.m3u8","proxyUrl":"/api/proxy?u=1","type":"hls","height":1080,
  "headers":{"Referer":"https://vidrift.example/","User-Agent":"KariUA/1.0","Host":"cdn.example"},
  "resolver":"vidrift","resolverDisplayName":"Vidrift","language":"en","audioLabel":"English"}],
 "subtitles":[{"url":"https://subs.example/en.vtt","proxyUrl":"/api/subtitle?u=en","label":"English"}],
 "startupSnapshot":true}
"""

private const val SERVER_STREAMS = """{"sources":[{"url":"https://server.example/s.m3u8","isM3U8":true}],"subtitles":[]}"""
