package com.cinebase.feature.auth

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

    fun start() {
        job?.cancel()
        job = viewModelScope.launch {
            while (isActive) {
                val code = try {
                    session.requestDeviceCode()
                } catch (e: kotlinx.coroutines.CancellationException) {
                    throw e
                } catch (e: Exception) {
                    _state.value = PairingUiState(error = e)
                    return@launch
                }
                _state.value = PairingUiState(code = code)
                if (pollUntilDone(code)) return@launch // signed in, or a hard error was shown
                // code expired -> loop round for a fresh one
            }
        }
    }

    /** true = finished (signed in or failed), false = code expired. */
    private suspend fun pollUntilDone(code: DeviceCodeResponse): Boolean {
        var intervalMs = code.interval.coerceAtLeast(1) * 1000L
        val deadline = System.currentTimeMillis() + code.expiresIn * 1000L
        while (System.currentTimeMillis() < deadline) {
            delay(intervalMs)
            try {
                session.pollDeviceCode(code.deviceCode)
                return true
            } catch (e: ApiException) {
                when {
                    e.code == "slow_down" -> intervalMs += 5_000
                    e.isPairingPending -> Unit
                    e.code == "expired_token" -> return false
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
}
