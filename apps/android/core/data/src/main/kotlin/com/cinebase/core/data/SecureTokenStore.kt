package com.cinebase.core.data

import android.content.Context
import android.content.SharedPreferences
import androidx.core.content.edit
import androidx.security.crypto.EncryptedSharedPreferences
import androidx.security.crypto.MasterKey
import com.cinebase.core.network.TokenStorage

/**
 * Tokens in Android Keystore-backed encrypted preferences. If the keystore is unusable
 * (seen on some cheap TV boxes after OS updates) we wipe the file and start fresh — the user
 * just pairs again — rather than crashing on launch.
 */
class SecureTokenStore(context: Context) : TokenStorage {
    private val prefs: SharedPreferences = open(context.applicationContext)

    override val accessToken: String? get() = prefs.getString(KEY_ACCESS, null)
    override val refreshToken: String? get() = prefs.getString(KEY_REFRESH, null)

    @Synchronized
    override fun save(accessToken: String?, refreshToken: String?) {
        // commit (not apply): the refresh token rotates on every use, and losing the new one
        // after a crash would sign the device out.
        prefs.edit(commit = true) {
            if (accessToken != null) putString(KEY_ACCESS, accessToken)
            if (refreshToken != null) putString(KEY_REFRESH, refreshToken)
        }
    }

    @Synchronized
    override fun clear() {
        prefs.edit(commit = true) { remove(KEY_ACCESS); remove(KEY_REFRESH) }
    }

    private companion object {
        const val FILE = "cinebase_tokens"
        const val KEY_ACCESS = "access_token"
        const val KEY_REFRESH = "refresh_token"

        fun open(context: Context): SharedPreferences = try {
            create(context)
        } catch (e: Exception) {
            context.deleteSharedPreferences(FILE)
            create(context)
        }

        fun create(context: Context): SharedPreferences {
            val key = MasterKey.Builder(context).setKeyScheme(MasterKey.KeyScheme.AES256_GCM).build()
            return EncryptedSharedPreferences.create(
                context,
                FILE,
                key,
                EncryptedSharedPreferences.PrefKeyEncryptionScheme.AES256_SIV,
                EncryptedSharedPreferences.PrefValueEncryptionScheme.AES256_GCM,
            )
        }
    }
}
