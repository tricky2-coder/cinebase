package com.cinebase.core.network

import kotlinx.coroutines.runBlocking
import okhttp3.mockwebserver.MockResponse
import okhttp3.mockwebserver.MockWebServer
import org.junit.After
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Assert.fail
import org.junit.Before
import org.junit.Test
import java.util.concurrent.TimeUnit

class KariApiTest {
    private lateinit var cine: MockWebServer
    private lateinit var kari: MockWebServer

    @Before fun setUp() {
        cine = MockWebServer().apply { start() }
        kari = MockWebServer().apply { start() }
    }

    @After fun tearDown() {
        cine.shutdown()
        kari.shutdown()
    }

    private fun json(body: String, code: Int = 200) =
        MockResponse().setResponseCode(code).setHeader("Content-Type", "application/json").setBody(body)

    private fun apiClient() = ApiClient(cine.url("/").toString(), InMemoryTokenStorage("tok", "ref"))

    private fun kariApi(clock: () -> Long = System::currentTimeMillis, configured: String? = kari.url("/").toString()) =
        KariApi(apiClient(), configuredUrl = configured, clock = clock)

    // ------------------------------------------------------------ parsing

    @Test
    fun `quick stream sends the website's query and reads Kari's answer leniently`() = runBlocking {
        kari.enqueue(
            json(
                """
                {"sources":[
                  null,
                  {"url":"https://cdn.example/master.m3u8","proxyUrl":"/api/proxy?u=1","type":"hls","quality":1080,
                   "height":"1080","headers":{"Referer":"https://vidrift.example/","X-Num":5,"X-Obj":{"a":1}},
                   "subtitles":{"not":"a list"},"resolver":"vidrift","resolverDisplayName":"Vidrift",
                   "preferredAudio":"en","language":"en","audioLabel":"English","audio":{"languages":["en"]}},
                  {"url":"https://cdn.example/b.mp4","proxyUrl":"api/proxy?u=2","type":"mp4","height":720,
                   "headers":"nope","subtitles":[{"url":"https://subs.example/es.vtt","label":"Spanish","default":"1"}]},
                  {"proxyUrl":"https://elsewhere.example/p?u=3","type":"hls","unknownKey":true}
                 ],
                 "subtitles":[{"url":"https://subs.example/en.vtt","proxyUrl":"/api/subtitle?u=en","lang":"en","default":1},
                              7],
                 "skipTimes":[{"start":1,"end":2}],"startupSnapshot":{"ok":true}}
                """.trimIndent()
            )
        )
        val answer = kariApi().quickStream("1396", KariApi.MODE_TV, season = 2, episode = 5)

        val req = kari.takeRequest()
        val url = req.requestUrl!!
        assertEquals("/api/stream", url.encodedPath)
        assertEquals("1396", url.queryParameter("id"))
        assertEquals("1396", url.queryParameter("mediaId"))
        assertEquals("1396", url.queryParameter("tmdbId"))
        assertEquals("vidrift", url.queryParameter("provider"))
        assertEquals("tv", url.queryParameter("mode"))
        assertEquals("quick", url.queryParameter("startup"))
        assertEquals("2", url.queryParameter("season"))
        assertEquals("5", url.queryParameter("episode"))
        assertEquals("1", url.queryParameter("externalSkip"))
        assertNull(url.queryParameter("all"))
        assertNull(req.getHeader("Authorization"))
        assertNull(req.getHeader("Cookie"))

        val base = kari.url("/").toString().trimEnd('/')
        assertEquals(3, answer.sources.size) // the null entry is left out, not the whole answer
        val first = answer.sources[0]
        assertEquals("https://cdn.example/master.m3u8", first.url)
        assertEquals("$base/api/proxy?u=1", first.proxyUrl)
        assertEquals("1080", first.quality)
        assertEquals(1080, first.height)
        assertEquals(mapOf("Referer" to "https://vidrift.example/"), first.headers)
        assertTrue(first.subtitles.isEmpty())
        assertEquals("Vidrift", first.resolverDisplayName)
        assertEquals("en", first.preferredAudio)
        assertEquals("$base/api/proxy?u=2", answer.sources[1].proxyUrl)
        assertTrue(answer.sources[1].headers.isEmpty())
        assertTrue(answer.sources[1].subtitles.single().default)
        assertEquals("https://elsewhere.example/p?u=3", answer.sources[2].proxyUrl)
        val sub = answer.subtitles.single()
        assertEquals("$base/api/subtitle?u=en", sub.proxyUrl)
        assertEquals("https://subs.example/en.vtt", sub.url)
        assertTrue(sub.default)
    }

    @Test
    fun `full stream asks for everything, and a Kari base with a path keeps it`() = runBlocking {
        kari.enqueue(json("""{"sources":[{"url":"https://cdn.example/a.m3u8","proxyUrl":"/api/proxy?u=1","type":"hls"}]}"""))
        val api = kariApi(configured = kari.url("/kari/").toString())
        val answer = api.fullStream("27205", KariApi.MODE_MOVIES)

        val url = kari.takeRequest().requestUrl!!
        assertEquals("/kari/api/stream", url.encodedPath)
        assertEquals("full", url.queryParameter("startup"))
        assertEquals("1", url.queryParameter("all"))
        assertEquals("movies", url.queryParameter("mode"))
        assertNull(url.queryParameter("season"))
        assertNull(url.queryParameter("episode"))
        assertEquals(kari.url("/kari/api/proxy?u=1").toString(), answer.sources.single().proxyUrl)
    }

    @Test
    fun `search, episodes and stream send what the website sends`() = runBlocking {
        kari.enqueue(json("""{"results":[{"id":42,"provider":"movysx","title":"Breaking Bad","year":2008,"tmdbId":"1396"},"junk"]}"""))
        kari.enqueue(json("""{"episodes":[{"id":"e1","season":"1","episode":1},{"id":7,"season":2,"episode":"5"}]}"""))
        kari.enqueue(json("""{"sources":[]}"""))
        val api = kariApi()

        val results = api.search("Breaking Bad", KariApi.MODE_TV)
        assertEquals(KariSearchResult(id = "42", provider = "movysx", title = "Breaking Bad", year = "2008", tmdbId = "1396"), results.single())
        val search = kari.takeRequest().requestUrl!!
        assertEquals("/api/search", search.encodedPath)
        assertEquals("Breaking Bad", search.queryParameter("q"))
        assertEquals("tv", search.queryParameter("mode"))

        val episodes = api.episodes("42", "movysx", KariApi.MODE_TV, "Breaking Bad", "1396", null)
        assertEquals(KariEpisode(id = "7", season = "2", episode = "5"), episodes[1])
        val ep = kari.takeRequest().requestUrl!!
        assertEquals("/api/episodes", ep.encodedPath)
        assertEquals("42", ep.queryParameter("id"))
        assertEquals("movysx", ep.queryParameter("provider"))
        assertEquals("1396", ep.queryParameter("tmdbId"))
        assertNull(ep.queryParameter("anilistId"))
        assertNull(ep.queryParameter("audio"))

        api.stream("7", "42", "movysx", KariApi.MODE_TV, "Breaking Bad", season = 2, episode = 5, tmdbId = "1396", all = true)
        val st = kari.takeRequest().requestUrl!!
        assertEquals("7", st.queryParameter("id"))
        assertEquals("42", st.queryParameter("mediaId"))
        assertEquals("2", st.queryParameter("season"))
        assertEquals("5", st.queryParameter("episode"))
        assertEquals("1", st.queryParameter("all"))
        assertEquals("1", st.queryParameter("externalSkip"))
        assertNull(st.queryParameter("startup"))
    }

    @Test
    fun `no Authorization reaches Kari even through the token-adding client on the CineBase host`() = runBlocking {
        // Worst case: Kari configured on the CineBase host itself and given the media client (which adds the token there)
        val client = apiClient()
        cine.enqueue(json("""{"sources":[]}"""))
        val api = KariApi(client, configuredUrl = cine.url("/").toString(), httpClient = client.mediaHttpClient)
        api.quickStream("27205", KariApi.MODE_MOVIES)
        val req = cine.takeRequest()
        assertEquals("/api/stream", req.requestUrl!!.encodedPath)
        assertNull(req.getHeader("Authorization"))
    }

    // ------------------------------------------------------------ errors and cool-down

    @Test
    fun `a stream that fails is not Kari being down, a failing search is`() = runBlocking {
        val api = kariApi()
        kari.enqueue(json("""{"error":"no source token=abc.def"}""", code = 502))
        try {
            api.quickStream("27205", KariApi.MODE_MOVIES)
            fail("expected KariException")
        } catch (e: KariException) {
            assertEquals(502, e.status)
            assertFalse(e.down)
            assertTrue(e.message!!.contains("token=..."))
            assertFalse(e.message!!.contains("abc.def"))
        }
        assertFalse(api.isCoolingDown)

        kari.enqueue(json("""{"error":"boom"}""", code = 503))
        try {
            api.search("Inception", KariApi.MODE_MOVIES)
            fail("expected KariException")
        } catch (e: KariException) {
            assertTrue(e.down)
        }
        assertTrue(api.isCoolingDown)
        assertEquals("/api/stream", kari.takeRequest().requestUrl!!.encodedPath)
        assertEquals("/api/search", kari.takeRequest().requestUrl!!.encodedPath)

        // An answer to the warm-up ends the cool-down
        kari.enqueue(json("""{"status":"ok"}"""))
        api.warmUp()
        assertEquals("/api/health", kari.takeRequest(5, TimeUnit.SECONDS)!!.requestUrl!!.encodedPath)
        val until = System.currentTimeMillis() + 5_000
        while (api.isCoolingDown && System.currentTimeMillis() < until) Thread.sleep(20)
        assertFalse(api.isCoolingDown)
        // ...and is not repeated within 5 minutes
        api.warmUp()
        assertNull(kari.takeRequest(300, TimeUnit.MILLISECONDS))
    }

    @Test
    fun `no answer at all is Kari being down`() = runBlocking {
        val api = kariApi()
        kari.shutdown()
        try {
            api.search("Inception", KariApi.MODE_MOVIES)
            fail("expected KariException")
        } catch (e: KariException) {
            assertTrue(e.down)
        }
        assertTrue(api.isCoolingDown)
    }

    @Test
    fun `an answer that is not JSON counts as down`() = runBlocking {
        val api = kariApi()
        kari.enqueue(MockResponse().setBody("<html>waking up</html>"))
        try {
            api.quickStream("27205", KariApi.MODE_MOVIES)
            fail("expected KariException")
        } catch (e: KariException) {
            assertTrue(e.down)
        }
    }

    // ------------------------------------------------------------ where Kari is

    @Test
    fun `the server is asked once, with our token, and the address kept`() = runBlocking {
        cine.enqueue(json("""{"url":"https://kari.example/"}"""))
        val api = kariApi(configured = "  ")
        assertEquals("https://kari.example/", api.baseUrl().toString())
        assertEquals("https://kari.example/", api.baseUrl().toString())
        assertEquals(1, cine.requestCount)
        val req = cine.takeRequest()
        assertEquals("/api/v1/kari", req.requestUrl!!.encodedPath)
        assertEquals("Bearer tok", req.getHeader("Authorization"))
    }

    @Test
    fun `no Kari is remembered for 10 minutes`() = runBlocking {
        var now = 1_000_000L
        cine.enqueue(json("""{"url":null}"""))
        val api = kariApi(clock = { now }, configured = null)
        assertNull(api.baseUrl())
        now += 9 * 60 * 1000L
        assertNull(api.baseUrl())
        assertEquals(1, cine.requestCount)

        now += 2 * 60 * 1000L
        cine.enqueue(json("""{"url":"https://kari.example"}"""))
        assertEquals("kari.example", api.baseUrl()?.host)
        assertEquals(2, cine.requestCount)
    }

    @Test
    fun `a failed question is asked again next time, an old server without the route is not`() = runBlocking {
        var now = 1_000_000L
        val api = kariApi(clock = { now }, configured = "")
        cine.enqueue(json("""{"error":"server_error"}""", code = 500))
        assertNull(api.baseUrl())
        cine.enqueue(json("""{"url":"https://kari.example"}"""))
        assertEquals("kari.example", api.baseUrl()?.host)
        assertEquals(2, cine.requestCount)

        val old = kariApi(clock = { now }, configured = "")
        cine.enqueue(json("""{"error":"not_found"}""", code = 404))
        assertNull(old.baseUrl())
        assertNull(old.baseUrl())
        assertEquals(3, cine.requestCount)
        now += 11 * 60 * 1000L
        cine.enqueue(json("""{"url":"not a url"}"""))
        assertNull(old.baseUrl())
        assertEquals(4, cine.requestCount)
    }

    @Test
    fun `a configured address wins and the server is never asked`() = runBlocking {
        val api = kariApi(configured = "https://kari.example/base/")
        assertEquals("https://kari.example/base", api.baseUrl().toString())
        assertEquals(0, cine.requestCount)
    }

    @Test
    fun `proxy addresses are made absolute like the website does`() {
        val base = KariApi.parseBaseUrl("https://kari.example/base/")!!
        assertEquals("https://kari.example/base/api/proxy?u=1", KariApi.absolutize("/api/proxy?u=1", base))
        assertEquals("https://kari.example/base/api/proxy?u=1", KariApi.absolutize("api/proxy?u=1", base))
        assertEquals("http://other.example/x", KariApi.absolutize("http://other.example/x", base))
        assertNull(KariApi.absolutize("  ", base))
        val root = KariApi.parseBaseUrl("https://kari.example")!!
        assertEquals("https://kari.example/api/proxy?u=1", KariApi.absolutize("/api/proxy?u=1", root))
        assertNull(KariApi.parseBaseUrl("ftp://kari.example"))
        assertNull(KariApi.parseBaseUrl(null))
    }

    // ------------------------------------------------------------ matching (kariMatches in player.js)

    private fun r(id: String?, title: String?, year: String? = null, tmdbId: String? = null, anilistId: String? = null, provider: String? = "p") =
        KariSearchResult(id = id, provider = provider, title = title, year = year, tmdbId = tmdbId, anilistId = anilistId)

    @Test
    fun `a different TMDB id never plays, the same one goes first`() {
        val other = r("1", "Inception", "2010", tmdbId = "999")
        val same = r("2", "Inception (Film)", tmdbId = "27205")
        val byTitle = r("3", "Inception", "2010")
        assertEquals(listOf(same, byTitle), KariApi.matches(listOf(other, byTitle, same), "27205", null, "Inception", "2010"))
        assertTrue(KariApi.matches(listOf(other), "27205", null, "Inception", "2010").isEmpty())
    }

    @Test
    fun `the same title and year beat the same title in another year, other titles drop out`() {
        val otherYear = r("1", "Dune", "1984")
        val exact = r("2", "Dune", "2021")
        val otherTitle = r("3", "Dune: Part Two", "2024")
        assertEquals(listOf(exact, otherYear), KariApi.matches(listOf(otherYear, otherTitle, exact), null, null, "Dune", "2021"))
    }

    @Test
    fun `titles are compared without accents, case or punctuation, and an unknown year is no obstacle`() {
        val a = r("1", "Amélie")
        val b = r("2", "spider man no way home", "2021")
        assertEquals(listOf(a), KariApi.matches(listOf(a), null, null, "Amelie", "2001"))
        assertEquals(listOf(b), KariApi.matches(listOf(b), "", null, "Spider-Man: No Way Home", null))
        assertEquals("amelie", KariApi.plainTitle("Amélie!"))
    }

    @Test
    fun `without any match only the top-rated result is tried, and results without id or provider never`() {
        val first = r("1", "Something else")
        val second = r("2", "Another")
        assertEquals(listOf(first), KariApi.matches(listOf(r(null, "X"), r("9", "X", provider = null), first, second), null, null, "Wanted", null))
        assertTrue(KariApi.matches(emptyList(), null, null, "Wanted", null).isEmpty())
    }

    @Test
    fun `anime are matched by AniList id first`() {
        val wrong = r("1", "Attack on Titan", anilistId = "20")
        val right = r("2", "Shingeki no Kyojin", anilistId = "16498", tmdbId = "1429")
        val noAnilist = r("3", "AoT", tmdbId = "1429")
        // Equal scores keep Kari's order (a stable sort, as in JavaScript)
        assertEquals(listOf(right, noAnilist), KariApi.matches(listOf(wrong, right, noAnilist), "1429", "16498", "Attack on Titan", "2013"))
        assertEquals(listOf(noAnilist, right), KariApi.matches(listOf(noAnilist, wrong, right), "1429", "16498", "Attack on Titan", "2013"))
    }

    @Test
    fun `the episode asked for or none, never another one`() {
        val list = listOf(
            KariEpisode(id = "a", season = "1", episode = "5"),
            KariEpisode(id = null, season = "2", episode = "4"),
            KariEpisode(id = "c", season = "2", episode = "5"),
            KariEpisode(id = "d", season = "2", episode = "4"),
            KariEpisode(id = "e", episode = "9"),
        )
        assertEquals("c", KariApi.pickEpisode(list, season = 2, episode = 5, anime = false)?.id)
        assertNull(KariApi.pickEpisode(list, season = 3, episode = 1, anime = false))
        // The first one that fits decides, as on the website: no id there means no stream
        assertNull(KariApi.pickEpisode(list, season = 2, episode = 4, anime = false))
        // No season on Kari's side fits any season; anime ignore seasons
        assertEquals("e", KariApi.pickEpisode(list, season = 4, episode = 9, anime = false)?.id)
        assertEquals("a", KariApi.pickEpisode(list, season = 1, episode = 5, anime = true)?.id)
    }
}
