package com.cinebase.core.network

import com.cinebase.core.model.ApiErrorBody
import com.cinebase.core.model.CineJson
import com.cinebase.core.model.RefreshResponse
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.suspendCancellableCoroutine
import kotlinx.coroutines.withContext
import kotlinx.serialization.KSerializer
import kotlinx.serialization.json.JsonObject
import kotlinx.serialization.json.JsonPrimitive
import kotlinx.serialization.serializer
import okhttp3.Authenticator
import okhttp3.Cache
import okhttp3.Call
import okhttp3.Callback
import okhttp3.Cookie
import okhttp3.CookieJar
import okhttp3.HttpUrl
import okhttp3.HttpUrl.Companion.toHttpUrl
import okhttp3.Interceptor
import okhttp3.MediaType.Companion.toMediaType
import okhttp3.OkHttpClient
import okhttp3.Request
import okhttp3.RequestBody.Companion.toRequestBody
import okhttp3.Response
import okhttp3.Route
import java.io.File
import java.io.IOException
import java.util.concurrent.TimeUnit
import kotlin.coroutines.resumeWithException

/**
 * Low-level /api/v1 client.
 *
 * - Adds `Authorization: Bearer <accessToken>` to every request.
 * - On a 401 it refreshes once (POST /auth/refresh, rotating the refresh token) and retries.
 *   Concurrent 401s share a single refresh; a request that failed with an older token just
 *   retries with the newer one. The server revokes a device that replays an old refresh token,
 *   so we must never send the same refresh token twice.
 * - If the refresh is rejected, tokens are cleared and [onSessionExpired] fires (show pairing).
 *   If the server just can't be reached, the call fails with an IOException and the tokens stay.
 *
 * [httpCacheDir] (optional) turns on a small HTTP cache for the catalog answers the server marks
 * cacheable (`private, max-age`); profile data is `no-store` and is never cached.
 */
class ApiClient(
    baseUrl: String,
    private val tokens: TokenStorage,
    private val onSessionExpired: () -> Unit = {},
    baseClient: OkHttpClient = OkHttpClient(),
    httpCacheDir: File? = null,
) {
    val baseUrl: HttpUrl = baseUrl.trimEnd('/').toHttpUrl()
    private val jsonType = "application/json; charset=utf-8".toMediaType()
    private val refreshLock = Any()

    private val ownCookies = LinkedHashMap<String, Cookie>()

    private val ownCookieJar = object : CookieJar {
        override fun saveFromResponse(url: HttpUrl, cookies: List<Cookie>) {
            if (!isOwnServer(url)) return
            synchronized(ownCookies) {
                val now = System.currentTimeMillis()
                cookies.forEach { c ->
                    val key = "${c.domain}|${c.path}|${c.name}"
                    if (c.expiresAt <= now) ownCookies.remove(key) else ownCookies[key] = c
                }
            }
        }

        override fun loadForRequest(url: HttpUrl): List<Cookie> {
            if (!isOwnServer(url)) return emptyList()
            synchronized(ownCookies) {
                val now = System.currentTimeMillis()
                val valid = ownCookies.values.filter { it.expiresAt > now && it.matches(url) }
                ownCookies.entries.removeIf { it.value.expiresAt <= now }
                return valid
            }
        }
    }

    /** Settings every client shares (newBuilder keeps one connection pool for all of them). */
    private val transport: OkHttpClient = baseClient.newBuilder()
        .cookieJar(ownCookieJar)
        .connectTimeout(10, TimeUnit.SECONDS)
        .readTimeout(30, TimeUnit.SECONDS)
        .build()

    /** Client without the authenticator, used for the auth endpoints so a 401 there never recurses. */
    private val plainClient: OkHttpClient = transport.newBuilder()
        // An answer that trickles in must not hold a screen's spinner forever
        .callTimeout(API_CALL_TIMEOUT_SEC, TimeUnit.SECONDS)
        .apply { if (httpCacheDir != null) cache(Cache(httpCacheDir, HTTP_CACHE_BYTES)) }
        .build()

    private val authedClient: OkHttpClient = plainClient.newBuilder()
        .addInterceptor(BearerInterceptor())
        .authenticator(RefreshAuthenticator())
        .build()

    // Playback: no overall deadline (a segment on a slow link can take a while) and no HTTP cache
    // (video segments would push the API answers out of it). Same settings the API calls used to have.
    private val mediaClient: OkHttpClient = transport.newBuilder()
        .addInterceptor(BearerInterceptor())
        .authenticator(RefreshAuthenticator())
        .build()

    // POST /auth/refresh: a short deadline, so a lost reply is retried well inside the 30 s the
    // server still accepts the old refresh token for.
    private val refreshClient: OkHttpClient = transport.newBuilder()
        .callTimeout(REFRESH_TIMEOUT_SEC, TimeUnit.SECONDS)
        .build()

    /**
     * OkHttp client for media playback: adds the Bearer token (and refreshes it) only for requests
     * to the CineBase server (the /api/v1/streams/proxy URLs); requests to other hosts go out untouched.
     */
    val mediaHttpClient: OkHttpClient get() = mediaClient

    /**
     * For other services (Kari): the same connection pool and timeouts, but never our token, never a
     * token refresh, no cookies and no HTTP cache.
     */
    val externalHttpClient: OkHttpClient by lazy {
        transport.newBuilder()
            .cookieJar(CookieJar.NO_COOKIES)
            .authenticator(Authenticator.NONE)
            .build()
    }

    // Stream and subtitle lookups keep exactly their old client: the server marks them cacheable for
    // 5 min, but a retry after a dead link must reach the server, not get the same links back.
    private val uncachedPaths = listOf(url("streams").encodedPath, url("subtitles").encodedPath)

    private fun isStreamLookup(u: HttpUrl): Boolean =
        uncachedPaths.any { u.encodedPath == it || u.encodedPath.startsWith("$it/") }

    // ------------------------------------------------------------ public helpers

    fun url(path: String, query: Map<String, String?> = emptyMap()): HttpUrl {
        val b = baseUrl.newBuilder().addPathSegments("api/v1/" + path.trimStart('/'))
        query.forEach { (k, v) -> if (!v.isNullOrBlank()) b.addQueryParameter(k, v) }
        return b.build()
    }

    /** Absolute URL for server-relative paths like "/profiles/avatars/x.svg". */
    fun resolve(pathOrUrl: String?): String? {
        if (pathOrUrl.isNullOrBlank()) return null
        if (pathOrUrl.startsWith("http://") || pathOrUrl.startsWith("https://")) return pathOrUrl
        val resolved = baseUrl.resolve(pathOrUrl) ?: return null
        if (baseUrl.querySize == 0) return resolved.toString()
        val b = resolved.newBuilder()
        for (i in 0 until baseUrl.querySize) {
            val name = baseUrl.queryParameterName(i)
            if (resolved.queryParameter(name) == null) {
                b.addQueryParameter(name, baseUrl.queryParameterValue(i))
            }
        }
        return b.build().toString()
    }

    suspend inline fun <reified T> get(path: String, query: Map<String, String?> = emptyMap(), auth: Boolean = true): T =
        send(Request.Builder().url(url(path, query)).get().build(), serializer(), auth)

    suspend inline fun <reified T> getRaw(path: String, query: Map<String, String?> = emptyMap()): Pair<T, String> =
        sendRaw(Request.Builder().url(url(path, query)).get().build(), serializer(), auth = true)

    suspend inline fun <reified B, reified T> post(path: String, body: B, auth: Boolean = true): T =
        send(Request.Builder().url(url(path)).post(encode(body, serializer())).build(), serializer(), auth)

    suspend inline fun <reified B, reified T> put(path: String, body: B): T =
        send(Request.Builder().url(url(path)).put(encode(body, serializer())).build(), serializer(), auth = true)

    suspend inline fun <reified B, reified T> patch(path: String, body: B): T =
        send(Request.Builder().url(url(path)).patch(encode(body, serializer())).build(), serializer(), auth = true)

    suspend inline fun <reified T> delete(path: String, query: Map<String, String?> = emptyMap()): T =
        send(Request.Builder().url(url(path, query)).delete().build(), serializer(), auth = true)

    // ------------------------------------------------------------ internals (public for inline use)

    fun <B> encode(body: B, s: KSerializer<B>) = CineJson.encodeToString(s, body).toRequestBody(jsonType)

    suspend fun <T> send(request: Request, s: KSerializer<T>, auth: Boolean): T = sendRaw(request, s, auth).first

    /** Returns the parsed body plus its raw JSON (for the offline cache). */
    // On IO: only the headers are there when the call returns. Reading a body that is still arriving throws
    // NetworkOnMainThreadException on the main thread, and a big answer should not be parsed there either.
    suspend fun <T> sendRaw(request: Request, s: KSerializer<T>, auth: Boolean): Pair<T, String> = withContext(Dispatchers.IO) {
        val client = when {
            !auth -> plainClient
            isStreamLookup(request.url) -> mediaClient
            else -> authedClient
        }
        val response = try {
            client.newCall(request).await()
        } catch (e: Exception) {
            System.err.println("CineBaseApi FAIL ${request.method} ${request.url}: ${e::class.simpleName}: ${e.message}")
            throw e
        }
        response.use { r ->
            val text = r.body?.string().orEmpty()
            if (!r.isSuccessful) {
                System.err.println("CineBaseApi HTTP ${r.code} ${request.method} ${request.url}: ${text.take(200)}")
                throw ApiException(r.code, parseError(text))
            }
            CineJson.decodeFromString(s, text.ifBlank { "{}" }) to text
        }
    }

    private fun parseError(text: String): ApiErrorBody =
        runCatching { CineJson.decodeFromString(ApiErrorBody.serializer(), text) }.getOrElse { ApiErrorBody("http_error") }

    // ------------------------------------------------------------ auth plumbing

    /** True only for the CineBase server itself: the token must never reach stream/CDN hosts. */
    fun isOwnServer(url: HttpUrl): Boolean =
        url.scheme == baseUrl.scheme && url.host == baseUrl.host && url.port == baseUrl.port

    private inner class BearerInterceptor : Interceptor {
        override fun intercept(chain: Interceptor.Chain): Response {
            val original = chain.request()
            val token = tokens.accessToken
            val req = if (token != null && isOwnServer(original.url) && original.header("Authorization") == null) {
                original.newBuilder().header("Authorization", "Bearer $token").build()
            } else original
            return chain.proceed(req)
        }
    }

    private inner class RefreshAuthenticator : Authenticator {
        override fun authenticate(route: Route?, response: Response): Request? {
            if (!isOwnServer(response.request.url)) return null
            // Only token problems carry WWW-Authenticate. Other 401s (e.g. "Incorrect PIN") are
            // real answers and must not trigger a refresh.
            if (response.header("WWW-Authenticate")?.startsWith("Bearer") != true) return null
            if (responseCount(response) >= 2) return null // already retried once
            val sentToken = response.request.header("Authorization")?.removePrefix("Bearer ")
            // Null = the session is over and the 401 goes back to the caller. A refresh that only
            // failed for now throws IOException instead, so callers see a network error, not "signed out".
            val newToken = refreshAccessToken(sentToken) ?: return null
            return response.request.newBuilder().header("Authorization", "Bearer $newToken").build()
        }
    }

    /**
     * Returns a usable access token, refreshing only if [failedToken] is still the current one.
     * Null = no session any more (no refresh token, or the server rejected it: [onSessionExpired]
     * has fired). Throws IOException if the server couldn't be reached or answered 5xx / 429; the
     * tokens are kept, so a later call can try again.
     * Blocking; called on OkHttp threads.
     */
    @Throws(IOException::class)
    fun refreshAccessToken(failedToken: String?): String? {
        synchronized(refreshLock) {
            val current = tokens.accessToken
            if (current != null && current != failedToken) return current // someone else refreshed
            val refresh = tokens.refreshToken ?: return null
            val refreshed = try {
                postRefresh(refresh)
            } catch (e: IOException) {
                // Rate-limited: asking again right away would only be refused again
                if (e is RefreshUnavailableException && e.status == 429) throw e
                // The reply may have been lost after the server had already rotated the token. It
                // still accepts this token for 30 s, so retry once now (same token) rather than on
                // some later call, when sending it would get the device revoked.
                postRefresh(refresh)
            }
            if (refreshed == null) {
                tokens.clear()
                onSessionExpired()
                return null
            }
            tokens.save(refreshed.accessToken, refreshed.refreshToken)
            return refreshed.accessToken
        }
    }

    /** One POST /auth/refresh. Null = token rejected (401); IOException = no usable answer. */
    private fun postRefresh(refreshToken: String): RefreshResponse? {
        val body = CineJson.encodeToString(
            JsonObject.serializer(),
            JsonObject(mapOf("refresh_token" to JsonPrimitive(refreshToken))),
        )
        val req = Request.Builder().url(url("auth/refresh")).post(body.toRequestBody(jsonType)).build()
        return refreshClient.newCall(req).execute().use { r ->
            val text = r.body?.string().orEmpty()
            when {
                r.isSuccessful -> try {
                    CineJson.decodeFromString(RefreshResponse.serializer(), text)
                } catch (e: IllegalArgumentException) {
                    // kotlinx.serialization errors extend IllegalArgumentException
                    throw IOException("refresh reply unreadable", e)
                }
                r.code == 401 -> null // refresh token rejected or revoked: session is over
                else -> throw RefreshUnavailableException(r.code)
            }
        }
    }

    /** /auth/refresh answered with something other than success or 401 (5xx, 429...). */
    private class RefreshUnavailableException(val status: Int) : IOException("refresh failed: HTTP $status")

    private fun responseCount(response: Response): Int {
        var r: Response? = response
        var count = 1
        while (r?.priorResponse != null) { count++; r = r.priorResponse }
        return count
    }

    private companion object {
        const val API_CALL_TIMEOUT_SEC = 45L
        const val REFRESH_TIMEOUT_SEC = 10L
        const val HTTP_CACHE_BYTES = 20L * 1024 * 1024
    }
}

suspend fun Call.await(): Response = suspendCancellableCoroutine { cont ->
    enqueue(object : Callback {
        // If the coroutine was cancelled as the answer arrived, nobody will read it: close it so the
        // connection goes back to the pool instead of leaking.
        override fun onResponse(call: Call, response: Response) = cont.resume(response) { _: Throwable -> response.close() }
        override fun onFailure(call: Call, e: IOException) {
            if (!cont.isCancelled) cont.resumeWithException(e)
        }
    })
    cont.invokeOnCancellation { runCatching { cancel() } }
}
