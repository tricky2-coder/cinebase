package com.cinebase.core.player

import com.cinebase.core.data.PreferredServer
import com.cinebase.core.model.CineJson
import com.cinebase.core.model.PlayerOption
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
}
