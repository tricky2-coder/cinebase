package com.cinebase.core.network

import com.cinebase.core.model.ProfilesResponse
import kotlinx.coroutines.async
import kotlinx.coroutines.awaitAll
import kotlinx.coroutines.runBlocking
import okhttp3.mockwebserver.Dispatcher
import okhttp3.mockwebserver.MockResponse
import okhttp3.mockwebserver.MockWebServer
import okhttp3.mockwebserver.RecordedRequest
import org.junit.After
import org.junit.Assert.assertEquals
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Assert.fail
import org.junit.Before
import org.junit.Test
import java.util.concurrent.atomic.AtomicInteger

class ApiClientRefreshTest {
    private lateinit var server: MockWebServer
    private val refreshCalls = AtomicInteger()

    @Before fun setUp() { server = MockWebServer().apply { start() } }
    @After fun tearDown() { server.shutdown() }

    private val unauthorized = MockResponse().setResponseCode(401)
        .setHeader("WWW-Authenticate", "Bearer error=\"invalid_token\"")
        .setBody("""{"error":"invalid_token"}""")

    private fun dispatch(handler: (RecordedRequest) -> MockResponse) {
        server.dispatcher = object : Dispatcher() {
            override fun dispatch(request: RecordedRequest) = handler(request)
        }
    }

    private fun profilesOk() = MockResponse().setBody("""{"profiles":[{"id":1,"name":"Me","is_kids":0,"has_pin":0}],"activeProfileId":1}""")

    @Test
    fun `expired access token is refreshed once and the request retried`() = runBlocking {
        val tokens = InMemoryTokenStorage("old-access", "1.old-refresh")
        dispatch { req ->
            when (req.path) {
                "/api/v1/auth/refresh" -> {
                    refreshCalls.incrementAndGet()
                    assertTrue(req.body.readUtf8().contains("1.old-refresh"))
                    MockResponse().setBody("""{"accessToken":"new-access","expiresIn":900,"refreshToken":"1.new-refresh","activeProfileId":1}""")
                }
                else -> if (req.getHeader("Authorization") == "Bearer new-access") profilesOk() else unauthorized
            }
        }
        val api = CineApi(ApiClient(server.url("/").toString(), tokens))

        val result: ProfilesResponse = api.profiles()

        assertEquals(1, result.profiles.size)
        assertEquals(1, refreshCalls.get())
        assertEquals("new-access", tokens.accessToken)
        assertEquals("1.new-refresh", tokens.refreshToken)
    }

    @Test
    fun `concurrent 401s share a single refresh`() = runBlocking {
        val tokens = InMemoryTokenStorage("old-access", "1.old-refresh")
        dispatch { req ->
            when (req.path) {
                "/api/v1/auth/refresh" -> {
                    refreshCalls.incrementAndGet()
                    Thread.sleep(150)
                    MockResponse().setBody("""{"accessToken":"new-access","refreshToken":"1.new-refresh"}""")
                }
                else -> if (req.getHeader("Authorization") == "Bearer new-access") profilesOk() else unauthorized
            }
        }
        val api = CineApi(ApiClient(server.url("/").toString(), tokens))

        (1..5).map { async { api.profiles() } }.awaitAll()

        assertEquals("the server revokes devices that replay refresh tokens, so only one refresh may happen", 1, refreshCalls.get())
    }

    @Test
    fun `rejected refresh clears tokens and reports session expiry`() = runBlocking {
        val tokens = InMemoryTokenStorage("old-access", "1.revoked")
        var expired = false
        dispatch { req ->
            if (req.path == "/api/v1/auth/refresh") MockResponse().setResponseCode(401).setBody("""{"error":"invalid_grant"}""")
            else unauthorized
        }
        val api = CineApi(ApiClient(server.url("/").toString(), tokens, onSessionExpired = { expired = true }))

        try {
            api.profiles()
            fail("expected ApiException")
        } catch (e: ApiException) {
            assertEquals(401, e.status)
        }
        assertTrue(expired)
        assertNull(tokens.accessToken)
        assertNull(tokens.refreshToken)
    }

    @Test
    fun `401 without WWW-Authenticate (wrong PIN) does not refresh`() = runBlocking {
        val tokens = InMemoryTokenStorage("access", "1.refresh")
        dispatch { req ->
            if (req.path == "/api/v1/auth/refresh") { refreshCalls.incrementAndGet(); MockResponse().setResponseCode(500) }
            else MockResponse().setResponseCode(401).setBody("""{"error":"Incorrect PIN","incorrectPin":true}""")
        }
        val api = CineApi(ApiClient(server.url("/").toString(), tokens))

        try {
            api.switchProfile(2, "0000")
            fail("expected ApiException")
        } catch (e: ApiException) {
            assertTrue(e.body.incorrectPin)
        }
        assertEquals(0, refreshCalls.get())
        assertEquals("access", tokens.accessToken)
    }

    @Test
    fun `token is never sent to other hosts`() {
        val other = MockWebServer().apply { start() }
        try {
            other.enqueue(MockResponse().setBody("segment"))
            val client = ApiClient(server.url("/").toString(), InMemoryTokenStorage("secret-access", "1.refresh"))
            // Same machine, different port = different origin
            client.mediaHttpClient.newCall(okhttp3.Request.Builder().url(other.url("/seg.ts")).build()).execute().close()
            assertNull(other.takeRequest().getHeader("Authorization"))
        } finally {
            other.shutdown()
        }
    }

    @Test
    fun `pairing pending is reported as a pending ApiException`() = runBlocking {
        dispatch { MockResponse().setResponseCode(400).setBody("""{"error":"authorization_pending"}""") }
        val api = CineApi(ApiClient(server.url("/").toString(), InMemoryTokenStorage()))
        try {
            api.pollDeviceCode("abc")
            fail("expected ApiException")
        } catch (e: ApiException) {
            assertTrue(e.isPairingPending)
        }
    }
}
