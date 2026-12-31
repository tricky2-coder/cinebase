package com.cinebase.feature.auth

import android.os.SystemClock
import androidx.lifecycle.ViewModel
import androidx.lifecycle.viewModelScope
import com.cinebase.core.data.SessionRepository
import com.cinebase.core.model.DeviceCodeResponse
import com.cinebase.core.network.ApiException
import com.cinebase.core.network.isPairingPending
import kotlinx.coroutines.Job
import kotlinx.coroutines.delay
import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.flow.StateFlow
import kotlinx.coroutines.flow.asStateFlow
import kotlinx.coroutines.isActive
import kotlinx.coroutines.launch

data class PairingUiState(
    val code: DeviceCodeResponse? = null,
    val error: Throwable? = null,
)

/**
 * QR / 6-character pairing. Requests a code, polls every `interval` seconds until a signed-in
 * browser approves it on /pair, and fetches a new code by itself when one expires.
 * Success is observed through SessionRepository.state (it moves to ChooseProfile).
 */
class PairingViewModel(private val session: SessionRepository) : ViewModel() {
    private val _state = MutableStateFlow(PairingUiState())
    val state: StateFlow<PairingUiState> = _state.asStateFlow()
    private var job: Job? = null
    // When the code on screen stops working. Monotonic clock: a wall-clock change (NTP sync on a
    // freshly booted stick) can't stretch or cut it short.
    private var deadline = 0L

    /**
     * Screen visible again: keep polling the code already on screen while it is still good (the
     * person may be halfway through approving it on their phone), otherwise show a new one.
     */
    fun start() {
        val current = _state.value
        if (current.code != null && current.error == null && SystemClock.elapsedRealtime() < deadline - RESUME_MARGIN_MS) {
            pollCode(resume = current.code)
        } else {
            refresh()
        }
    }

    /** Drop the current code and show a new one ("Get a new code"). */
    fun refresh() = pollCode(resume = null)

    private fun pollCode(resume: DeviceCodeResponse?) {
        job?.cancel()
        job = viewModelScope.launch {
            var next = resume
            while (isActive) {
                val code = next ?: newCode() ?: return@launch
                next = null
                if (pollUntilDone(code)) return@launch // signed in, or a hard error was shown
                // expired, declined or no longer known -> loop round for a fresh one
            }
        }
    }

    /** Puts a new code on screen; null after showing why it couldn't. */
    private suspend fun newCode(): DeviceCodeResponse? {
        val code = try {
            session.requestDeviceCode()
        } catch (e: kotlinx.coroutines.CancellationException) {
            throw e
        } catch (e: Exception) {
            _state.value = PairingUiState(error = e)
            return null
        }
        deadline = SystemClock.elapsedRealtime() + code.expiresIn * 1000L
        _state.value = PairingUiState(code = code)
        return code
    }

    /** true = finished (signed in or failed), false = this code is done: get a new one. */
    private suspend fun pollUntilDone(code: DeviceCodeResponse): Boolean {
        var intervalMs = code.interval.coerceAtLeast(1) * 1000L
        while (SystemClock.elapsedRealtime() < deadline) {
            delay(intervalMs)
            try {
                session.pollDeviceCode(code.deviceCode)
                deadline = 0L // used up: never resume polling it after a later sign-out
                return true
            } catch (e: ApiException) {
                when {
                    e.code == "slow_down" -> intervalMs += 5_000
                    e.isPairingPending -> Unit
                    e.code == "expired_token" -> return false
                    // The server no longer knows this code (used, revoked, server restarted): a new
                    // code is the only way forward, not a dead-end error.
                    e.code == "invalid_grant" -> return false
                    e.code == "access_denied" -> return false // declined on the phone: show a new code
                    else -> { _state.value = _state.value.copy(error = e); return true }
                }
            } catch (e: kotlinx.coroutines.CancellationException) {
                throw e
            } catch (e: Exception) {
                // Network blip: keep polling until the code expires
            }
        }
        return false
    }

    fun stop() { job?.cancel(); job = null }

    override fun onCleared() { stop() }

    private companion object {
        // Don't resume a code that is about to expire; a fresh one is friendlier
        const val RESUME_MARGIN_MS = 15_000L
    }
}
