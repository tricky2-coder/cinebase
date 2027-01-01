package com.cinebase.core.data

import com.cinebase.core.model.AppPlatformUpdate
import okhttp3.HttpUrl.Companion.toHttpUrlOrNull
import java.io.File
import java.security.MessageDigest

/** Default interval between automatic background update checks (6 hours). */
const val UPDATE_CHECK_INTERVAL_MS: Long = 6L * 60L * 60L * 1000L

enum class UpdateCheckOutcome { UP_TO_DATE, OPTIONAL_UPDATE, FORCED_UPDATE }

data class UpdateDecision(
    val outcome: UpdateCheckOutcome,
    val shouldPrompt: Boolean,
    val hasBadge: Boolean,
)

private val SHA256_HEX = Regex("^[0-9a-f]{64}$")

/**
 * Evaluates whether [update] represents no update, an optional update, or a forced update
 * for an installed build with [currentCode].
 */
fun evaluateUpdate(
    currentCode: Int,
    update: AppPlatformUpdate,
    dismissedCode: Int,
    manual: Boolean,
): UpdateDecision {
    if (update.url.isBlank() || update.latestCode <= currentCode) {
        return UpdateDecision(
            outcome = UpdateCheckOutcome.UP_TO_DATE,
            shouldPrompt = false,
            hasBadge = false,
        )
    }
    val forced = update.minSupportedCode > currentCode && update.latestCode >= update.minSupportedCode
    if (forced) {
        return UpdateDecision(
            outcome = UpdateCheckOutcome.FORCED_UPDATE,
            shouldPrompt = true,
            hasBadge = true,
        )
    }
    return UpdateDecision(
        outcome = UpdateCheckOutcome.OPTIONAL_UPDATE,
        shouldPrompt = manual || update.latestCode > dismissedCode,
        hasBadge = true,
    )
}

/**
 * Allows `https://` URLs always, `http://` URLs only when [allowHttp] is true (e.g. debug builds),
 * and rejects all other schemes or malformed/blank URLs.
 */
fun isAllowedDownloadUrl(url: String, allowHttp: Boolean): Boolean {
    val trimmed = url.trim()
    if (trimmed.isEmpty()) return false
    val parsed = trimmed.toHttpUrlOrNull() ?: return false
    return when (parsed.scheme) {
        "https" -> true
        "http" -> allowHttp
        else -> false
    }
}

/** Computes the lowercase 64-character SHA-256 hex digest of [file] using a 64 KB buffer. */
fun sha256Hex(file: File): String {
    val digest = MessageDigest.getInstance("SHA-256")
    val buffer = ByteArray(64 * 1024)
    file.inputStream().use { input ->
        while (true) {
            val read = input.read(buffer)
            if (read <= 0) break
            digest.update(buffer, 0, read)
        }
    }
    return digest.digest().joinToString("") { "%02x".format(it) }
}

/**
 * Returns true if [expected] is blank, or if [expected] and [actual] match exactly as
 * normalized lowercase 64-character SHA-256 hex strings.
 */
fun matchesSha256(expected: String, actual: String): Boolean {
    val normExpected = expected.trim().lowercase()
    if (normExpected.isEmpty()) return true
    if (!SHA256_HEX.matches(normExpected)) return false
    return normExpected == actual.trim().lowercase()
}

/** Returns true when no check has run yet, the clock moved backwards, or [intervalMs] elapsed. */
fun isCheckDue(
    nowMs: Long,
    lastCheckMs: Long,
    intervalMs: Long = UPDATE_CHECK_INTERVAL_MS,
): Boolean = lastCheckMs <= 0L || nowMs < lastCheckMs || nowMs - lastCheckMs >= intervalMs
