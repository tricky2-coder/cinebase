package com.cinebase.core.data

import com.cinebase.core.data.cache.Snapshot
import com.cinebase.core.data.cache.SnapshotDao
import com.cinebase.core.model.Bootstrap
import com.cinebase.core.model.CineJson
import com.cinebase.core.model.DeviceCodeResponse
import com.cinebase.core.model.Profile
import com.cinebase.core.model.SignInResponse
import com.cinebase.core.model.User
import com.cinebase.core.network.CineApi
import com.cinebase.core.network.DeviceInfo
import com.cinebase.core.network.LoginRequest
import com.cinebase.core.network.TokenStorage
import kotlinx.coroutines.CancellationException
import kotlinx.coroutines.CoroutineScope
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.NonCancellable
import kotlinx.coroutines.SupervisorJob
import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.flow.StateFlow
import kotlinx.coroutines.flow.asStateFlow
import kotlinx.coroutines.launch
import kotlinx.coroutines.withContext

sealed interface SessionState {
    /** Checking stored tokens on launch. */
    data object Starting : SessionState

    /** No device session: show pairing / login. */
    data object SignedOut : SessionState

    /** Signed in, Who's Watching is showing. [offline] = profiles came from the cache. */
    data class ChooseProfile(
        val user: User,
        val profiles: List<Profile>,
        val lastProfileId: Int?,
        val offline: Boolean = false,
    ) : SessionState

    /** A profile is active; the main UI is showing. */
    data class Ready(val user: User, val profile: Profile, val profiles: List<Profile>) : SessionState
}

/**
 * Owns the device's sign-in state: pairing, password login, profile switching, sign-out.
 * The token pair lives in [TokenStorage]; this class only tracks who is using the app.
 * [scope] must outlive screens (the app container's scope): work started on a profile pick has
 * to finish after the Who's Watching screen that asked for it is gone.
 */
class SessionRepository(
    private val api: CineApi,
    private val tokens: TokenStorage,
    private val cache: SnapshotDao,
    private val prefs: AppPreferences,
    private val library: LibraryRepository,
    private val progress: ProgressSync,
    private val people: PeopleRepository,
    private val platform: String = "android-tv",
    private val scope: CoroutineScope = CoroutineScope(SupervisorJob() + Dispatchers.IO),
) {
    private val _state = MutableStateFlow<SessionState>(SessionState.Starting)
    val state: StateFlow<SessionState> = _state.asStateFlow()

    /** The latest bootstrap payload (watchlist ids, continue watching) for the active profile. */
    private val _bootstrap = MutableStateFlow<Bootstrap?>(null)
    val bootstrap: StateFlow<Bootstrap?> = _bootstrap.asStateFlow()

    /** Where "Switch profile" came from, so Back on Who's Watching can return without a server call. */
    @Volatile
    private var beforeSwitch: SessionState.Ready? = null

    private val device get() = DeviceInfo(deviceName = prefs.deviceName, platform = platform)

    init {
        // Resume points: the player's last save may still be queued on this device when the
        // detail screen asks the server, so the library also checks the local queue
        library.localProgress = { key ->
            (_state.value as? SessionState.Ready)?.let { progress.pending(it.profile.id, key) }
        }
    }

    /**
     * On launch: always open on Who's Watching (like the web after sign-in), using the cache if offline.
     * Only acts while [SessionState.Starting]: an activity re-created later (rotation, warm relaunch
     * from the launcher) must not throw an active profile back to Who's Watching.
     */
    suspend fun restore() {
        if (_state.value != SessionState.Starting) return
        loadProfiles()
    }

    private suspend fun loadProfiles() {
        if (tokens.refreshToken == null) {
            _state.value = SessionState.SignedOut
            return
        }
        val fresh = try {
            api.bootstrap()
        } catch (e: CancellationException) {
            throw e // screen closed mid-load: stay as we are, the next restore() tries again
        } catch (e: Exception) {
            null
        }
        if (fresh != null) {
            val (boot, raw) = fresh
            cache.put(Snapshot(BOOTSTRAP_KEY, raw, System.currentTimeMillis()))
            _state.value = SessionState.ChooseProfile(boot.user, boot.profiles, boot.activeProfile?.id)
            return
        }
        // Refresh token rejected -> the client already cleared tokens; otherwise we're offline
        if (tokens.refreshToken == null) {
            _state.value = SessionState.SignedOut
            return
        }
        val cached = cache.get(BOOTSTRAP_KEY)?.let { runCatching { CineJson.decodeFromString(Bootstrap.serializer(), it.json) }.getOrNull() }
        _state.value = if (cached != null) {
            SessionState.ChooseProfile(cached.user, cached.profiles, cached.activeProfile?.id, offline = true)
        } else {
            // Signed in but nothing cached and no network: let the profile screen show a retry
            SessionState.ChooseProfile(User(id = 0), emptyList(), null, offline = true)
        }
    }

    // ---------------------------------------------------------------- sign-in

    suspend fun requestDeviceCode(): DeviceCodeResponse = api.requestDeviceCode(device)

    /** One poll. Throws ApiException (isPairingPending while waiting). */
    suspend fun pollDeviceCode(deviceCode: String) {
        onSignedIn(api.pollDeviceCode(deviceCode))
    }

    suspend fun login(username: String, password: String) {
        onSignedIn(api.login(LoginRequest(username.trim(), password, device.deviceName, device.platform)))
    }

    private suspend fun onSignedIn(r: SignInResponse) {
        // The server has issued tokens: keep them even if the sign-in screen is closing right now
        withContext(NonCancellable) {
            // Encrypted prefs commit() does crypto and disk I/O: keep it off the main thread
            withContext(Dispatchers.IO) { tokens.save(r.accessToken, r.refreshToken) }
            cache.clear()
            progress.clear()
            library.reset()
            people.reset()
            _bootstrap.value = null
            beforeSwitch = null
            _state.value = SessionState.ChooseProfile(r.user, r.profiles, lastProfileId = null)
        }
    }

    // ---------------------------------------------------------------- profiles

    /** Reload the profile list (e.g. retry after an offline launch). */
    suspend fun reloadProfiles() = loadProfiles()

    /**
     * Switch to [profile]. Throws ApiException with body.pinRequired / incorrectPin so the UI can
     * show the PIN pad. [authProfileId] = which adult's PIN was typed when leaving a Kids profile.
     */
    suspend fun switchProfile(profile: Profile, pin: String?, authProfileId: Int? = null) {
        val current = _state.value
        val (user, profiles) = when (current) {
            is SessionState.ChooseProfile -> current.user to current.profiles
            is SessionState.Ready -> current.user to current.profiles
            else -> return
        }
        // Progress recorded under the outgoing profile must reach the server while its token is still active
        val outgoing = (current as? SessionState.Ready)?.profile?.id ?: (current as? SessionState.ChooseProfile)?.lastProfileId
        if (outgoing != null) {
            try {
                progress.flush(outgoing)
            } catch (e: CancellationException) {
                throw e
            } catch (e: Exception) {
                // Offline: the rows stay queued for that profile's next pick
            }
        }
        val r = api.switchProfile(profile.id, pin, authProfileId)
        // The server has switched: finish here too, even if the calling screen is closing now
        withContext(NonCancellable) {
            r.accessToken?.let { token -> withContext(Dispatchers.IO) { tokens.save(token, null) } }
            // Nothing of the previous profile (My List marks, unread badge, Continue Watching) may
            // show under the new one while its bootstrap loads
            _bootstrap.value = null
            library.reset()
            people.reset()
            beforeSwitch = null
            _state.value = SessionState.Ready(user, r.profile, profiles.map { if (it.id == r.profile.id) r.profile else it })
            // Ready removes the Who's Watching screen and cancels the caller's scope: load on ours
            scope.launch { refreshBootstrap() }
            // Anything this profile watched while offline earlier
            progress.flushInBackground(r.profile.id)
        }
    }

    /** Back to Who's Watching (from Settings). */
    fun showProfilePicker() {
        val s = _state.value as? SessionState.Ready ?: return
        beforeSwitch = s
        _state.value = SessionState.ChooseProfile(s.user, s.profiles, s.profile.id)
    }

    /**
     * Back on Who's Watching after [showProfilePicker]: return to the profile that was active,
     * no server call (its token is still the current one). False if there is nothing to go back to.
     */
    /** True while Who's Watching was opened from a profile ("Switch profile"), so Back can return to it. */
    val canCancelProfileSwitch: Boolean get() = beforeSwitch != null

    fun cancelProfileSwitch(): Boolean {
        val previous = beforeSwitch ?: return false
        if (_state.value !is SessionState.ChooseProfile) return false
        beforeSwitch = null
        _state.value = previous
        return true
    }

    suspend fun refreshBootstrap() {
        val (boot, raw) = try {
            api.bootstrap()
        } catch (e: CancellationException) {
            throw e
        } catch (e: Exception) {
            return // offline: keep what we have
        }
        // A slow answer for a profile we have since left must not seed the current one
        val active = (_state.value as? SessionState.Ready)?.profile?.id ?: return
        val answeredFor = boot.activeProfile?.id
        if (answeredFor != null && answeredFor != active) return
        _bootstrap.value = boot
        library.seed(boot.watchlistIds)
        people.seedUnread(boot.unreadNotificationCount)
        cache.put(Snapshot(BOOTSTRAP_KEY, raw, System.currentTimeMillis()))
    }

    /** Called by ApiClient when the refresh token is rejected (revoked from another device, expired). */
    fun onSessionExpired() {
        // Pending rows stay on disk; they are cleared on the next sign-in (onSignedIn)
        _bootstrap.value = null
        library.reset()
        people.reset()
        beforeSwitch = null
        _state.value = SessionState.SignedOut
    }

    // Once started, sign-out finishes even if the Settings screen goes away mid-way
    suspend fun signOut() = withContext(NonCancellable) {
        (_state.value as? SessionState.Ready)?.let { runCatching { progress.flush(it.profile.id) } }
        runCatching { api.logout(tokens.refreshToken) }
        withContext(Dispatchers.IO) { tokens.clear() }
        cache.clear()
        progress.clear()
        library.reset()
        people.reset()
        _bootstrap.value = null
        beforeSwitch = null
        _state.value = SessionState.SignedOut
    }

    private companion object {
        const val BOOTSTRAP_KEY = "bootstrap"
    }
}
