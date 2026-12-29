package com.cinebase.core.player

import com.cinebase.core.data.PreferredServer
import com.cinebase.core.model.CineJson
import com.cinebase.core.model.PlayerOption
import com.cinebase.core.model.StreamSource
import com.cinebase.core.model.TitleDetail
import okhttp3.HttpUrl.Companion.toHttpUrl
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Test

class PlayerLogicTest {

    private fun detail(json: String) = CineJson.decodeFromString<TitleDetail>(json)

    private val vidyTv = PlayerOption(
        key = "www.vidy.st", label = "Vidy", kind = "embed", id = "1396",
        urlTemplate = "https://www.vidy.st/tv/1396/{s}/{e}?color=F5B301&autoplay=true&nextEpisode=true&episodeSelector=true&autoplayNextEpisode=true&progress=0",
        startParam = "progress",
    )
    private val pstreamTv = PlayerOption(
        key = "embed.pstream.cfd", label = "Server 1", kind = "embed", id = "1396",
        urlTemplate = "https://embed.pstream.cfd/tv/1396/{s}/{e}?autoplay=1&autonext=1&episodes=1",
        startParam = "t",
    )

    // ------------------------------------------------------------ EmbedUrls

    @Test
    fun `embed url fills season, episode and resume position`() {
        val url = EmbedUrls.build(vidyTv, season = 2, episode = 5, startSeconds = 754, forWebView = false)!!.toHttpUrl()
        assertEquals(listOf("tv", "1396", "2", "5"), url.pathSegments)
        assertEquals("754", url.queryParameter("progress"))
        assertEquals("true", url.queryParameter("autoplayNextEpisode"))
    }

    @Test
    fun `web view urls turn off the embed's own auto-next`() {
        val vidy = EmbedUrls.build(vidyTv, 1, 1, 0, forWebView = true)!!.toHttpUrl()
        assertEquals("false", vidy.queryParameter("autoplayNextEpisode"))
        assertEquals("false", vidy.queryParameter("nextEpisode"))
        assertEquals("0", vidy.queryParameter("progress")) // no resume: template value kept
        val pstream = EmbedUrls.build(pstreamTv, 1, 1, 30, forWebView = true)!!.toHttpUrl()
        assertEquals("0", pstream.queryParameter("autonext"))
        assertEquals("30", pstream.queryParameter("t"))
    }

    @Test
    fun `vidy anime gets the progress parameter even without a startParam`() {
        val anime = PlayerOption("www.vidy.st", "Vidy", "embed", "16498", "https://www.vidy.st/anime/16498/{e}?autoplay=true&progress=0", null)
        val url = EmbedUrls.build(anime, season = 1, episode = 7, startSeconds = 90, forWebView = false)!!.toHttpUrl()
        assertEquals(listOf("anime", "16498", "7"), url.pathSegments)
        assertEquals("90", url.queryParameter("progress"))
    }

    @Test
    fun `unusable template gives null`() {
        assertNull(EmbedUrls.build(vidyTv.copy(urlTemplate = null), 1, 1, 0, false))
        assertNull(EmbedUrls.build(vidyTv.copy(urlTemplate = "not a url"), 1, 1, 0, false))
    }

    // ------------------------------------------------------------ EpisodeNavigator

    private val series = detail(
        """{"item":{"id":1396,"tmdb_id":1396,"title":"BB","type":"Series"},
            "seasons":[{"n":1,"name":"Season 1","episodes":7},{"n":2,"name":"Season 2","episodes":13}]}"""
    )

    @Test
    fun `next episode within a season, across seasons, and at the end`() {
        assertEquals(EpisodeRef(1, 4), EpisodeNavigator.next(series, 1, 3))
        assertEquals(EpisodeRef(2, 1), EpisodeNavigator.next(series, 1, 7))
        assertNull(EpisodeNavigator.next(series, 2, 13))
        assertNull(EpisodeNavigator.next(series, 9, 1)) // unknown season
    }

    @Test
    fun `anime next episode uses absolute numbers and 100-episode tabs`() {
        val anime = detail(
            """{"item":{"id":21,"anilist_id":21,"title":"OP","type":"Series","episode_count":150},
                "seasons":[{"n":1,"name":"1-100","episodes":100,"start":1},{"n":2,"name":"101-150","episodes":50,"start":101}]}"""
        )
        assertEquals(EpisodeRef(1, 100), EpisodeNavigator.next(anime, 1, 99))
        assertEquals(EpisodeRef(2, 101), EpisodeNavigator.next(anime, 1, 100))
        assertNull(EpisodeNavigator.next(anime, 2, 150))
        assertEquals("Episode 101", EpisodeNavigator.label(anime, 2, 101))
    }

    @Test
    fun `movies have no next episode`() {
        val movie = detail("""{"item":{"id":27205,"tmdb_id":27205,"title":"Inception","type":"Movie"}}""")
        assertNull(EpisodeNavigator.next(movie, null, null))
        assertNull(EpisodeNavigator.label(movie, null, null))
        assertEquals("S1 E4", EpisodeNavigator.label(series, 1, 4))
    }

    // ------------------------------------------------------------ PlaybackSources

    private val withServers = detail(
        """{"item":{"id":1396,"tmdb_id":1396,"title":"BB","type":"Series"},"seasons":[{"n":1,"episodes":7}],
            "playerOptions":[
              {"key":"www.vidy.st","label":"Vidy","kind":"embed","id":"1396","urlTemplate":"https://www.vidy.st/tv/1396/{s}/{e}"},
              {"key":"embed.pstream.cfd","label":"Server 1","kind":"embed","id":"1396","urlTemplate":"https://embed.pstream.cfd/tv/1396/{s}/{e}"},
              {"key":"direct","label":"Direct (Auto)","kind":"direct","id":"1396"},
              {"key":"vidrock.net","label":"Server 2","kind":"embed","id":"1396","urlTemplate":"https://vidrock.net/tv/1396/{s}/{e}"}
            ]}"""
    )

    @Test
    fun `sources keep the website order with the preferred server first`() {
        assertEquals(listOf("embed:www.vidy.st", "embed:embed.pstream.cfd", "direct:sub", "embed:vidrock.net"),
            PlaybackSources.forTitle(withServers, PreferredServer.VIDY).map { it.id })
        assertEquals(listOf("direct:sub", "embed:www.vidy.st", "embed:embed.pstream.cfd", "embed:vidrock.net"),
            PlaybackSources.forTitle(withServers, PreferredServer.DIRECT).map { it.id })
        assertEquals("embed:embed.pstream.cfd", PlaybackSources.forTitle(withServers, PreferredServer.SERVER_1).first().id)
    }

    @Test
    fun `anime offers sub and dub direct sources`() {
        val anime = detail(
            """{"item":{"id":21,"anilist_id":21,"title":"OP","type":"Series"},"seasons":[{"n":1,"episodes":100,"start":1}],
                "playerOptions":[{"key":"www.vidy.st","label":"Vidy","kind":"embed","urlTemplate":"https://www.vidy.st/anime/21/{e}"},
                                 {"key":"direct","label":"Direct (Auto)","kind":"direct","id":"21"}]}"""
        )
        val labels = PlaybackSources.forTitle(anime, PreferredServer.VIDY).map { it.label }
        assertEquals(listOf("Vidy", "Direct · Sub", "Direct · Dub"), labels)
    }

    @Test
    fun `direct is dropped when the title has no TMDB id`() {
        val noTmdb = detail(
            """{"item":{"id":5,"title":"Local","type":"Movie"},
                "playerOptions":[{"key":"direct","label":"Direct (Auto)","kind":"direct"}]}"""
        )
        assertTrue(PlaybackSources.forTitle(noTmdb, PreferredServer.DIRECT).isEmpty())
    }

    // ------------------------------------------------------------ sniff rules / ad blocklist / UA

    @Test
    fun `sniffer recognises streams and ignores ads`() {
        assertTrue(SniffRules.isMedia("https://cdn.example.net/hls/abc/master.m3u8?token=1"))
        assertTrue(SniffRules.isMedia("https://cdn.example.net/hls/abc.m3u8/index"))
        assertTrue(SniffRules.isMedia("https://cdn.example.net/files/movie.MP4"))
        assertFalse(SniffRules.isMedia("https://cdn.example.net/ads/preroll.m3u8"))
        assertFalse(SniffRules.isMedia("https://securepubads.g.doubleclick.net/x.mp4"))
        assertFalse(SniffRules.isMedia("https://cdn.example.net/player.js"))
        assertFalse(SniffRules.isMedia("https://cdn.example.net/watch?file=a.m3u8")) // query, not path
        assertTrue(SniffRules.isHls("https://x.example/a.m3u8"))
        assertFalse(SniffRules.isHls("https://x.example/a.mp4"))
        assertTrue(SniffRules.isSubtitle("https://x.example/subs/en.vtt"))
    }

    @Test
    fun `ad blocklist matches parent domains only`() {
        assertTrue(AdBlocklist.isBlocked("a.b.doubleclick.net"))
        assertTrue(AdBlocklist.isBlocked("POPADS.NET"))
        assertFalse(AdBlocklist.isBlocked("notdoubleclick.net"))
        assertFalse(AdBlocklist.isBlocked("www.vidy.st"))
        assertFalse(AdBlocklist.isBlocked(null))
    }

    @Test
    fun `browser user agent hides the WebView markers`() {
        val wv = "Mozilla/5.0 (Linux; Android 11; AFTKA Build/RS8101; wv) AppleWebKit/537.36 (KHTML, like Gecko) Version/4.0 Chrome/130.0.0.0 Mobile Safari/537.36"
        assertEquals(
            "Mozilla/5.0 (Linux; Android 11; AFTKA Build/RS8101) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/130.0.0.0 Mobile Safari/537.36",
            UserAgents.browser(wv),
        )
    }

    // ------------------------------------------------------------ parity upgrades

    @Test
    fun `vidy apex is normalized and p-stream anime accepts audio parameter`() {
        val apexVidy = PlayerOption(
            key = "vidy.st", label = "Vidy", kind = "embed", id = "16498",
            urlTemplate = "https://vidy.st/anime/16498/{e}?autoplay=true&autoplayNextEpisode=true&progress=0",
            startParam = null,
        )
        val builtVidy = EmbedUrls.build(apexVidy, season = 1, episode = 3, startSeconds = 120, forWebView = true, audio = "en")!!.toHttpUrl()
        assertEquals("www.vidy.st", builtVidy.host)
        assertEquals("120", builtVidy.queryParameter("progress"))
        assertEquals("false", builtVidy.queryParameter("autoplayNextEpisode"))
        assertNull(builtVidy.queryParameter("audio"))

        val pstreamAnime = PlayerOption(
            key = "embed.pstream.cfd", label = "Server 1", kind = "embed", id = "16498",
            urlTemplate = "https://embed.pstream.cfd/anime/16498/{e}?autoplay=1&autonext=1",
            startParam = "t",
        )
        val dubUrl = EmbedUrls.build(pstreamAnime, season = 1, episode = 5, startSeconds = 45, forWebView = true, audio = "en")!!.toHttpUrl()
        assertEquals("en", dubUrl.queryParameter("audio"))
        assertEquals("0", dubUrl.queryParameter("autonext"))
        assertEquals("45", dubUrl.queryParameter("t"))
        val subUrl = EmbedUrls.build(pstreamAnime, season = 1, episode = 5, startSeconds = 0, forWebView = false, audio = "ja")!!.toHttpUrl()
        assertEquals("ja", subUrl.queryParameter("audio"))
    }

    @Test
    fun `imdb-only titles keep direct and all mirrors remain selectable via preferredServerKey`() {
        val imdbOnly = detail(
            """{"item":{"id":1,"imdb_id":"tt0133093","title":"The Matrix","type":"Movie"},
                "playerOptions":[
                  {"key":"www.vidy.st","label":"Vidy","kind":"embed","id":"tt0133093","urlTemplate":"https://www.vidy.st/movie/603"},
                  {"key":"embed.pstream.cfd","label":"Server 1","kind":"embed","id":"tt0133093","urlTemplate":"https://embed.pstream.cfd/movie/603"},
                  {"key":"direct","label":"Direct (Auto)","kind":"direct","id":"tt0133093"},
                  {"key":"vidrock.net","label":"Server 2","kind":"embed","id":"603","urlTemplate":"https://vidrock.net/movie/603"},
                  {"key":"vidsrc.me","label":"Server 3","kind":"embed","id":"603","urlTemplate":"https://vidsrc.me/embed/movie?tmdb=603"},
                  {"key":"vidlink.pro","label":"Server 4","kind":"embed","id":"603","urlTemplate":"https://vidlink.pro/movie/603"},
                  {"key":"vidfast.pro","label":"Server 5","kind":"embed","id":"603","urlTemplate":"https://vidfast.pro/movie/603"},
                  {"key":"vidnest.fun","label":"Server 6","kind":"embed","id":"603","urlTemplate":"https://vidnest.fun/movie/603"},
                  {"key":"vidsrc.pm","label":"Server 7","kind":"embed","id":"tt0133093","urlTemplate":"https://vidsrc.pm/embed/movie/tt0133093"},
                  {"key":"vidsrc.cc","label":"Server 8","kind":"embed","id":"tt0133093","urlTemplate":"https://vidsrc.cc/v2/embed/movie/tt0133093"},
                  {"key":"www.2embed.cc","label":"Server 9","kind":"embed","id":"603","urlTemplate":"https://www.2embed.cc/embed/603"}
                ]}"""
        )
        val all = PlaybackSources.forTitle(imdbOnly, "direct")
        assertEquals(11, all.size)
        assertEquals("direct:sub", all.first().id)
        assertEquals("embed:vidrock.net", PlaybackSources.forTitle(imdbOnly, "vidrock.net").first().id)
        assertEquals("embed:www.2embed.cc", PlaybackSources.forTitle(imdbOnly, "2embed.cc").first().id)
        assertEquals("embed:www.vidy.st", PlaybackSources.forTitle(imdbOnly, "vidy.st").first().id)
        assertEquals("embed:embed.pstream.cfd", PlaybackSources.forTitle(imdbOnly, "SERVER_1").first().id)
    }

    @Test
    fun `isVidyHost handles apex, www, subdomains, and rejects lookalikes`() {
        assertTrue(PlaybackSources.isVidyHost("www.vidy.st"))
        assertTrue(PlaybackSources.isVidyHost("vidy.st"))
        assertTrue(PlaybackSources.isVidyHost("WWW.VIDY.ST."))
        assertTrue(PlaybackSources.isVidyHost("cdn.vidy.st"))
        assertFalse(PlaybackSources.isVidyHost("notvidy.st"))
        assertFalse(PlaybackSources.isVidyHost("vidy.st.evil.example"))
        assertFalse(PlaybackSources.isVidyHost(null))
    }

    @Test
    fun `preferred server enum stays compatible with legacy names and host keys`() {
        assertEquals(PreferredServer.VIDY, PreferredServer.fromStored("VIDY"))
        assertEquals(PreferredServer.SERVER_1, PreferredServer.fromStored("embed.pstream.cfd"))
        assertEquals(PreferredServer.VIDY, PreferredServer.fromStored("vidy.st"))
        assertEquals(PreferredServer.DIRECT, PreferredServer.fromStored("DIRECT"))
        assertNull(PreferredServer.fromStored("vidrock.net"))
        assertEquals("vidrock.net", PreferredServer.keyFromStored("vidrock.net"))
        assertEquals("embed.pstream.cfd", PreferredServer.keyFromStored("SERVER_1"))
        assertEquals("direct", PreferredServer.keyFromStored(null, default = PreferredServer.DIRECT))
    }

    @Test
    fun `stream candidate order prefers direct, then withHeaders, then proxy fallback`() {
        val resolve: (String?) -> String? = { if (it.isNullOrBlank()) null else "https://app.example$it" }
        val json = """{
            "url":"/api/v1/streams/proxy?u=abc",
            "directUrl":"https://cdn.example/master.m3u8",
            "hasReferer":false,
            "isM3U8":true,
            "withHeaders":{"url":"https://kari.example/master.m3u8","headers":{"Referer":"https://ref.example/","User-Agent":"CustomUA/1.0"}}
        }"""
        val src = CineJson.decodeFromString<StreamSource>(json)
        val candidates = DirectStreamResolver.buildCandidates(src, "DefaultUA/1.0", emptyList(), resolve)
        assertEquals(
            listOf(
                "https://cdn.example/master.m3u8",
                "https://kari.example/master.m3u8",
                "https://app.example/api/v1/streams/proxy?u=abc",
            ),
            candidates.map { it.url },
        )
        assertEquals(mapOf("Referer" to "https://ref.example/"), candidates[1].headers)
        assertEquals("CustomUA/1.0", candidates[1].userAgent)

        // hasReferer=true skips directUrl and non-HLS MP4 skips the proxy when withHeaders is present
        val mp4WithHeaders = src.copy(hasReferer = true, isM3U8 = false, directUrl = "https://cdn.example/video.mp4", withHeaders = src.withHeaders!!.copy(url = "https://kari.example/video.mp4"))
        val mp4Candidates = DirectStreamResolver.buildCandidates(mp4WithHeaders, "DefaultUA/1.0", emptyList(), resolve)
        assertEquals(listOf("https://kari.example/video.mp4"), mp4Candidates.map { it.url })

        // Proxy only when both direct and withHeaders are missing
        val proxyOnly = StreamSource(url = "/api/v1/streams/proxy?u=only", directUrl = null, hasReferer = true, isM3U8 = false)
        assertEquals(
            listOf("https://app.example/api/v1/streams/proxy?u=only"),
            DirectStreamResolver.buildCandidates(proxyOnly, "DefaultUA/1.0", emptyList(), resolve).map { it.url },
        )
    }

    @Test
    fun `buildCandidates carries quality and audio metadata including marks fallbacks`() {
        val resolve: (String?) -> String? = { if (it.isNullOrBlank()) null else "https://app.example$it" }
        val json = """{
            "url":"/api/v1/streams/proxy?u=hi",
            "directUrl":"https://cdn.example/hi-1080.m3u8",
            "isM3U8":true,
            "quality":"1080p",
            "audioInfo":{"languages":["hi","en"]},
            "marks":{"preferredAudio":"hi","audioLabel":"Hindi"}
        }"""
        val src = CineJson.decodeFromString<StreamSource>(json)
        val built = DirectStreamResolver.buildCandidates(src, "UA/1.0", emptyList(), resolve)
        assertEquals(2, built.size)
        for (item in built) {
            assertEquals("1080p", item.quality)
            assertEquals("Hindi", item.audioLabel)
            assertEquals("hi", item.language)
            assertEquals("hi", item.preferredAudio)
        }
    }

    @Test
    fun `preview subtitles are detected and skipped by isSubtitle`() {
        assertTrue(SniffRules.isPreviewSubtitle("https://cdn.example/vtt/thumbs.vtt"))
        assertTrue(SniffRules.isPreviewSubtitle("https://cdn.example/thumbnails-0.vtt"))
        assertTrue(SniffRules.isPreviewSubtitle("https://cdn.example/sprites/sheet.vtt"))
        assertTrue(SniffRules.isPreviewSubtitle("https://cdn.example/storyboard.vtt"))
        assertTrue(SniffRules.isPreviewSubtitle("https://cdn.example/preview.vtt"))
        assertTrue(SniffRules.isPreviewSubtitle("/trickplay/1.vtt"))
        assertFalse(SniffRules.isSubtitle("https://cdn.example/vtt/thumbs.vtt"))
        assertFalse(SniffRules.isPreviewSubtitle("https://cdn.example/subs/en.vtt"))
        assertTrue(SniffRules.isSubtitle("https://cdn.example/subs/en.vtt"))
        assertTrue(SniffRules.isSubtitle("https://cdn.example/subs/english.srt"))
    }

    @Test
    fun `embed headers send Referer only to p-stream and mirror redirects allow apex and www`() {
        assertEquals(mapOf("Referer" to "https://cinebase.example/"), embedHeaders("https://embed.pstream.cfd/movie/603", "https://cinebase.example/api/v1"))
        assertEquals(mapOf("Referer" to "http://10.0.2.2:3000/"), embedHeaders("https://embed.pstream.cfd/tv/1/1/1", "http://10.0.2.2:3000"))
        assertTrue(embedHeaders("https://www.vidy.st/movie/603", "https://cinebase.example").isEmpty())
        assertTrue(embedHeaders("https://vidrock.net/movie/603", "https://cinebase.example").isEmpty())
        assertTrue(embedHeaders("https://embed.pstream.cfd/movie/603", null).isEmpty())

        assertTrue(isSameMirrorHost("vidy.st", "www.vidy.st"))
        assertTrue(isSameMirrorHost("www.vidy.st", "vidy.st"))
        assertTrue(isSameMirrorHost("cdn.vidy.st", "www.vidy.st"))
        assertTrue(isSameMirrorHost("2embed.cc", "www.2embed.cc"))
        assertTrue(isSameMirrorHost("www.vidrock.net", "vidrock.net"))
        assertFalse(isSameMirrorHost("evil-vidy.st", "www.vidy.st"))
        assertFalse(isSameMirrorHost("popads.net", "www.vidy.st"))
        assertFalse(isSameMirrorHost("pstream.cfd", "embed.pstream.cfd"))
    }
}
