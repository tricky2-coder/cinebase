package com.cinebase.mobile.player

import com.cinebase.core.model.ApiErrorBody
import com.cinebase.core.network.ApiException
import com.cinebase.core.player.ResolvedStream
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Test
import java.net.SocketTimeoutException

class PlayerLogicTest {
    @Test fun clockTimes() {
        assertEquals("0:00", clock(-5)); assertEquals("0:59", clock(59_999)); assertEquals("1:05", clock(65_000)); assertEquals("1:02:05", clock(3_725_000))
        assertEquals("1 hour 5 seconds", spoken(3_605_000)); assertEquals("0 seconds", spoken(0))
    }

    @Test fun doubleTapsAddUp() {
        val t = Taps()
        assertEquals(0, t.tap(Side.RIGHT, 1000)); assertEquals(10, t.tap(Side.RIGHT, 1200)); assertEquals(20, t.tap(Side.RIGHT, 1800)); assertEquals(30, t.tap(Side.RIGHT, 2100))
        assertEquals("the other side starts over", 0, t.tap(Side.LEFT, 2200)); assertEquals(-10, t.tap(Side.LEFT, 2300))
        assertEquals("too late", 0, t.tap(Side.LEFT, 3100))
        assertEquals(0, t.tap(Side.CENTRE, 5000)); assertEquals(0, t.tap(Side.CENTRE, 5100))
    }

    @Test fun slowTapsAreSingleTaps() {
        val t = Taps()
        assertEquals(0, t.tap(Side.RIGHT, 0)); assertEquals(0, t.tap(Side.RIGHT, 400)); assertEquals(0, t.tap(Side.RIGHT, 800))
    }

    @Test fun resume() {
        assertEquals(0, resumeAt(null, 100.0)); assertEquals(0, resumeAt(4.0, 100.0)); assertEquals(0, resumeAt(90.0, 100.0))
        assertEquals(60_000, resumeAt(60.0, 100.0)); assertEquals(60_000, resumeAt(60.0, null))
    }

    @Test fun nextCard() {
        assertEquals(590_000, cardFrom(600_000, null))
        assertEquals(540_000, cardFrom(600_000, SkipMarker("outro", 540.0, 595.0)))
        assertEquals("a scene follows the credits", 590_000, cardFrom(600_000, SkipMarker("outro", 480.0, 550.0)))
        assertEquals(550_000, cardUntil(540_000, 600_000, null)); assertEquals(550_000, cardUntil(545_000, 600_000, 550_000))
        assertEquals("jumped back: ten seconds again", 551_000, cardUntil(541_000, 600_000, 580_000))
        assertEquals(600_000, cardUntil(597_000, 600_000, null))
        assertEquals(10, secondsLeft(550_000, 540_001)); assertEquals(1, secondsLeft(550_000, 549_500)); assertEquals(0, secondsLeft(550_000, 551_000))
    }

    @Test fun markers() {
        val m = listOf(SkipMarker("intro", 10.0, 40.0), SkipMarker("outro", 500.0, 590.0), SkipMarker("preview", 590.0, 620.0))
        assertNull(m.at(9_000)); assertEquals("Skip intro", m.at(10_000)?.label); assertNull(m.at(39_500)); assertTrue(m.at(501_000)!!.isCredits)
        assertEquals("Skip preview", m.at(595_000)?.label)
    }

    @Test fun partyCodes() {
        assertEquals("abcdefgh23", partyCode(" https://cinebase.example/party/abcdefgh23?x=1 ")); assertEquals("abcdefgh23", partyCode("ABCDEFGH23"))
        assertEquals("abcdefgh23", partyCode("Join me: http://a.b/party/abcdefgh23"))
        assertNull(partyCode("abc")); assertNull(partyCode("https://x.y/party/abcdefgh234")); assertNull(partyCode("abcdefgh01")); assertNull(partyCode(""))
    }

    @Test fun partyPosition() {
        assertEquals(12.5, partyTarget(10.0, playing = true, waiting = false, sinceMs = 2500), 1e-9)
        assertEquals(10.0, partyTarget(10.0, playing = true, waiting = true, sinceMs = 2500), 1e-9)
        assertEquals(10.0, partyTarget(10.0, playing = false, waiting = false, sinceMs = 2500), 1e-9)
        assertFalse(hasJumped(10.0, 10.3, 250, 1f)); assertTrue(hasJumped(10.0, 20.0, 250, 1f)); assertTrue(hasJumped(10.0, 5.0, 250, 1f))
        assertFalse(hasJumped(10.0, 13.0, 1000, 2f))
    }

    @Test fun whyThereIsNoStream() {
        fun answer(status: Int, code: String = "http_error") = streamTrouble(ApiException(status, ApiErrorBody(code)))
        assertNull("the server looked and has none", answer(502, "upstream_unavailable"))
        assertEquals("something in between gave up", SLOW, answer(502)); assertEquals(SLOW, answer(504)); assertEquals(SLOW, streamTrouble(SocketTimeoutException()))
        assertTrue(answer(503, "upstream_unavailable")!!.contains("busy"))
        assertTrue(answer(401, "invalid_token") != null); assertTrue(answer(500, "server_error") != null)
    }

    @Test fun sourceAudiosAndQualities() {
        val en1080 = ResolvedStream("https://a/en-1080.m3u8", true, quality = "1080p", audioLabel = "English", language = "en")
        val en720 = ResolvedStream("https://a/en-720.m3u8", true, quality = "720p", audioLabel = "English", language = "en")
        val hi1080 = ResolvedStream("https://a/hi-1080.m3u8", true, quality = "1080p", audioLabel = "Hindi", language = "hi")
        val hi4k = ResolvedStream("https://a/hi-4k.m3u8", true, quality = "4K", audioLabel = "Hindi", language = "hi")
        val all = listOf(en1080, en720, hi1080, hi4k)

        val audios = buildSourceAudios(all, preferredQuality = "720p")
        assertEquals(listOf("en", "hi"), audios.map { it.key })
        assertEquals(listOf("English", "Hindi"), audios.map { it.label })
        assertEquals(en720.url, audios[0].candidate.url)

        val embedded = listOf(
            VideoTrackInfo(id = "0:0", height = 1080, bitrate = 4_000_000, chosen = true),
            VideoTrackInfo(id = "0:1", height = 480, bitrate = 1_000_000, chosen = false),
        )
        val qualities = buildQualities(embedded, all, preferredQuality = "720p", activeAudioKey = "hi")
        assertEquals(listOf("Auto", "2160p", "1080p", "720p", "480p"), qualities.map { it.label })
        assertEquals("720p", qualities.first { it.chosen }.label)
        assertEquals("0:0", qualities.first { it.label == "1080p" }.trackId)
        assertEquals(hi4k.url, qualities.first { it.label == "2160p" }.sourceCandidate?.url)
        assertEquals("Auto", buildQualities(embedded, all, preferredQuality = null).first { it.chosen }.label)

        val prioritized = prioritizeCandidates(all, preferredAudioLang = "hi", preferredQuality = "4K")
        assertEquals(hi4k.url, prioritized.first().url)
        assertEquals("hi", prioritized[1].language)
        assertEquals("Hindi", formatLanguageLabel("hi"))
        assertTrue(qualityMatches("4K", "2160p"))
    }
}
