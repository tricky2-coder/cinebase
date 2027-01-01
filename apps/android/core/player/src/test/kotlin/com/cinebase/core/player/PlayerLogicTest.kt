package com.cinebase.core.player

import com.cinebase.core.data.PreferredServer
import com.cinebase.core.model.CineJson
import com.cinebase.core.model.PlayerOption
import com.cinebase.core.model.StreamSource
import com.cinebase.core.model.StreamMarks
import com.cinebase.core.model.StreamSubtitle
import com.cinebase.core.model.StreamWithHeaders
import com.cinebase.core.model.StreamsResponse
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
    fun `vidy apex host normalizes progress and disables auto-next`() {
        val apex = PlayerOption("vidy.st", "Vidy", "embed", "1396", "https://vidy.st/tv/1396/{s}/{e}?autoplayNextEpisode=true&nextEpisode=true&episodeSelector=true", null)
        val url = EmbedUrls.build(apex, season = 1, episode = 2, startSeconds = 45, forWebView = true)!!.toHttpUrl()
        assertEquals("45", url.queryParameter("progress"))
        assertEquals("false", url.queryParameter("autoplayNextEpisode"))
        assertEquals("false", url.queryParameter("nextEpisode"))
        assertEquals("false", url.queryParameter("episodeSelector"))
    }

    @Test
    fun `pstream anime gets audio language parameter while non-anime does not`() {
        val pstreamAnime = PlayerOption(
            "embed.pstream.cfd", "Server 1", "embed", "16498",
            "https://embed.pstream.cfd/anime/16498/{e}?autoplay=1&autonext=1&episodes=1", "t",
        )
        val dubUrl = EmbedUrls.build(pstreamAnime, 1, 3, 12, forWebView = true, audio = "en")!!.toHttpUrl()
        assertEquals("en", dubUrl.queryParameter("audio"))
        assertEquals("0", dubUrl.queryParameter("autonext"))
        assertEquals("12", dubUrl.queryParameter("t"))

        val subUrl = EmbedUrls.build(pstreamAnime, 1, 3, 0, forWebView = false, audio = "ja")!!.toHttpUrl()
        assertEquals("ja", subUrl.queryParameter("audio"))

        val tvUrl = EmbedUrls.build(pstreamTv, 1, 2, 0, forWebView = false, audio = "en")!!.toHttpUrl()
        assertNull(tvUrl.queryParameter("audio"))
    }

    @Test
    fun `unusable template gives null`() {
        assertNull(EmbedUrls.build(vidyTv.copy(urlTemplate = null), 1, 1, 0, false))
        assertNull(EmbedUrls.build(vidyTv.copy(urlTemplate = "not a url"), 1, 1, 0, false))
    }

    // ------------------------------------------------------------ EpisodeNavigator

    @Test
    fun `countdown follows playback speed and clears after seeking away or reaching the end`() {
        assertEquals(10, EpisodeNavigator.countdownSeconds(20_000, 2f))
        assertEquals(3, EpisodeNavigator.countdownSeconds(4_001, 2f))
        assertEquals(1, EpisodeNavigator.countdownSeconds(1, 1f))
        assertNull(EpisodeNavigator.countdownSeconds(0, 1f))
        assertNull(EpisodeNavigator.countdownSeconds(10_001, 1f))
        assertNull(EpisodeNavigator.countdownSeconds(5_001, 0.5f))
    }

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
    fun `a series with no seasons listed has no next episode and doesn't crash`() {
        val empty = detail("""{"item":{"id":7,"tmdb_id":7,"title":"X","type":"Series"},"seasons":[]}""")
        assertNull(EpisodeNavigator.next(empty, null, 1))
        assertEquals(EpisodeRef(1, 4), EpisodeNavigator.next(series, null, 3))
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
    fun `direct is dropped when the title has neither TMDB nor IMDb id`() {
        val noId = detail(
            """{"item":{"id":5,"title":"Local","type":"Movie"},
                "playerOptions":[{"key":"direct","label":"Direct (Auto)","kind":"direct"}]}"""
        )
        assertTrue(PlaybackSources.forTitle(noId, PreferredServer.DIRECT).isEmpty())
    }

    @Test
    fun `imdb-only movie and series keep direct source`() {
        val imdbOnly = detail(
            """{"item":{"id":5,"imdb_id":"tt0133093","title":"The Matrix","type":"Movie"},
                "playerOptions":[{"key":"direct","label":"Direct (Auto)","kind":"direct"}]}"""
        )
        assertEquals(listOf("direct:sub"), PlaybackSources.forTitle(imdbOnly, PreferredServer.DIRECT).map { it.id })
    }

    @Test
    fun `isVidyHost matches apex and subdomains only`() {
        assertTrue(PlaybackSources.isVidyHost("vidy.st"))
        assertTrue(PlaybackSources.isVidyHost("www.vidy.st"))
        assertTrue(PlaybackSources.isVidyHost("player.vidy.st"))
        assertTrue(PlaybackSources.isVidyHost("WWW.VIDY.ST."))
        assertFalse(PlaybackSources.isVidyHost("notvidy.st"))
        assertFalse(PlaybackSources.isVidyHost("vidy.st.evil.com"))
        assertFalse(PlaybackSources.isVidyHost("embed.pstream.cfd"))
    }

    @Test
    fun `preferred server key moves any server to front and normalizes legacy enum names`() {
        assertEquals(
            listOf("embed:vidrock.net", "embed:www.vidy.st", "embed:embed.pstream.cfd", "direct:sub"),
            PlaybackSources.forTitle(withServers, "vidrock.net").map { it.id },
        )
        assertEquals("embed:embed.pstream.cfd", PlaybackSources.forTitle(withServers, "SERVER_1").first().id)
        assertEquals("direct:sub", PlaybackSources.forTitle(withServers, "DIRECT").first().id)
        assertEquals("embed:www.vidy.st", PlaybackSources.forTitle(withServers, "vidy.st").first().id)
        assertEquals(
            listOf("embed:www.vidy.st", "embed:embed.pstream.cfd", "direct:sub", "embed:vidrock.net"),
            PlaybackSources.forTitle(withServers, "unknown.example").map { it.id },
        )
        assertEquals("www.vidy.st", PreferredServer.normalizeKey("VIDY"))
        assertEquals("embed.pstream.cfd", PreferredServer.normalizeKey("SERVER_1"))
        assertEquals("direct", PreferredServer.normalizeKey("DIRECT"))
        assertEquals("vidrock.net", PreferredServer.normalizeKey("vidrock.net"))
        assertEquals("vidrock.net", PreferredServer.labelForKey("vidrock.net"))
        assertEquals("Vidy", PreferredServer.labelForKey("www.vidy.st"))
    }

    // ------------------------------------------------------------ direct stream candidates / JSON

    @Test
    fun `stream JSON accepts missing url and withHeaders`() {
        val parsed = CineJson.decodeFromString<StreamsResponse>(
            """{"sources":[{"withHeaders":{"url":"https://cdn.example/master.m3u8","headers":{"Referer":"https://origin.example/"}},"hasReferer":true,"isM3U8":true}],
                "subtitles":[{"lang":"English"}]}"""
        )
        assertEquals("", parsed.sources.single().url)
        assertEquals("https://cdn.example/master.m3u8", parsed.sources.single().withHeaders?.url)
        assertEquals("", parsed.subtitles.single().url)
    }

    @Test
    fun `streamCandidates orders directUrl, then withHeaders, then proxy fallback`() {
        val full = StreamSource(
            url = "/api/v1/streams/proxy?url=encoded",
            directUrl = "https://cdn.example/free.m3u8",
            withHeaders = StreamWithHeaders(
                url = "https://cdn.example/hdr.m3u8",
                headers = mapOf("Referer" to "https://ref.example/", "User-Agent" to "CustomUA/1.0"),
            ),
            hasReferer = false,
            isM3U8 = true,
        )
        val candidates = streamCandidates(full, emptyList(), "BrowserUA/1.0") { "https://cinebase.example$it" }
        assertEquals(
            listOf("https://cdn.example/free.m3u8", "https://cdn.example/hdr.m3u8", "https://cinebase.example/api/v1/streams/proxy?url=encoded"),
            candidates.map { it.url },
        )
        assertTrue(candidates[0].headers.isEmpty())
        assertEquals("BrowserUA/1.0", candidates[0].userAgent)
        assertEquals(mapOf("Referer" to "https://ref.example/"), candidates[1].headers)
        assertEquals("CustomUA/1.0", candidates[1].userAgent)
        assertTrue(candidates[2].headers.isEmpty())

        val protectedOnly = full.copy(hasReferer = true)
        val protectedCandidates = streamCandidates(protectedOnly, emptyList(), "BrowserUA/1.0") { "https://cinebase.example$it" }
        assertEquals(
            listOf("https://cdn.example/hdr.m3u8", "https://cinebase.example/api/v1/streams/proxy?url=encoded"),
            protectedCandidates.map { it.url },
        )

        val noProxy = full.copy(url = "", hasReferer = true)
        assertEquals(
            listOf("https://cdn.example/hdr.m3u8"),
            streamCandidates(noProxy, emptyList(), "BrowserUA/1.0") { "https://cinebase.example$it" }.map { it.url },
        )
    }

    // ------------------------------------------------------------ sniff rules / ad blocklist / UA / web guards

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

    @Test
    fun `isPreviewSubtitle filters seek-preview tracks and keeps captions`() {
        assertTrue(SniffRules.isPreviewSubtitle("https://cdn.example/thumbs/sprite.vtt", ""))
        assertTrue(SniffRules.isPreviewSubtitle("https://cdn.example/movie_thumbnails.vtt?token=1", ""))
        assertTrue(SniffRules.isPreviewSubtitle("https://cdn.example/subs/track.vtt", "Storyboard"))
        assertFalse(SniffRules.isPreviewSubtitle("https://cdn.example/subs/en.vtt", "English"))
        assertFalse(SniffRules.isPreviewSubtitle("https://cdn.example/subs/en.vtt?preview=1", ""))
    }

    @Test
    fun `navigation guard allows apex and www mirror redirects and blocks off-site hosts`() {
        assertFalse(isBlockedNavigationHost("vidy.st", "www.vidy.st"))
        assertFalse(isBlockedNavigationHost("www.vidy.st", "vidy.st"))
        assertFalse(isBlockedNavigationHost("player.vidy.st", "www.vidy.st"))
        assertFalse(isBlockedNavigationHost("embed.pstream.cfd", "embed.pstream.cfd"))
        assertTrue(isBlockedNavigationHost("ads.evil.com", "www.vidy.st"))
        assertTrue(isBlockedNavigationHost("notvidy.st", "www.vidy.st"))
        assertTrue(isBlockedNavigationHost("vidy.st.evil.com", "www.vidy.st"))
        assertTrue(isBlockedNavigationHost(null, "www.vidy.st"))
        assertTrue(isBlockedNavigationHost("", "www.vidy.st"))
        assertTrue(isBlockedNavigationHost("b.example.co.uk", "a.example.co.uk"))
    }

    @Test
    fun `embedRequestHeaders sends referer only for pstream`() {
        assertEquals(
            mapOf("Referer" to "https://cinebase-ui.vercel.app/"),
            embedRequestHeaders("https://embed.pstream.cfd/tv/1396/1/1", "https://cinebase-ui.vercel.app/"),
        )
        assertTrue(embedRequestHeaders("https://www.vidy.st/tv/1396/1/1", "https://cinebase-ui.vercel.app/").isEmpty())
        assertTrue(embedRequestHeaders("https://vidy.st/movie/27205", "https://cinebase-ui.vercel.app/").isEmpty())
        assertTrue(embedRequestHeaders("https://vidrock.net/movie/27205", "https://cinebase-ui.vercel.app/").isEmpty())
        assertTrue(embedRequestHeaders("https://embed.pstream.cfd/tv/1396/1/1", " ").isEmpty())
        assertEquals(8_000L, MediaSniffer.DEFAULT_TIMEOUT_MS)
    }

    @Test
    fun `streamCandidates carries audio and quality metadata including marks fallback`() {
        val source = StreamSource(
            directUrl = "https://cdn.example/hi.m3u8",
            isM3U8 = true,
            quality = "1080p",
            marks = StreamMarks(preferredAudio = "hi", language = "hi", audioLabel = "Hindi"),
        )
        val c = streamCandidates(source, emptyList(), "UA") { it }.single()
        assertEquals("1080p", c.quality)
        assertEquals("hi", c.language)
        assertEquals("Hindi", c.audioLabel)
        assertEquals("hi", c.preferredAudio)
    }

    @Test
    fun `mapSubtitles filters previews, prefers label over lang, and deduplicates URLs`() {
        val mapped = mapSubtitles(
            listOf(
                StreamSubtitle(url = "https://cdn.example/thumbs/sprite.vtt", label = "English"),
                StreamSubtitle(url = "https://cdn.example/subs/1.vtt", label = "Storyboard"),
                StreamSubtitle(url = "/api/v1/streams/proxy?s=1", lang = "English", label = "English (CC)", code = "en", default = true),
                StreamSubtitle(url = "/api/v1/streams/proxy?s=1", lang = "English", code = "en"),
                StreamSubtitle(url = "/api/v1/streams/proxy?s=2", lang = "Spanish", code = "es"),
            )
        ) { "https://cinebase.example$it" }
        assertEquals(2, mapped.size)
        assertEquals("https://cinebase.example/api/v1/streams/proxy?s=1", mapped[0].url)
        assertEquals("English (CC)", mapped[0].label)
        assertEquals("en", mapped[0].code)
        assertTrue(mapped[0].isDefault)
        assertEquals("Spanish", mapped[1].label)
    }

    @Test
    fun `StreamOptions deduplicates server audio and quality and picks best candidate`() {
        val sEn1080 = ResolvedStream("https://a/en1080.m3u8", true, quality = "1080p", language = "en", audioLabel = "English")
        val sEn720 = ResolvedStream("https://a/en720.m3u8", true, quality = "720p", language = "eng", audioLabel = "English")
        val sHi1080 = ResolvedStream("https://a/hi1080.m3u8", true, quality = "1080p", language = "hi", audioLabel = "Hindi")
        val sHi4k = ResolvedStream("https://a/hi4k.m3u8", true, quality = "4K", audioLabel = "Hindi")
        val all = listOf(sEn1080, sEn720, sHi1080, sHi4k)

        val audioChoices = StreamOptions.serverAudioChoices(all)
        assertEquals(listOf(StreamAudioChoice("en", "English"), StreamAudioChoice("hi", "Hindi")), audioChoices)

        val qualities = StreamOptions.serverQualities(all)
        assertEquals(listOf("4K", "1080p", "720p"), qualities)
        assertTrue(StreamOptions.qualitiesMatch("4K", "2160p"))

        assertEquals(sHi1080, StreamOptions.findBestCandidate(all, audioCode = "hi", quality = "1080p"))
        assertEquals(sHi1080, StreamOptions.findBestCandidate(all, audioCode = "hi", quality = "480p"))
        assertEquals(sEn720, StreamOptions.findBestCandidate(all, audioCode = null, quality = "720p"))

        val remaining = StreamOptions.remainingCandidates(all, sHi1080, audioCode = "hi")
        assertEquals(listOf(sHi4k, sEn1080, sEn720), remaining.toList())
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
}
