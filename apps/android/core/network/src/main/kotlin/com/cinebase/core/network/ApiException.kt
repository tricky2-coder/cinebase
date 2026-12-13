package com.cinebase.core.network

import com.cinebase.core.model.ApiErrorBody
import java.io.IOException

/** A non-2xx response from /api/v1. [code] is the server's `error` field (e.g. "profile_required"). */
class ApiException(
    val status: Int,
    val body: ApiErrorBody,
) : IOException("HTTP $status: ${body.error}") {
    val code: String get() = body.error
    val isUnauthorized: Boolean get() = status == 401
}

/** Device pairing poll results that mean "keep waiting" (RFC 8628). */
val ApiException.isPairingPending: Boolean
    get() = status == 400 && (code == "authorization_pending" || code == "slow_down")
