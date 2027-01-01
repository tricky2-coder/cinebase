package com.cinebase.core.data

import android.content.ActivityNotFoundException
import android.content.Context
import android.content.Intent
import android.net.Uri
import android.provider.Settings
import androidx.core.content.FileProvider
import androidx.core.content.edit
import com.cinebase.core.model.AppPlatformUpdate
import com.cinebase.core.network.CineApi
import com.cinebase.core.network.await
import kotlinx.coroutines.CancellationException
import kotlinx.coroutines.CoroutineScope
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.Job
import kotlinx.coroutines.ensureActive
import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.flow.StateFlow
import kotlinx.coroutines.flow.asStateFlow
import kotlinx.coroutines.launch
import okhttp3.OkHttpClient
import okhttp3.Request
import java.io.File
import java.io.IOException
import java.util.concurrent.TimeUnit
import java.util.concurrent.atomic.AtomicLong

sealed interface UpdateState {
    data object Idle : UpdateState
    data object Checking : UpdateState
    data object UpToDate : UpdateState
    data class Available(val update: AppPlatformUpdate, val forced: Boolean, val fromManual: Boolean) : UpdateState
    data class Downloading(
        val update: AppPlatformUpdate,
        val forced: Boolean,
        val percent: Int,
        val downloadedBytes: Long,
        val totalBytes: Long,
    ) : UpdateState
    data class ReadyToInstall(val update: AppPlatformUpdate, val forced: Boolean, val apkPath: String) : UpdateState
    data class NeedsInstallPermission(val update: AppPlatformUpdate, val forced: Boolean, val apkPath: String) : UpdateState
    data class Error(val update: AppPlatformUpdate?, val forced: Boolean, val message: String) : UpdateState
}

/**
 * Shared Level-2 in-app APK updater for TV and mobile clients.
 *
 * Pass [com.cinebase.core.network.ApiClient.externalHttpClient] as [httpClient] so release
 * downloads never carry CineBase Bearer tokens or session cookies.
 */
class AppUpdater(
    context: Context,
    private val api: CineApi,
    httpClient: OkHttpClient,
    private val currentCode: Int,
    private val currentName: String,
    private val isTv: Boolean,
    private val allowHttp: Boolean,
    private val scope: CoroutineScope,
) {
    private val appContext = context.applicationContext
    private val prefs = appContext.getSharedPreferences(PREFS_NAME, Context.MODE_PRIVATE)

    private val downloadClient: OkHttpClient = httpClient.newBuilder()
        .callTimeout(0, TimeUnit.MILLISECONDS)
        .readTimeout(60, TimeUnit.SECONDS)
        .followRedirects(true)
        .followSslRedirects(true)
        .build()

    private val updatesDir = File(appContext.cacheDir, "updates")
    private val apkFile = File(updatesDir, "update.apk")
    private val partFile = File(updatesDir, "update.apk.part")

    private val fileLock = Any()
    private val downloadToken = AtomicLong(0L)

    @Volatile
    private var checkJob: Job? = null

    @Volatile
    private var downloadJob: Job? = null

    @Volatile
    private var pendingInstall: PendingInstall? = null

    private val _state = MutableStateFlow<UpdateState>(UpdateState.Idle)
    val state: StateFlow<UpdateState> = _state.asStateFlow()

    private val _hasUpdateBadge = MutableStateFlow(false)
    val hasUpdateBadge: StateFlow<Boolean> = _hasUpdateBadge.asStateFlow()

    private val _latestAvailable = MutableStateFlow<AppPlatformUpdate?>(null)
    val latestAvailable: StateFlow<AppPlatformUpdate?> = _latestAvailable.asStateFlow()

    private val _lastCheckStatus = MutableStateFlow<String?>(null)
    val lastCheckStatus: StateFlow<String?> = _lastCheckStatus.asStateFlow()

    init {
        cleanupOldApks()
    }

    /**
     * Runs a throttled, silent update check in the background. Never surfaces network/parse errors
     * and never replaces an active download, install flow, or forced update dialog.
     */
    fun checkIfDue() {
        if (isProtectedState(_state.value)) return
        if (checkJob?.isActive == true) return
        val lastCheckMs = prefs.getLong(KEY_LAST_CHECK_MS, 0L)
        if (!isCheckDue(System.currentTimeMillis(), lastCheckMs)) return

        checkJob = scope.launch(Dispatchers.IO) {
            try {
                val response = api.appVersion()
                val update = if (isTv) response.tv else response.mobile
                val nowMs = System.currentTimeMillis()
                prefs.edit { putLong(KEY_LAST_CHECK_MS, nowMs) }
                val dismissedCode = prefs.getInt(KEY_DISMISSED_CODE, 0)
                val decision = evaluateUpdate(currentCode, update, dismissedCode, manual = false)

                _hasUpdateBadge.value = decision.hasBadge
                if (decision.hasBadge) {
                    _latestAvailable.value = update
                    _lastCheckStatus.value = formatAvailable(update)
                    if (decision.shouldPrompt && !isProtectedState(_state.value)) {
                        _state.value = UpdateState.Available(
                            update = update,
                            forced = decision.outcome == UpdateCheckOutcome.FORCED_UPDATE,
                            fromManual = false,
                        )
                    }
                } else {
                    _latestAvailable.value = null
                    _lastCheckStatus.value = formatUpToDate()
                    val current = _state.value
                    if (current is UpdateState.Available && !current.forced) {
                        _state.value = UpdateState.Idle
                    }
                }
            } catch (e: CancellationException) {
                throw e
            } catch (_: Exception) {
                // Silent background check: never block startup or disrupt the user.
            }
        }
    }

    /** Performs an immediate manual update check, bypassing throttling and dismissed version state. */
    fun checkNow() {
        val current = _state.value
        if (current is UpdateState.Downloading ||
            current is UpdateState.NeedsInstallPermission ||
            current is UpdateState.ReadyToInstall
        ) {
            return
        }
        checkJob?.cancel()
        _state.value = UpdateState.Checking

        checkJob = scope.launch(Dispatchers.IO) {
            try {
                val response = api.appVersion()
                val update = if (isTv) response.tv else response.mobile
                val nowMs = System.currentTimeMillis()
                prefs.edit { putLong(KEY_LAST_CHECK_MS, nowMs) }
                val dismissedCode = prefs.getInt(KEY_DISMISSED_CODE, 0)
                val decision = evaluateUpdate(currentCode, update, dismissedCode, manual = true)

                _hasUpdateBadge.value = decision.hasBadge
                if (decision.hasBadge) {
                    _latestAvailable.value = update
                    _lastCheckStatus.value = formatAvailable(update)
                    _state.value = UpdateState.Available(
                        update = update,
                        forced = decision.outcome == UpdateCheckOutcome.FORCED_UPDATE,
                        fromManual = true,
                    )
                } else {
                    _latestAvailable.value = null
                    _lastCheckStatus.value = formatUpToDate()
                    _state.value = UpdateState.UpToDate
                }
            } catch (e: CancellationException) {
                throw e
            } catch (e: Exception) {
                _lastCheckStatus.value = "Update check failed"
                _state.value = UpdateState.Error(
                    update = null,
                    forced = false,
                    message = e.message?.takeIf { it.isNotBlank() } ?: "Could not check for updates",
                )
            }
        }
    }

    /** Dismisses a non-forced prompt while keeping the update badge visible in Settings. */
    fun dismiss() {
        when (val current = _state.value) {
            is UpdateState.Available -> {
                if (current.forced) return
                saveDismissed(current.update.latestCode)
                _state.value = UpdateState.Idle
            }
            is UpdateState.ReadyToInstall -> {
                if (current.forced) return
                saveDismissed(current.update.latestCode)
                pendingInstall = null
                deleteApksAsync()
                _state.value = UpdateState.Idle
            }
            is UpdateState.NeedsInstallPermission -> {
                if (current.forced) return
                saveDismissed(current.update.latestCode)
                pendingInstall = null
                deleteApksAsync()
                _state.value = UpdateState.Idle
            }
            is UpdateState.Error -> {
                if (current.forced) return
                current.update?.let { saveDismissed(it.latestCode) }
                pendingInstall = null
                _state.value = UpdateState.Idle
            }
            UpdateState.UpToDate -> {
                _state.value = UpdateState.Idle
            }
            UpdateState.Idle,
            UpdateState.Checking,
            is UpdateState.Downloading,
            -> Unit
        }
    }

    /** Streams [update]'s APK to cache storage, verifies SHA-256 when provided, and launches install. */
    fun startDownload(update: AppPlatformUpdate, forced: Boolean) {
        if (!isAllowedDownloadUrl(update.url, allowHttp)) {
            _state.value = UpdateState.Error(update, forced, "Insecure or invalid update URL")
            return
        }

        val token = downloadToken.incrementAndGet()
        downloadJob?.cancel()
        pendingInstall = null
        _state.value = UpdateState.Downloading(
            update = update,
            forced = forced,
            percent = 0,
            downloadedBytes = 0L,
            totalBytes = -1L,
        )

        downloadJob = scope.launch(Dispatchers.IO) {
            try {
                synchronized(fileLock) {
                    if (downloadToken.get() != token) return@launch
                    updatesDir.mkdirs()
                    partFile.delete()
                    apkFile.delete()
                }

                val request = Request.Builder().url(update.url.trim()).get().build()
                val response = downloadClient.newCall(request).await()
                response.use { r ->
                    if (!r.isSuccessful) {
                        throw IOException("Download failed (HTTP ${r.code})")
                    }
                    val body = r.body ?: throw IOException("Empty download response")
                    val totalBytes = body.contentLength()
                    var downloadedBytes = 0L
                    var lastPercent = 0
                    var lastEmitMs = System.nanoTime() / 1_000_000L

                    body.byteStream().use { input ->
                        partFile.outputStream().use { output ->
                            val buffer = ByteArray(DOWNLOAD_BUFFER_BYTES)
                            while (true) {
                                ensureActive()
                                val read = input.read(buffer)
                                if (read == -1) break
                                output.write(buffer, 0, read)
                                downloadedBytes += read

                                val percent = if (totalBytes > 0L) {
                                    ((downloadedBytes * 100L) / totalBytes).toInt().coerceIn(0, 100)
                                } else {
                                    0
                                }
                                val nowMs = System.nanoTime() / 1_000_000L
                                if (downloadToken.get() == token &&
                                    (percent > lastPercent || nowMs - lastEmitMs >= PROGRESS_THROTTLE_MS)
                                ) {
                                    lastPercent = percent
                                    lastEmitMs = nowMs
                                    _state.value = UpdateState.Downloading(
                                        update = update,
                                        forced = forced,
                                        percent = percent,
                                        downloadedBytes = downloadedBytes,
                                        totalBytes = totalBytes,
                                    )
                                }
                            }
                            output.flush()
                        }
                    }

                    ensureActive()
                    if (totalBytes > 0L && downloadedBytes != totalBytes) {
                        throw IOException("Incomplete download")
                    }
                }

                synchronized(fileLock) {
                    if (downloadToken.get() != token) {
                        partFile.delete()
                        return@launch
                    }
                    if (apkFile.exists()) apkFile.delete()
                    if (!partFile.renameTo(apkFile)) {
                        throw IOException("Could not save update file")
                    }
                }

                if (update.sha256.isNotBlank()) {
                    val actualSha = sha256Hex(apkFile)
                    if (!matchesSha256(update.sha256, actualSha)) {
                        synchronized(fileLock) {
                            if (downloadToken.get() == token) apkFile.delete()
                        }
                        if (downloadToken.get() == token) {
                            _state.value = UpdateState.Error(
                                update = update,
                                forced = forced,
                                message = "Update verification failed (checksum mismatch)",
                            )
                        }
                        return@launch
                    }
                }

                ensureActive()
                if (downloadToken.get() == token) {
                    tryLaunchInstall(apkFile, update, forced)
                }
            } catch (e: CancellationException) {
                synchronized(fileLock) {
                    if (downloadToken.get() == token) {
                        partFile.delete()
                    }
                }
                throw e
            } catch (e: Exception) {
                synchronized(fileLock) {
                    if (downloadToken.get() == token) {
                        partFile.delete()
                    }
                }
                if (downloadToken.get() == token) {
                    _state.value = UpdateState.Error(
                        update = update,
                        forced = forced,
                        message = e.message?.takeIf { it.isNotBlank() } ?: "Download failed",
                    )
                }
            }
        }
    }

    /** Cancels an active APK download, removes the partial file, and returns to [UpdateState.Available]. */
    fun cancelDownload() {
        val current = _state.value as? UpdateState.Downloading ?: return
        val cancelToken = downloadToken.incrementAndGet()
        downloadJob?.cancel()
        downloadJob = null
        scope.launch(Dispatchers.IO) {
            synchronized(fileLock) {
                if (downloadToken.get() == cancelToken) {
                    partFile.delete()
                }
            }
        }
        _state.value = UpdateState.Available(
            update = current.update,
            forced = current.forced,
            fromManual = false,
        )
    }

    /**
     * Requests install-unknown-apps permission when needed, otherwise hands [apkFile] to the
     * system package installer via FileProvider.
     */
    fun tryLaunchInstall(
        apkFile: File = File(updatesDir, "update.apk"),
        update: AppPlatformUpdate,
        forced: Boolean,
    ) {
        if (!apkFile.exists()) {
            pendingInstall = null
            _state.value = UpdateState.Error(update, forced, "Downloaded update file is missing")
            return
        }

        if (!appContext.packageManager.canRequestPackageInstalls()) {
            pendingInstall = PendingInstall(apkFile, update, forced)
            _state.value = UpdateState.NeedsInstallPermission(update, forced, apkFile.absolutePath)
            return
        }

        pendingInstall = null
        try {
            val uri = FileProvider.getUriForFile(
                appContext,
                "${appContext.packageName}.fileprovider",
                apkFile,
            )
            val intent = Intent(Intent.ACTION_VIEW)
                .setDataAndType(uri, APK_MIME_TYPE)
                .addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION or Intent.FLAG_ACTIVITY_NEW_TASK)
            appContext.startActivity(intent)
            _state.value = UpdateState.ReadyToInstall(update, forced, apkFile.absolutePath)
        } catch (e: ActivityNotFoundException) {
            _state.value = UpdateState.Error(
                update = update,
                forced = forced,
                message = e.message?.takeIf { it.isNotBlank() } ?: "No installer available on this device",
            )
        } catch (e: SecurityException) {
            _state.value = UpdateState.Error(
                update = update,
                forced = forced,
                message = e.message?.takeIf { it.isNotBlank() } ?: "Permission denied launching installer",
            )
        } catch (e: IllegalArgumentException) {
            _state.value = UpdateState.Error(
                update = update,
                forced = forced,
                message = e.message?.takeIf { it.isNotBlank() } ?: "Could not share update file with installer",
            )
        }
    }

    /** Opens the system screen allowing this app to install unknown APK packages. */
    fun openInstallPermissionSettings() {
        val packageUri = Uri.parse("package:${appContext.packageName}")
        val manageIntent = Intent(Settings.ACTION_MANAGE_UNKNOWN_APP_SOURCES, packageUri)
            .addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)
        try {
            appContext.startActivity(manageIntent)
            return
        } catch (_: ActivityNotFoundException) {
            // Fall through to app details for TV ROMs without the dedicated screen.
        } catch (_: SecurityException) {
            // Fall through to app details for restricted TV ROMs.
        }

        val fallbackIntent = Intent(Settings.ACTION_APPLICATION_DETAILS_SETTINGS, packageUri)
            .addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)
        try {
            appContext.startActivity(fallbackIntent)
        } catch (_: ActivityNotFoundException) {
            // Leave state at NeedsInstallPermission so the user can grant access manually.
        } catch (_: SecurityException) {
            // Leave state at NeedsInstallPermission so the user can grant access manually.
        }
    }

    /** Resumes launching the installer when returning from Settings after granting install permission. */
    fun onHostResume() {
        val current = _state.value as? UpdateState.NeedsInstallPermission ?: return
        if (!appContext.packageManager.canRequestPackageInstalls()) return
        val pending = pendingInstall
        if (pending != null) {
            tryLaunchInstall(pending.apkFile, pending.update, pending.forced)
        } else {
            tryLaunchInstall(File(current.apkPath), current.update, current.forced)
        }
    }

    private fun cleanupOldApks() {
        val snapshotToken = downloadToken.get()
        scope.launch(Dispatchers.IO) {
            synchronized(fileLock) {
                if (downloadToken.get() == snapshotToken && downloadJob?.isActive != true) {
                    apkFile.delete()
                    partFile.delete()
                }
            }
        }
    }

    private fun deleteApksAsync() {
        val snapshotToken = downloadToken.get()
        scope.launch(Dispatchers.IO) {
            synchronized(fileLock) {
                if (downloadToken.get() == snapshotToken && downloadJob?.isActive != true) {
                    apkFile.delete()
                    partFile.delete()
                }
            }
        }
    }

    private fun saveDismissed(versionCode: Int) {
        prefs.edit { putInt(KEY_DISMISSED_CODE, versionCode) }
    }

    private fun isProtectedState(s: UpdateState): Boolean = when (s) {
        is UpdateState.Downloading,
        is UpdateState.NeedsInstallPermission,
        is UpdateState.ReadyToInstall,
        -> true
        is UpdateState.Available -> s.forced
        is UpdateState.Error -> s.forced
        UpdateState.Idle,
        UpdateState.Checking,
        UpdateState.UpToDate,
        -> false
    }

    private fun formatUpToDate(): String = "Up to date"

    private fun formatAvailable(@Suppress("UNUSED_PARAMETER") update: AppPlatformUpdate): String =
        "Update available"

    private data class PendingInstall(
        val apkFile: File,
        val update: AppPlatformUpdate,
        val forced: Boolean,
    )

    private companion object {
        const val PREFS_NAME = "cinebase_updater"
        const val KEY_LAST_CHECK_MS = "last_check_ms"
        const val KEY_DISMISSED_CODE = "dismissed_code"
        const val APK_MIME_TYPE = "application/vnd.android.package-archive"
        const val DOWNLOAD_BUFFER_BYTES = 64 * 1024
        const val PROGRESS_THROTTLE_MS = 150L
    }
}
