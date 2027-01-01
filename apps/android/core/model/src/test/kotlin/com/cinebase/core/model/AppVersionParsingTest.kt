package com.cinebase.core.model

import org.junit.Assert.assertEquals
import org.junit.Test

class AppVersionParsingTest {

    @Test
    fun `parses full tv and mobile release metadata`() {
        val json = """
            {
              "tv": {
                "latestCode": 12,
                "latestName": "0.3.3",
                "minSupportedCode": 10,
                "url": "https://cdn.cinebase.example/cinebase-tv-0.3.3.apk",
                "sha256": "0123456789abcdef0123456789abcdef0123456789abcdef0123456789abcdef",
                "downloaderCode": "123456",
                "notes": "Bug fixes and playback improvements"
              },
              "mobile": {
                "latestCode": 25,
                "latestName": "0.4.0",
                "minSupportedCode": 20,
                "url": "https://cdn.cinebase.example/cinebase-mobile-0.4.0.apk",
                "sha256": "abcdef0123456789abcdef0123456789abcdef0123456789abcdef0123456789",
                "downloaderCode": "",
                "notes": "New updater"
              },
              "futurePlatform": {"latestCode": 99}
            }
        """.trimIndent()

        val parsed = CineJson.decodeFromString<AppVersionResponse>(json)
        assertEquals(12, parsed.tv.latestCode)
        assertEquals("0.3.3", parsed.tv.latestName)
        assertEquals(10, parsed.tv.minSupportedCode)
        assertEquals("https://cdn.cinebase.example/cinebase-tv-0.3.3.apk", parsed.tv.url)
        assertEquals("0123456789abcdef0123456789abcdef0123456789abcdef0123456789abcdef", parsed.tv.sha256)
        assertEquals("123456", parsed.tv.downloaderCode)
        assertEquals("Bug fixes and playback improvements", parsed.tv.notes)

        assertEquals(25, parsed.mobile.latestCode)
        assertEquals("0.4.0", parsed.mobile.latestName)
        assertEquals(20, parsed.mobile.minSupportedCode)
        assertEquals("", parsed.mobile.downloaderCode)
        assertEquals("New updater", parsed.mobile.notes)
    }

    @Test
    fun `tolerates nulls, string numbers, blanks, and missing sections`() {
        val json = """
            {
              "tv": {
                "latestCode": "14",
                "latestName": 0.4,
                "minSupportedCode": null,
                "url": "  ",
                "sha256": null,
                "downloaderCode": 654321,
                "notes": null
              },
              "mobile": null
            }
        """.trimIndent()

        val parsed = CineJson.decodeFromString<AppVersionResponse>(json)
        assertEquals(14, parsed.tv.latestCode)
        assertEquals("0.4", parsed.tv.latestName)
        assertEquals(0, parsed.tv.minSupportedCode)
        assertEquals("", parsed.tv.url)
        assertEquals("", parsed.tv.sha256)
        assertEquals("654321", parsed.tv.downloaderCode)
        assertEquals("", parsed.tv.notes)

        assertEquals(AppPlatformUpdate(), parsed.mobile)
    }

    @Test
    fun `empty object and invalid numeric strings default cleanly`() {
        val empty = CineJson.decodeFromString<AppVersionResponse>("{}")
        assertEquals(AppPlatformUpdate(), empty.tv)
        assertEquals(AppPlatformUpdate(), empty.mobile)

        val invalid = CineJson.decodeFromString<AppPlatformUpdate>(
            """{"latestCode":"not-a-number","minSupportedCode":"","latestName":null,"url":""}"""
        )
        assertEquals(0, invalid.latestCode)
        assertEquals(0, invalid.minSupportedCode)
        assertEquals("", invalid.latestName)
        assertEquals("", invalid.url)
    }
}
