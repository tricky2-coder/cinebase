package com.cinebase.core.player

import android.annotation.SuppressLint
import android.content.Context
import android.os.Handler
import android.os.Looper
import android.view.KeyEvent
import android.webkit.CookieManager
import android.webkit.JavascriptInterface
import android.webkit.RenderProcessGoneDetail
import android.webkit.WebChromeClient
import android.webkit.WebResourceRequest
import android.webkit.WebResourceResponse
import android.webkit.WebSettings
import android.webkit.WebView
import android.webkit.WebViewClient
import kotlinx.coroutines.CompletableDeferred
import kotlinx.coroutines.withTimeoutOrNull
import okhttp3.HttpUrl.Companion.toHttpUrlOrNull
import java.io.ByteArrayInputStream
import java.util.concurrent.CopyOnWriteArrayList

/** What the sniffer captured from an embed page. */
data class SniffResult(
    val url: String,
    val isHls: Boolean,
    val headers: Map<String, String>,
    val subtitles: List<String>,
)

private fun emptyResponse() = WebResourceResponse(
    "text/plain", "utf-8", 204, "No Content", emptyMap(), ByteArrayInputStream(ByteArray(0)),
)

@SuppressLint("SetJavaScriptEnabled")
private fun WebView.applyPlayerSettings(userAgent: String, loadImages: Boolean) {
    settings.apply {
        javaScriptEnabled = true
        domStorageEnabled = true
        mediaPlaybackRequiresUserGesture = false
        userAgentString = userAgent
        loadsImagesAutomatically = loadImages
        blockNetworkImage = !loadImages
        // Pop-ups go to onCreateWindow, which refuses them
        setSupportMultipleWindows(true)
        javaScriptCanOpenWindowsAutomatically = false
        mixedContentMode = WebSettings.MIXED_CONTENT_NEVER_ALLOW
        cacheMode = WebSettings.LOAD_DEFAULT
    }
    CookieManager.getInstance().setAcceptThirdPartyCookies(this, true)
    webChromeClient = object : WebChromeClient() {
        override fun onCreateWindow(view: WebView?, isDialog: Boolean, isUserGesture: Boolean, resultMsg: android.os.Message?): Boolean = false
    }
}

/**
 * Ad redirects replace the whole page. Allow the embed's mirror domain (apex <-> www. and
 * subdomains, e.g. www.vidy.st <-> vidy.st) and server-side redirects; refuse any other
 * top-level navigation. Sub-frames are left alone.
 */
internal fun isBlockedNavigationHost(targetHost: String?, pageHost: String): Boolean {
    val target = targetHost?.trim()?.trimEnd('.')?.lowercase().orEmpty()
    val page = pageHost.trim().trimEnd('.').lowercase()
    if (target.isEmpty() || page.isEmpty()) return true
    val pageBase = page.removePrefix("www.")
    if (pageBase.isEmpty()) return true
    return target != pageBase && !target.endsWith(".$pageBase")
}

private fun isBlockedNavigation(request: WebResourceRequest, pageHost: String): Boolean {
    if (!request.isForMainFrame || request.isRedirect) return false
    return isBlockedNavigationHost(request.url.host, pageHost)
}

/**
 * Matches the website's referrer policy: send the app server origin only to embed.pstream.cfd
 * (`strict-origin`), and omit Referer for Vidy and all other mirrors (`no-referrer`).
 */
internal fun embedRequestHeaders(pageUrl: String, referer: String?): Map<String, String> {
    val host = pageUrl.toHttpUrlOrNull()?.host ?: return emptyMap()
    val cleanReferer = referer?.trim()?.takeIf { it.isNotEmpty() } ?: return emptyMap()
    return if (host.equals(PlaybackSources.SERVER_1, ignoreCase = true)) {
        mapOf("Referer" to cleanReferer)
    } else {
        emptyMap()
    }
}

/**
 * Stage A (plan.md §3.3): load an embed page in a hidden WebView and capture the first HLS/MP4
 * request it makes, with the headers the stream host expects, so ExoPlayer can play it natively.
 *
 * Create with an Activity context and keep [view] attached (full size, alpha 0, behind an
 * opaque loading screen): some players don't start in a detached or 1-pixel WebView.
 * Call [sniff] on the main thread; [destroy] when done.
 */
class MediaSniffer(context: Context) {
    val view: WebView = WebView(context)
    private val userAgent: String = UserAgents.browser(view.settings.userAgentString)
    /** Set when low memory killed the renderer: the view may then only be destroyed. */
    private var rendererGone = false
    private var destroyed = false

    init {
        view.applyPlayerSettings(userAgent, loadImages = false)
        view.alpha = 0f
        view.isFocusable = false
        view.isFocusableInTouchMode = false
    }

    /** @return the stream, or null if none was seen within [timeoutMs] (then use Stage B). */
    suspend fun sniff(pageUrl: String, timeoutMs: Long = DEFAULT_TIMEOUT_MS, referer: String? = null): SniffResult? {
        if (rendererGone) return null // a dead WebView can't load anything; Stage B gets a fresh one
        val pageHost = pageUrl.toHttpUrlOrNull()?.host ?: return null
        val pageOrigin = pageUrl.toHttpUrlOrNull()?.let { "${it.scheme}://${it.host}/" } ?: return null
        val found = CompletableDeferred<SniffResult>()
        val subtitles = CopyOnWriteArrayList<String>()

        view.webViewClient = object : WebViewClient() {
            // Runs on a WebView background thread
            override fun shouldInterceptRequest(v: WebView, request: WebResourceRequest): WebResourceResponse? {
                val url = request.url.toString()
                if (AdBlocklist.isBlocked(request.url.host)) return emptyResponse()
                if (SniffRules.isSubtitle(url)) {
                    subtitles += url
                    return null
                }
                if (!found.isCompleted && SniffRules.isMedia(url)) {
                    val headers = LinkedHashMap<String, String>()
                    request.requestHeaders?.forEach { (name, value) ->
                        if (name.lowercase() in SniffRules.FORWARDED_HEADERS && !name.equals("User-Agent", ignoreCase = true)) headers[name] = value
                    }
                    if (headers.keys.none { it.equals("Referer", ignoreCase = true) }) headers["Referer"] = pageOrigin
                    CookieManager.getInstance().getCookie(url)?.takeIf { it.isNotBlank() }?.let { headers["Cookie"] = it }
                    found.complete(SniffResult(url, SniffRules.isHls(url), headers, subtitles.toList()))
                    // Don't let the page use the stream URL itself: some hosts hand out one-time links
                    return emptyResponse()
                }
                return null
            }

            override fun shouldOverrideUrlLoading(v: WebView, request: WebResourceRequest): Boolean =
                isBlockedNavigation(request, pageHost)

            override fun onPageFinished(v: WebView, url: String?) {
                v.evaluateJavascript(MUTE_JS, null)
            }

            // Low memory can kill the WebView's renderer; the default kills the whole app with it.
            // Give up on sniffing instead (the screen then shows Stage B in a fresh WebView).
            override fun onRenderProcessGone(v: WebView, detail: RenderProcessGoneDetail): Boolean {
                rendererGone = true
                found.completeExceptionally(IllegalStateException("WebView renderer gone"))
                return true
            }
        }
        val headers = embedRequestHeaders(pageUrl, referer)
        if (headers.isNotEmpty()) view.loadUrl(pageUrl, headers) else view.loadUrl(pageUrl)
        return try {
            withTimeoutOrNull(timeoutMs) { found.await() }?.let { it.copy(subtitles = it.subtitles.ifEmpty { subtitles.toList() }) }
        } catch (e: IllegalStateException) {
            null // renderer gone: nothing was found
        } finally {
            if (!rendererGone && !destroyed) {
                view.stopLoading()
                view.loadUrl("about:blank")
            }
        }
    }

    /** Headers + UA to replay when ExoPlayer fetches a sniffed stream. */
    fun toStream(result: SniffResult): ResolvedStream = ResolvedStream(
        url = result.url,
        isHls = result.isHls,
        headers = result.headers,
        userAgent = userAgent,
        subtitles = result.subtitles.map { SubtitleTrack(it, label = null, isDefault = false) },
    )

    fun destroy() {
        destroyed = true
        if (!rendererGone) view.stopLoading()
        view.destroy()
    }

    companion object {
        const val DEFAULT_TIMEOUT_MS = 8_000L
        private const val MUTE_JS = "document.querySelectorAll('video,audio').forEach(function(m){m.muted=true;});"
    }
}

/**
 * Stage B (plan.md §3.3): the embed page itself, full screen, with pop-ups refused, off-site
 * redirects blocked and known ad hosts answered with nothing. Remote keys: the WebView turns the
 * D-pad into arrow keys (which most embed players use for seeking); play/pause/fast-forward/rewind
 * media keys are mapped by [handleMediaKey]. Progress comes from the embed's own player events
 * (Vidy / P-Stream post them to the page) or, failing that, from polling a <video> element.
 */
@SuppressLint("JavascriptInterface", "AddJavascriptInterface")
class ShieldedWebPlayer(context: Context, private val listener: Listener) {

    interface Listener {
        fun onProgress(positionSeconds: Double, durationSeconds: Double)
        fun onEnded()
        /** The renderer was killed (low memory); this player is dead and has been destroyed. */
        fun onRendererGone() {}
    }

    val view: WebView = WebView(context)
    private val main = Handler(Looper.getMainLooper())
    private var pageHost: String = ""
    private var destroyed = false
    private var rendererGone = false

    private val poll = object : Runnable {
        override fun run() {
            if (destroyed || rendererGone) return
            view.evaluateJavascript(POLL_JS) { result -> parsePoll(result) }
            main.postDelayed(this, 5_000)
        }
    }

    init {
        view.applyPlayerSettings(UserAgents.browser(view.settings.userAgentString), loadImages = true)
        view.isFocusable = true
        view.isFocusableInTouchMode = true
        // Only primitives cross this bridge, and it only reports playback time
        view.addJavascriptInterface(Bridge(), "CineBridge")
        view.webViewClient = object : WebViewClient() {
            override fun shouldInterceptRequest(v: WebView, request: WebResourceRequest): WebResourceResponse? =
                if (AdBlocklist.isBlocked(request.url.host)) emptyResponse() else null

            override fun shouldOverrideUrlLoading(v: WebView, request: WebResourceRequest): Boolean =
                isBlockedNavigation(request, pageHost)

            override fun onPageFinished(v: WebView, url: String?) {
                v.evaluateJavascript(BRIDGE_JS, null)
            }

            // The default for a killed renderer is to kill the app. Stop using this WebView (it can't
            // be reused) and let the screen hand over; its teardown destroys the view.
            override fun onRenderProcessGone(v: WebView, detail: RenderProcessGoneDetail): Boolean {
                if (!destroyed && !rendererGone) {
                    rendererGone = true
                    main.removeCallbacks(poll)
                    listener.onRendererGone()
                }
                return true
            }
        }
        view.setOnKeyListener { _, keyCode, event ->
            if (event.action == KeyEvent.ACTION_DOWN && keyCode in MEDIA_KEYS) {
                handleMediaKey(keyCode)
                true
            } else false
        }
    }

    fun load(url: String, referer: String? = null) {
        pageHost = url.toHttpUrlOrNull()?.host ?: ""
        val headers = embedRequestHeaders(url, referer)
        if (headers.isNotEmpty()) view.loadUrl(url, headers) else view.loadUrl(url)
        main.removeCallbacks(poll)
        main.postDelayed(poll, 5_000)
    }

    /** Play/pause and ±10 s for remote media keys. Falls back to keyboard keys for players in iframes. */
    fun handleMediaKey(keyCode: Int) {
        val (script, fallbackKey) = when (keyCode) {
            KeyEvent.KEYCODE_MEDIA_PLAY_PAUSE, KeyEvent.KEYCODE_MEDIA_PLAY, KeyEvent.KEYCODE_MEDIA_PAUSE ->
                "(function(){var v=document.querySelector('video');if(!v)return 'none';if(v.paused)v.play();else v.pause();return 'ok';})()" to KeyEvent.KEYCODE_SPACE
            KeyEvent.KEYCODE_MEDIA_FAST_FORWARD ->
                "(function(){var v=document.querySelector('video');if(!v)return 'none';v.currentTime=Math.min(v.duration||1e9,v.currentTime+10);return 'ok';})()" to KeyEvent.KEYCODE_DPAD_RIGHT
            KeyEvent.KEYCODE_MEDIA_REWIND ->
                "(function(){var v=document.querySelector('video');if(!v)return 'none';v.currentTime=Math.max(0,v.currentTime-10);return 'ok';})()" to KeyEvent.KEYCODE_DPAD_LEFT
            else -> return
        }
        view.evaluateJavascript(script) { result ->
            if (result == null || result.contains("none")) {
                view.dispatchKeyEvent(KeyEvent(KeyEvent.ACTION_DOWN, fallbackKey))
                view.dispatchKeyEvent(KeyEvent(KeyEvent.ACTION_UP, fallbackKey))
            }
        }
    }

    /** App went to the background: pause the page's video and its timers. */
    fun onHostPaused() {
        if (destroyed || rendererGone) return
        view.evaluateJavascript("document.querySelectorAll('video').forEach(function(v){try{v.pause();}catch(e){}});", null)
        view.onPause()
    }

    /** Back in the foreground: timers resume; the video stays paused until the viewer plays it. */
    fun onHostResumed() {
        if (destroyed || rendererGone) return
        view.onResume()
    }

    fun destroy() {
        if (destroyed) return
        destroyed = true
        main.removeCallbacks(poll)
        if (!rendererGone) {
            view.stopLoading()
            view.removeJavascriptInterface("CineBridge")
        }
        view.destroy()
    }

    private fun parsePoll(result: String?) {
        // evaluateJavascript returns a JSON string literal, e.g. "\"12.5,1440,false\""
        val parts = result?.trim('"')?.split(',') ?: return
        if (parts.size < 3) return
        val position = parts[0].toDoubleOrNull() ?: return
        val duration = parts[1].toDoubleOrNull() ?: return
        if (position >= 0 && duration > 0 && duration.isFinite()) listener.onProgress(position, duration)
        if (parts[2] == "true") listener.onEnded()
    }

    private inner class Bridge {
        // Called on the WebView's JavaBridge thread
        @JavascriptInterface
        fun onPlayerEvent(event: String?, time: Double, duration: Double, origin: String?) {
            main.post {
                if (destroyed) return@post
                // Ad frames can post look-alike player events; ignore known ad hosts
                if (AdBlocklist.isBlocked(origin?.toHttpUrlOrNull()?.host)) return@post
                if (time >= 0 && duration > 0 && duration.isFinite()) listener.onProgress(time, duration)
                if (event == "ended" || event == "complete") listener.onEnded()
            }
        }
    }

    private companion object {
        val MEDIA_KEYS = setOf(
            KeyEvent.KEYCODE_MEDIA_PLAY_PAUSE, KeyEvent.KEYCODE_MEDIA_PLAY, KeyEvent.KEYCODE_MEDIA_PAUSE,
            KeyEvent.KEYCODE_MEDIA_FAST_FORWARD, KeyEvent.KEYCODE_MEDIA_REWIND,
        )

        // Vidy / P-Stream post { type: 'PLAYER_EVENT', data: { event, currentTime, duration } } or
        // { type: 'pstream', event, time, duration } to their parent; as the top page, that is us.
        // Only three numbers/strings are forwarded, never the whole message.
        const val BRIDGE_JS = """
(function(){
  if (window.__cineBridge) return; window.__cineBridge = true;
  window.addEventListener('message', function(e){
    try {
      var d = e.data; if (typeof d === 'string') d = JSON.parse(d);
      if (!d || typeof d !== 'object' || d.type === 'MEDIA_DATA') return;
      var s = (d.data && typeof d.data === 'object') ? d.data : d;
      var ev = s.event || d.event; if (typeof ev !== 'string') return;
      var t = s.currentTime != null ? s.currentTime : (d.currentTime != null ? d.currentTime : d.time);
      var dur = s.duration != null ? s.duration : d.duration;
      CineBridge.onPlayerEvent(String(ev), Number(t) >= 0 ? Number(t) : -1, Number(dur) > 0 ? Number(dur) : -1, String(e.origin || ''));
    } catch (x) {}
  });
})();"""

        const val POLL_JS =
            "(function(){var v=document.querySelector('video');if(!v)return '';return v.currentTime+','+v.duration+','+v.ended;})()"
    }
}
