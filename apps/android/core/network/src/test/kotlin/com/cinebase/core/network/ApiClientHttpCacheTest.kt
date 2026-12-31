package com.cinebase.core.network

import kotlinx.coroutines.runBlocking
import kotlinx.serialization.json.JsonObject
import okhttp3.mockwebserver.Dispatcher
import okhttp3.mockwebserver.MockResponse
import okhttp3.mockwebserver.MockWebServer
import okhttp3.mockwebserver.RecordedRequest
import org.junit.After
import org.junit.Assert.assertEquals
import org.junit.Before
import org.junit.Test
import java.io.File
import java.nio.file.Files
import java.util.concurrent.ConcurrentHashMap
import java.util.concurrent.atomic.AtomicInteger

class ApiClientHttpCacheTest {
    private lateinit var server: MockWebServer
    private lateinit var cacheDir: File
    private val hits = ConcurrentHashMap<String, AtomicInteger>()

    @Before fun setUp() {
        server = MockWebServer().apply { start() }
        cacheDir = Files.createTempDirectory("cinebase-http-cache").toFile()
        server.dispatcher = object : Dispatcher() {
            override fun dispatch(request: RecordedRequest): MockResponse {
                hits.getOrPut(request.requestUrl!!.encodedPath) { AtomicInteger() }.incrementAndGet()
                // What the server sends for catalog and stream lookups alike
                return MockResponse().setHeader("Cache-Control", "private, max-age=300").setBody("{}")
            }
        }
    }

    @After fun tearDown() {
        server.shutdown()
        cacheDir.deleteRecursively()
    }

    private fun count(path: String) = hits[path]?.get() ?: 0

    @Test
    fun `catalog answers come from the cache, stream and subtitle lookups always reach the server`() = runBlocking {
        val client = ApiClient(server.url("/").toString(), InMemoryTokenStorage("tok", "ref"), httpCacheDir = cacheDir)

        repeat(2) {
            client.get<JsonObject>("home")
            client.get<JsonObject>("streams/media", mapOf("tmdbId" to "27205"))
            client.get<JsonObject>("subtitles", mapOf("mode" to "movies"))
        }

        assertEquals(1, count("/api/v1/home"))
        assertEquals(2, count("/api/v1/streams/media"))
        assertEquals(2, count("/api/v1/subtitles"))
    }
}
