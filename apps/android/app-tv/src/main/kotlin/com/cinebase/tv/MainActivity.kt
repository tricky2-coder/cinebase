package com.cinebase.tv

import android.content.Intent
import android.os.Bundle
import androidx.activity.ComponentActivity
import androidx.activity.compose.setContent
import com.cinebase.core.ui.CineTheme
import com.cinebase.tv.launcher.DeepLinks

class MainActivity : ComponentActivity() {
    private val container get() = (application as CineBaseApp).container

    override fun onCreate(savedInstanceState: Bundle?) {
        super.onCreate(savedInstanceState)
        // Only a fresh launch carries a new deep link; after recreation it was already handled
        if (savedInstanceState == null) handleDeepLink(intent)
        setContent {
            CineTheme {
                AppRoot(container)
            }
        }
    }

    override fun onStart() {
        super.onStart()
        container.updater.checkIfDue()
    }

    override fun onResume() {
        super.onResume()
        container.updater.onHostResume()
    }

    /** singleTask: a launcher card tapped while the app is open arrives here. */
    override fun onNewIntent(intent: Intent) {
        super.onNewIntent(intent)
        setIntent(intent)
        handleDeepLink(intent)
    }

    private fun handleDeepLink(intent: Intent?) {
        DeepLinks.parse(intent?.dataString)?.let { container.pendingDeepLink.value = it }
    }
}
