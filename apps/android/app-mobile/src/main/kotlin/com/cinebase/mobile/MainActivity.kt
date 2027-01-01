package com.cinebase.mobile

import android.content.Intent
import android.graphics.Color
import android.os.Bundle
import androidx.activity.ComponentActivity
import androidx.activity.SystemBarStyle
import androidx.activity.compose.setContent
import androidx.activity.enableEdgeToEdge
import androidx.compose.runtime.getValue
import androidx.lifecycle.compose.collectAsStateWithLifecycle
import com.cinebase.mobile.ui.CineMobileTheme

class MainActivity : ComponentActivity() {
    private val container get() = (application as MobileApp).container

    override fun onCreate(savedInstanceState: Bundle?) {
        // The app is always dark, whatever the phone is set to
        enableEdgeToEdge(SystemBarStyle.dark(Color.TRANSPARENT), SystemBarStyle.dark(Color.TRANSPARENT))
        super.onCreate(savedInstanceState)
        if (savedInstanceState == null) take(intent)
        setContent {
            val theme by container.mobile.theme.collectAsStateWithLifecycle()
            CineMobileTheme(theme) { AppRoot(container, resume = savedInstanceState != null) }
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

    override fun onNewIntent(intent: Intent) {
        super.onNewIntent(intent)
        take(intent)
    }

    /** cinebase://m/123?x=y -> /m/123?x=y */
    private fun take(intent: Intent?) {
        val data = intent?.data?.takeIf { intent.action == Intent.ACTION_VIEW && it.scheme == "cinebase" } ?: return
        container.pendingLink.value = "/" + data.toString().removePrefix("cinebase:").trimStart('/')
    }
}
