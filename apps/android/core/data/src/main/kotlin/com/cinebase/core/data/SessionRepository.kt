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
import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.flow.StateFlow
import kotlinx.coroutines.flow.asStateFlow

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
) {
    private val _state = MutableStateFlow<SessionState>(SessionState.Starting)
    val state: StateFlow<SessionState> = _state.asStateFlow()

    /** The latest bootstrap payload (watchlist ids, continue watching) for the active profile. */
    private val _bootstrap = MutableStateFlow<Bootstrap?>(null)
    val bootstrap: StateFlow<Bootstrap?> = _bootstrap.asStateFlow()

    private val device get() = DeviceInfo(deviceName = prefs.deviceName, platform = platform)

    /** On launch: always open on Who's Watching (like the web after sign-in), using the cache if offline. */
    suspend fun restore() {
        if (tokens.refreshToken == null) {
            _state.value = SessionState.SignedOut
            return
        }
        val fresh = runCatching { api.bootstrap() }
        fresh.onSuccess { (boot, raw) ->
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
        tokens.save(r.accessToken, r.refreshToken)
        cache.clear()
        progress.clear()
        library.reset()
        people.reset()
        _state.value = SessionState.ChooseProfile(r.user, r.profiles, lastProfileId = null)
    }

    // ---------------------------------------------------------------- profiles

    /** Reload the profile list (e.g. retry after an offline launch). */
    suspend fun reloadProfiles() = restore()

    /**
     * Switch to [profile]. Throws ApiException with body.pinRequired / incorrectPin so the UI can
     * show the PIN pad. [authProfileId] = which adult's PIN was typed when leaving a Kids profile.
     */
    suspend fun switchProfile(profile: Profile, pin: String?, authProfileId: Int? = null) {
        val current = _state.value
        // Progress recorded under the outgoing profile must reach the server while its token is still active
        val outgoing = (current as? SessionState.Ready)?.profile?.id ?: (current as? SessionState.ChooseProfile)?.lastProfileId
        if (outgoing != null) runCatching { progress.flush(outgoing) }
        val r = api.switchProfile(profile.id, pin, authProfileId)
        r.accessToken?.let { tokens.save(it, null) }
        val (user, profiles) = when (current) {
            is SessionState.ChooseProfile -> current.user to current.profiles
            is SessionState.Ready -> current.user to current.profiles
            else -> return
        }
        _state.value = SessionState.Ready(user, r.profile, profiles.map { if (it.id == r.profile.id) r.profile else it })
        refreshBootstrap()
        // Anything this profile watched while offline earlier
        progress.flushInBackground(r.profile.id)
    }

    /** Back to Who's Watching (from Settings). */
    fun showProfilePicker() {
        val s = _state.value as? SessionState.Ready ?: return
        _state.value = SessionState.ChooseProfile(s.user, s.profiles, s.profile.id)
    }

    suspend fun refreshBootstrap() {
        runCatching { api.bootstrap() }.onSuccess { (boot, raw) ->
            _bootstrap.value = boot
            library.seed(boot.watchlistIds)
            people.seedUnread(boot.unreadNotificationCount)
            cache.put(Snapshot(BOOTSTRAP_KEY, raw, System.currentTimeMillis()))
        }
    }

    /** Called by ApiClient when the refresh token is rejected (revoked from another device, expired). */
    fun onSessionExpired() {
        // Pending rows stay on disk; they are cleared on the next sign-in (onSignedIn)
        _bootstrap.value = null
        library.reset()
        people.reset()
        _state.value = SessionState.SignedOut
    }

    suspend fun signOut() {
        (_state.value as? SessionState.Ready)?.let { runCatching { progress.flush(it.profile.id) } }
        runCatching { api.logout(tokens.refreshToken) }
        tokens.clear()
        cache.clear()
        progress.clear()
        library.reset()
        people.reset()
        _bootstrap.value = null
        _state.value = SessionState.SignedOut
    }

    private companion object {
        const val BOOTSTRAP_KEY = "bootstrap"
    }
}
