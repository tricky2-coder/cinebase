package com.cinebase.core.network

import kotlinx.coroutines.runBlocking
import okhttp3.mockwebserver.MockResponse
import okhttp3.mockwebserver.MockWebServer
import org.junit.After
import org.junit.Assert.assertEquals
import org.junit.Assert.assertNull
import org.junit.Before
import org.junit.Test

class AppVersionApiTest {
    private lateinit var server: MockWebServer

    @Before fun setUp() { server = MockWebServer().apply { start() } }
    @After fun tearDown() { server.shutdown() }

    @Test
    fun `appVersion calls public endpoint without bearer header and parses metadata`() = runBlocking {
        server.enqueue(
            MockResponse().setBody(
                """
                {
                  "tv": {
                    "latestCode": 11,
                    "latestName": "0.3.3",
                    "minSupportedCode": 9,
                    "url": "https://cdn.example/tv-0.3.3.apk",
                    "sha256": "aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa",
                    "downloaderCode": "778899",
                    "notes": "TV update"
                  },
                  "mobile": {
                    "latestCode": "20",
                    "latestName": "0.4.0",
                    "minSupportedCode": null,
                    "url": "https://cdn.example/mobile-0.4.0.apk",
                    "notes": "Mobile update"
                  }
                }
                """.trimIndent()
            )
        )
        val api = CineApi(ApiClient(server.url("/").toString(), InMemoryTokenStorage("secret-token", "refresh-token")))

        val res = api.appVersion()
        val req = server.takeRequest()
        assertEquals("GET", req.method)
        assertEquals("/api/v1/app-version", req.requestUrl?.encodedPath)
        assertNull("app-version must not send Authorization header", req.getHeader("Authorization"))

        assertEquals(11, res.tv.latestCode)
        assertEquals("0.3.3", res.tv.latestName)
        assertEquals(9, res.tv.minSupportedCode)
        assertEquals("https://cdn.example/tv-0.3.3.apk", res.tv.url)
        assertEquals("778899", res.tv.downloaderCode)

        assertEquals(20, res.mobile.latestCode)
        assertEquals(0, res.mobile.minSupportedCode)
        assertEquals("Mobile update", res.mobile.notes)
    }
}
