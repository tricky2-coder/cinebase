package com.cinebase.tv

import android.app.Application
import coil.ImageLoader
import coil.ImageLoaderFactory
import coil.decode.SvgDecoder
import coil.disk.DiskCache
import coil.memory.MemoryCache
import com.cinebase.core.data.AppPreferences
import com.cinebase.core.data.CatalogRepository
import com.cinebase.core.data.LibraryRepository
import com.cinebase.core.data.PeopleRepository
import com.cinebase.core.data.ProgressSync
import com.cinebase.core.data.SecureTokenStore
import com.cinebase.core.data.SessionRepository
import com.cinebase.core.data.SessionState
import com.cinebase.core.model.TitleRef
import com.cinebase.tv.launcher.WatchNextPublisher
import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.launch
import com.cinebase.core.data.cache.CacheDatabase
import com.cinebase.core.network.ApiClient
import com.cinebase.core.network.CineApi
import kotlinx.coroutines.CoroutineScope
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.SupervisorJob

/**
 * Hand-wired dependencies (no DI framework: a TV app this size doesn't need one, and it keeps
 * cold start fast). One instance of each for the whole process.
 */
class AppContainer(app: Application) {
    val baseUrl: String = BuildConfig.BASE_URL
    val prefs = AppPreferences(app)
    private val tokens = SecureTokenStore(app)
    private val db = CacheDatabase.create(app)

    // SessionRepository needs the client and the client reports expiry to the session; break the
    // cycle with a late-bound callback.
    private var sessionRef: SessionRepository? = null
    val apiClient = ApiClient(baseUrl, tokens, onSessionExpired = { sessionRef?.onSessionExpired() })
    val api = CineApi(apiClient)

    /** Outlives screens, so "save progress on exit" finishes after the player closes. */
    val appScope = CoroutineScope(SupervisorJob() + Dispatchers.IO)

    val library = LibraryRepository(api)
    val catalog = CatalogRepository(api, db.snapshots())
    val progress = ProgressSync(api, db.pendingProgress(), appScope)
    val people = PeopleRepository(api)
    val session = SessionRepository(api, tokens, db.snapshots(), prefs, library, progress, people).also { sessionRef = it }

    fun resolve(pathOrUrl: String?): String? = apiClient.resolve(pathOrUrl)

    /** Title a launcher card asked to open (cinebase://title/...), consumed once a profile is active. */
    val pendingDeepLink = MutableStateFlow<TitleRef?>(null)

    private val watchNext = WatchNextPublisher(app, ::resolve)

    init {
        // Continue Watching -> home screen Watch Next row (Android TV / Google TV only)
        appScope.launch {
            session.bootstrap.collect { boot -> if (boot != null) watchNext.sync(boot.continueWatching) }
        }
        // Signed out (or the device was revoked): take our cards off the home screen
        appScope.launch {
            session.state.collect { if (it == SessionState.SignedOut) watchNext.clear() }
        }
        // After playback saves (pause / exit / next episode), refresh Continue Watching everywhere
        appScope.launch {
            progress.saved.collect { profileId ->
                if ((session.state.value as? SessionState.Ready)?.profile?.id == profileId) session.refreshBootstrap()
            }
        }
    }
}

class CineBaseApp : Application(), ImageLoaderFactory {
    lateinit var container: AppContainer
        private set

    override fun onCreate() {
        super.onCreate()
        container = AppContainer(this)
    }

    /** Coil tuned for TV sticks: 25% of the app's memory for decoded bitmaps, 250 MB on disk, SVG avatars. */
    override fun newImageLoader(): ImageLoader = ImageLoader.Builder(this)
        .okHttpClient { container.apiClient.mediaHttpClient }
        .memoryCache { MemoryCache.Builder(this).maxSizePercent(0.25).build() }
        .diskCache { DiskCache.Builder().directory(cacheDir.resolve("images")).maxSizeBytes(250L * 1024 * 1024).build() }
        .components { add(SvgDecoder.Factory()) }
        .crossfade(false)
        .build()
}
