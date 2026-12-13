package com.cinebase.core.data

/**
 * Screen data that may be showing a cached copy while a refresh runs.
 * [data] survives errors so a failed refresh never blanks a screen that already has content.
 */
data class Loadable<out T>(
    val data: T? = null,
    val loading: Boolean = false,
    val error: Throwable? = null,
    val fromCache: Boolean = false,
) {
    val isEmptyAndFailed: Boolean get() = data == null && error != null && !loading

    companion object {
        fun <T> loading(previous: T? = null) = Loadable(data = previous, loading = true)
    }
}
