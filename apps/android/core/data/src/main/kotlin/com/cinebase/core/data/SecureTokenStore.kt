package com.cinebase.core.data

import android.content.Context
import android.content.SharedPreferences
import android.util.Log
import androidx.core.content.edit
import androidx.security.crypto.EncryptedSharedPreferences
import androidx.security.crypto.MasterKey
import com.cinebase.core.network.InMemoryTokenStorage
import com.cinebase.core.network.TokenStorage
import java.security.KeyStore

/**
 * Tokens in Android Keystore-backed encrypted preferences. If the keystore is unusable
 * (seen on some cheap TV boxes after OS updates) we wipe the file and start fresh — the user
 * just pairs again — rather than crashing on launch. If even a fresh key can't be made, the
 * tokens live in memory only (pair again after each restart) instead of a crash loop.
 */
class SecureTokenStore(context: Context) : TokenStorage {
    private val prefs: SharedPreferences? = open(context.applicationContext)
    private val memory = InMemoryTokenStorage()

    override val accessToken: String? get() = if (prefs != null) read(prefs, KEY_ACCESS) else memory.accessToken
    override val refreshToken: String? get() = if (prefs != null) read(prefs, KEY_REFRESH) else memory.refreshToken

    // A value that can't be decrypted any more (key invalidated) reads as signed out, not a crash
    private fun read(p: SharedPreferences, key: String): String? =
        try { p.getString(key, null) } catch (e: Exception) { null }

    @Synchronized
    override fun save(accessToken: String?, refreshToken: String?) {
        if (prefs == null) return memory.save(accessToken, refreshToken)
        // commit (not apply): the refresh token rotates on every use, and losing the new one
        // after a crash would sign the device out.
        prefs.edit(commit = true) {
            if (accessToken != null) putString(KEY_ACCESS, accessToken)
            if (refreshToken != null) putString(KEY_REFRESH, refreshToken)
        }
    }

    @Synchronized
    override fun clear() {
        if (prefs == null) return memory.clear()
        prefs.edit(commit = true) { remove(KEY_ACCESS); remove(KEY_REFRESH) }
    }

    private companion object {
        const val TAG = "SecureTokenStore"
        const val FILE = "cinebase_tokens"
        const val KEY_ACCESS = "access_token"
        const val KEY_REFRESH = "refresh_token"

        fun open(context: Context): SharedPreferences? {
            try {
                return create(context)
            } catch (e: Exception) {
                Log.w(TAG, "Token store unreadable (${e.javaClass.simpleName}); starting over")
            }
            // Corrupt file: wipe it and try again
            context.deleteSharedPreferences(FILE)
            try {
                return create(context)
            } catch (e: Exception) {
                Log.w(TAG, "Token store still failing (${e.javaClass.simpleName}); replacing the Keystore key")
            }
            // Broken Keystore entry: drop the master key too, so a new one is generated
            try {
                KeyStore.getInstance("AndroidKeyStore").apply { load(null) }.deleteEntry(MasterKey.DEFAULT_MASTER_KEY_ALIAS)
            } catch (e: Exception) {
                Log.w(TAG, "Couldn't delete the Keystore key (${e.javaClass.simpleName})")
            }
            context.deleteSharedPreferences(FILE)
            return try {
                create(context)
            } catch (e: Exception) {
                Log.w(TAG, "Keystore unusable (${e.javaClass.simpleName}); keeping tokens in memory only")
                null
            }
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
