package com.cinebase.core.player

import okhttp3.HttpUrl.Companion.toHttpUrlOrNull

/**
 * Ad / tracker / pop-under hosts blocked in the sniffer and the shielded WebView. Matches the host
 * and every parent domain ("a.b.doubleclick.net" -> "doubleclick.net"). Not exhaustive: the main
 * defences are blocking pop-up windows and off-site page navigations.
 */
object AdBlocklist {
    private val HOSTS = setOf(
        "doubleclick.net", "googlesyndication.com", "googleadservices.com", "adservice.google.com",
        "google-analytics.com", "googletagmanager.com", "googletagservices.com", "imasdk.googleapis.com",
        "amazon-adsystem.com", "adnxs.com", "adsrvr.org", "criteo.com", "criteo.net", "pubmatic.com",
        "rubiconproject.com", "openx.net", "taboola.com", "outbrain.com", "revcontent.com", "mgid.com",
        "popads.net", "popcash.net", "propellerads.com", "propellerclick.com", "adsterra.com",
        "adsterratools.com", "exoclick.com", "exosrv.com", "juicyads.com", "trafficjunky.net",
        "trafficstars.com", "hilltopads.net", "a-ads.com", "onclickads.net", "onclkds.com",
        "adcash.com", "clickadu.com", "admaven.com", "ad-maven.com", "richpush.co", "pushame.com",
        "monetag.com", "galaksion.com", "yandex.ru", "mc.yandex.ru", "hotjar.com", "scorecardresearch.com",
        "quantserve.com", "zedo.com", "adform.net", "bidswitch.net", "casalemedia.com", "smartadserver.com",
    )

    fun isBlocked(host: String?): Boolean {
        var h = host?.lowercase()?.trimEnd('.') ?: return false
        while (true) {
            if (h in HOSTS) return true
            val dot = h.indexOf('.')
            if (dot < 0) return false
            h = h.substring(dot + 1)
        }
    }
}

/** Which intercepted WebView requests are the stream we want. */
object SniffRules {
    // ".m3u8" at the end of the path or of a path segment ("/hls/a.m3u8/index" proxies exist); ".mp4" at the end
    private val HLS = Regex("""\.m3u8($|/)""", RegexOption.IGNORE_CASE)
    private val MP4 = Regex("""\.mp4$""", RegexOption.IGNORE_CASE)
    private val SUBTITLE = Regex("""\.(vtt|srt)$""", RegexOption.IGNORE_CASE)
    // Pre-roll / ad playlists that some embeds load before the film
    private val AD_PATH = Regex("""/(ads?|vast|vmap|preroll|promo)/""", RegexOption.IGNORE_CASE)
    // Seek-preview sprite/thumbnail WebVTT tracks must never be shown as captions
    private val PREVIEW_TRACK = Regex(
        """(?:^|[/_.-])(thumb(nail)?s?|sprites?|storyboards?|previews?|trickplay|scrubbing)(?:[/_.-]|\d|$)""",
        RegexOption.IGNORE_CASE,
    )
    private val PREVIEW_LABEL = Regex("""\b(thumb(nail)?s?|sprites?|storyboards?|previews?)\b""", RegexOption.IGNORE_CASE)

    fun isMedia(url: String): Boolean {
        val u = url.toHttpUrlOrNull() ?: return false
        if (AdBlocklist.isBlocked(u.host) || AD_PATH.containsMatchIn(u.encodedPath)) return false
        return HLS.containsMatchIn(u.encodedPath) || MP4.containsMatchIn(u.encodedPath)
    }

    fun isHls(url: String): Boolean = url.toHttpUrlOrNull()?.let { HLS.containsMatchIn(it.encodedPath) } ?: false

    fun isSubtitle(url: String): Boolean =
        url.toHttpUrlOrNull()?.let { SUBTITLE.containsMatchIn(it.encodedPath) && !isPreviewSubtitle(url) } ?: false

    /** True for seek-preview sprite/thumbnail WebVTT tracks that must not be shown as captions. */
    fun isPreviewSubtitle(url: String, label: String = ""): Boolean {
        val path = url.substringBefore('?').substringBefore('#')
        return PREVIEW_TRACK.containsMatchIn(path) || (label.isNotBlank() && PREVIEW_LABEL.containsMatchIn(label))
    }

    /** Headers worth replaying from the page's request when ExoPlayer fetches the stream. */
    val FORWARDED_HEADERS = setOf("referer", "origin", "cookie", "user-agent", "accept-language")
}
