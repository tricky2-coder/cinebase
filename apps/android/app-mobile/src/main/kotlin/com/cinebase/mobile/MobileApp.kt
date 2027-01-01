package com.cinebase.mobile

import android.app.Application
import coil.ImageLoader
import coil.ImageLoaderFactory
import coil.decode.SvgDecoder
import coil.disk.DiskCache
import coil.memory.MemoryCache
import com.cinebase.core.data.AppPreferences
import com.cinebase.core.data.AppUpdater
import com.cinebase.core.data.CatalogRepository
import com.cinebase.core.data.LibraryRepository
import com.cinebase.core.data.PeopleRepository
import com.cinebase.core.data.PreferredServer
import com.cinebase.core.data.ProgressSync
import com.cinebase.core.data.SecureTokenStore
import com.cinebase.core.data.SessionRepository
import com.cinebase.core.data.SessionState
import com.cinebase.core.data.cache.CacheDatabase
import com.cinebase.core.network.ApiClient
import com.cinebase.core.network.CineApi
import kotlinx.coroutines.CoroutineScope
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.SupervisorJob
import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.launch

/** Same wiring as the TV app's AppContainer, minus the TV launcher integration. */
class MobileContainer(app: Application) {
    val baseUrl: String = BuildConfig.BASE_URL
    val prefs = AppPreferences(app, defaultServer = PreferredServer.DIRECT)
    val mobile = MobilePrefs(app)
    /** A cinebase:// link that opened the app, as a website address. MainScreen takes it. */
    val pendingLink = MutableStateFlow<String?>(null)
    private val tokens = SecureTokenStore(app)
    val cache get() = db.snapshots()
    private val db = CacheDatabase.create(app)

    private var sessionRef: SessionRepository? = null
    val apiClient = ApiClient(baseUrl, tokens, onSessionExpired = { sessionRef?.onSessionExpired() })
    val api = CineApi(apiClient)

    /** Outlives screens, so "save progress on exit" finishes after the player closes. */
    val appScope = CoroutineScope(SupervisorJob() + Dispatchers.IO)

    val library = LibraryRepository(api)
    val catalog = CatalogRepository(api, db.snapshots())
    val progress = ProgressSync(api, db.pendingProgress(), appScope)
    val people = PeopleRepository(api)
    val session = SessionRepository(api, tokens, db.snapshots(), prefs, library, progress, people, platform = "android-phone", opensOffline = true, scope = appScope)
        .also { sessionRef = it }
    val updater = AppUpdater(
        context = app,
        api = api,
        httpClient = apiClient.externalHttpClient,
        currentCode = BuildConfig.VERSION_CODE,
        currentName = BuildConfig.VERSION_NAME,
        isTv = false,
        allowHttp = BuildConfig.DEBUG,
        scope = appScope,
    )

    private var restored = false
    /** [resume] = Android had closed the app in the background and now brings it back as it was. */
    fun restoreOnce(resume: Boolean) {
        if (restored) return
        restored = true
        appScope.launch { session.restore(resume) }
    }

    fun resolve(pathOrUrl: String?): String? = apiClient.resolve(pathOrUrl)

    init {
        // After playback saves (pause / exit / next episode), refresh Continue Watching
        appScope.launch {
            progress.saved.collect { profileId ->
                if ((session.state.value as? SessionState.Ready)?.profile?.id == profileId) session.refreshBootstrap()
            }
        }
    }
}

class MobileApp : Application(), ImageLoaderFactory {
    lateinit var container: MobileContainer
        private set

    override fun onCreate() {
        super.onCreate()
        container = MobileContainer(this)
    }

    override fun newImageLoader(): ImageLoader = ImageLoader.Builder(this)
        .okHttpClient { container.apiClient.mediaHttpClient }
        .memoryCache { MemoryCache.Builder(this).maxSizePercent(0.25).build() }
        .diskCache { DiskCache.Builder().directory(cacheDir.resolve("images")).maxSizeBytes(250L * 1024 * 1024).build() }
        .components { add(SvgDecoder.Factory()) }
        .build()
}
