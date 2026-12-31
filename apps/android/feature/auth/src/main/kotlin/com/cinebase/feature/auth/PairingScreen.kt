package com.cinebase.feature.auth

import androidx.compose.foundation.Image
import androidx.compose.foundation.border
import androidx.compose.foundation.layout.*
import androidx.compose.ui.focus.FocusRequester
import androidx.compose.ui.focus.focusRequester
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.ui.graphics.FilterQuality
import androidx.compose.foundation.background
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.runtime.Composable
import androidx.compose.runtime.getValue
import androidx.compose.runtime.remember
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import androidx.lifecycle.compose.LifecycleStartEffect
import androidx.lifecycle.compose.collectAsStateWithLifecycle
import androidx.lifecycle.viewmodel.compose.viewModel
import androidx.tv.material3.Button
import androidx.tv.material3.MaterialTheme
import androidx.tv.material3.OutlinedButton
import androidx.tv.material3.Text
import com.cinebase.core.data.SessionRepository
import com.cinebase.core.ui.CineColors
import com.cinebase.core.ui.LoadingView
import com.cinebase.core.ui.userMessage

@Composable
fun PairingScreen(session: SessionRepository, onUsePassword: () -> Unit) {
    val vm = viewModel { PairingViewModel(session) }
    val state by vm.state.collectAsStateWithLifecycle()
    // Poll only while this screen is showing and the app is in the foreground (the Home button or
    // another app stops it). start() keeps a still-valid code, else gets a new one.
    LifecycleStartEffect(vm) {
        vm.start()
        onStopOrDispose { vm.stop() }
    }
    val code = state.code

    val password = remember { FocusRequester() }
    AccountStage {
        Row(Modifier.fillMaxSize().padding(start = 76.dp, end = 76.dp, top = 52.dp),
            horizontalArrangement = Arrangement.spacedBy(50.dp),
            verticalAlignment = Alignment.CenterVertically) {
            Column(Modifier.weight(1f), verticalArrangement = Arrangement.spacedBy(14.dp)) {
                AccountHeading("Sign in with your phone")
                if (code != null) {
                    Text("Scan the QR code, match the code below and tap Approve.", color = Color.LightGray, fontSize = 15.sp)
                    Text(code.userCode, fontSize = 42.sp, fontWeight = FontWeight.Bold, letterSpacing = 5.sp)
                }
                state.error?.let { err ->
                    Text(if ((err as? com.cinebase.core.network.ApiException)?.status == 401) "The server requires access before pairing." else err.userMessage(), color = Color(0xffff9198), maxLines = 2)
                    Button(onClick = vm::refresh) { Text("Get a new code") }
                }
                OutlinedButton(onClick = onUsePassword, modifier = Modifier.focusRequester(password)) {
                    Text("Use username and password")
                }
            }
            Box(Modifier.size(300.dp).background(Color.White.copy(.06f), RoundedCornerShape(28.dp))
                .border(1.dp, Color.White.copy(.15f), RoundedCornerShape(28.dp)).padding(16.dp),
                contentAlignment = Alignment.Center) {
                if (code != null) {
                    val qr = remember(code.verificationUriComplete) { qrBitmap(code.verificationUriComplete) }
                    Image(qr, "QR code to pair this TV", Modifier.fillMaxSize()
                        .background(Color.White, RoundedCornerShape(14.dp)).padding(12.dp),
                        filterQuality = FilterQuality.None)
                } else if (state.error == null) LoadingView(message = "Getting a code…")
                else Text("Pairing unavailable", color = Color.LightGray)
            }
        }
    }
    LaunchedEffect(Unit) { runCatching { password.requestFocus() } }
}