package com.cinebase.core.data

import com.cinebase.core.model.AppPlatformUpdate
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertTrue
import org.junit.Rule
import org.junit.Test
import org.junit.rules.TemporaryFolder
import java.security.MessageDigest

class UpdateLogicTest {

    @get:Rule
    val tempFolder = TemporaryFolder()

    @Test
    fun `evaluateUpdate returns UP_TO_DATE when url blank or no newer build`() {
        val noUrl = AppPlatformUpdate(latestCode = 10, minSupportedCode = 10, url = "   ")
        assertEquals(
            UpdateDecision(UpdateCheckOutcome.UP_TO_DATE, shouldPrompt = false, hasBadge = false),
            evaluateUpdate(currentCode = 5, update = noUrl, dismissedCode = 0, manual = true),
        )

        val sameVersion = AppPlatformUpdate(latestCode = 5, minSupportedCode = 5, url = "https://x/a.apk")
        assertEquals(
            UpdateDecision(UpdateCheckOutcome.UP_TO_DATE, shouldPrompt = false, hasBadge = false),
            evaluateUpdate(currentCode = 5, update = sameVersion, dismissedCode = 0, manual = true),
        )

        val olderVersion = AppPlatformUpdate(latestCode = 4, minSupportedCode = 10, url = "https://x/a.apk")
        assertEquals(
            UpdateDecision(UpdateCheckOutcome.UP_TO_DATE, shouldPrompt = false, hasBadge = false),
            evaluateUpdate(currentCode = 5, update = olderVersion, dismissedCode = 0, manual = false),
        )
    }

    @Test
    fun `evaluateUpdate handles optional updates and dismissal`() {
        val optional = AppPlatformUpdate(latestCode = 7, minSupportedCode = 3, url = "https://x/7.apk")

        assertEquals(
            UpdateDecision(UpdateCheckOutcome.OPTIONAL_UPDATE, shouldPrompt = true, hasBadge = true),
            evaluateUpdate(currentCode = 5, update = optional, dismissedCode = 6, manual = false),
        )
        assertEquals(
            UpdateDecision(UpdateCheckOutcome.OPTIONAL_UPDATE, shouldPrompt = false, hasBadge = true),
            evaluateUpdate(currentCode = 5, update = optional, dismissedCode = 7, manual = false),
        )
        assertEquals(
            UpdateDecision(UpdateCheckOutcome.OPTIONAL_UPDATE, shouldPrompt = true, hasBadge = true),
            evaluateUpdate(currentCode = 5, update = optional, dismissedCode = 7, manual = true),
        )
    }

    @Test
    fun `evaluateUpdate forces update regardless of dismissedCode`() {
        val forced = AppPlatformUpdate(latestCode = 6, minSupportedCode = 6, url = "https://x/6.apk")
        assertEquals(
            UpdateDecision(UpdateCheckOutcome.FORCED_UPDATE, shouldPrompt = true, hasBadge = true),
            evaluateUpdate(currentCode = 5, update = forced, dismissedCode = 99, manual = false),
        )
        assertEquals(
            UpdateDecision(UpdateCheckOutcome.FORCED_UPDATE, shouldPrompt = true, hasBadge = true),
            evaluateUpdate(currentCode = 5, update = forced, dismissedCode = 6, manual = true),
        )
    }

    @Test
    fun `evaluateUpdate downgrades misconfigured minSupportedCode above latestCode to optional`() {
        val misconfigured = AppPlatformUpdate(latestCode = 6, minSupportedCode = 8, url = "https://x/6.apk")
        assertEquals(
            UpdateDecision(UpdateCheckOutcome.OPTIONAL_UPDATE, shouldPrompt = true, hasBadge = true),
            evaluateUpdate(currentCode = 5, update = misconfigured, dismissedCode = 0, manual = false),
        )
    }

    @Test
    fun `isAllowedDownloadUrl enforces scheme rules`() {
        assertTrue(isAllowedDownloadUrl("https://cdn.example/app.apk", allowHttp = false))
        assertTrue(isAllowedDownloadUrl("HTTPS://cdn.example/app.apk", allowHttp = false))
        assertFalse(isAllowedDownloadUrl("http://127.0.0.1:8080/app.apk", allowHttp = false))
        assertTrue(isAllowedDownloadUrl("http://127.0.0.1:8080/app.apk", allowHttp = true))
        assertFalse(isAllowedDownloadUrl("file:///sdcard/app.apk", allowHttp = true))
        assertFalse(isAllowedDownloadUrl("javascript:alert(1)", allowHttp = true))
        assertFalse(isAllowedDownloadUrl("", allowHttp = true))
        assertFalse(isAllowedDownloadUrl("   ", allowHttp = true))
        assertFalse(isAllowedDownloadUrl("not-a-url", allowHttp = true))
    }

    @Test
    fun `sha256Hex streams file across multiple 64KB buffers`() {
        val file = tempFolder.newFile("sample.apk")
        val payload = ByteArray(150_000) { (it * 31).toByte() }
        file.writeBytes(payload)

        val expected = MessageDigest.getInstance("SHA-256")
            .digest(payload)
            .joinToString("") { "%02x".format(it) }

        assertEquals(expected, sha256Hex(file))
    }

    @Test
    fun `matchesSha256 handles blank, case normalization, length, and mismatch`() {
        val digest = "0123456789abcdef0123456789abcdef0123456789abcdef0123456789abcdef"
        assertTrue(matchesSha256("", digest))
        assertTrue(matchesSha256("   ", digest))
        assertTrue(matchesSha256(digest.uppercase(), digest))
        assertTrue(matchesSha256("  ${digest.uppercase()}  ", digest))
        assertFalse(matchesSha256(digest.dropLast(1) + "0", digest))
        assertFalse(matchesSha256("short", digest))
        assertFalse(matchesSha256("sha256:$digest", digest))
        assertFalse(matchesSha256(digest, digest.dropLast(1)))
    }

    @Test
    fun `isCheckDue checks first run, clock rollback, and interval`() {
        val interval = UPDATE_CHECK_INTERVAL_MS
        assertTrue(isCheckDue(nowMs = 1_000L, lastCheckMs = 0L, intervalMs = interval))
        assertTrue(isCheckDue(nowMs = 1_000L, lastCheckMs = -5L, intervalMs = interval))
        assertTrue(isCheckDue(nowMs = 999L, lastCheckMs = 1_000L, intervalMs = interval))
        assertFalse(isCheckDue(nowMs = 1_000L + interval - 1L, lastCheckMs = 1_000L, intervalMs = interval))
        assertTrue(isCheckDue(nowMs = 1_000L + interval, lastCheckMs = 1_000L, intervalMs = interval))
    }
}
