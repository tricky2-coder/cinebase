package com.cinebase.core.network

/**
 * Where the client keeps its tokens. The Android app backs this with encrypted preferences
 * (see :core:data SecureTokenStore); tests use [InMemoryTokenStorage].
 * Implementations must be thread-safe: OkHttp reads tokens from its own threads.
 */
interface TokenStorage {
    val accessToken: String?
    val refreshToken: String?

    /** Save a new token pair (either may be null to keep the current value). */
    fun save(accessToken: String?, refreshToken: String?)

    /** Forget both tokens (sign-out, or the server rejected the refresh token). */
    fun clear()
}

class InMemoryTokenStorage(
    accessToken: String? = null,
    refreshToken: String? = null,
) : TokenStorage {
    @Volatile override var accessToken: String? = accessToken
        private set
    @Volatile override var refreshToken: String? = refreshToken
        private set

    @Synchronized
    override fun save(accessToken: String?, refreshToken: String?) {
        if (accessToken != null) this.accessToken = accessToken
        if (refreshToken != null) this.refreshToken = refreshToken
    }

    @Synchronized
    override fun clear() {
        accessToken = null
        refreshToken = null
    }
}
