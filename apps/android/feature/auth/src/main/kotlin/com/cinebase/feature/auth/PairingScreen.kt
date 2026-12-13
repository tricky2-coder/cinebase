package com.cinebase.feature.auth

import androidx.compose.foundation.Image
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
import androidx.compose.runtime.DisposableEffect
import androidx.compose.runtime.getValue
import androidx.compose.runtime.remember
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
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
    // Poll only while this screen is showing. (Re)start on every visit: the ViewModel outlives a
    // sign-out, so its old code would be stale.
    DisposableEffect(Unit) {
        vm.start()
        onDispose { vm.stop() }
    }
    val code = state.code

    Row(
        Modifier.fillMaxSize().background(CineColors.Background).padding(64.dp),
        horizontalArrangement = Arrangement.spacedBy(64.dp),
        verticalAlignment = Alignment.CenterVertically,
    ) {
        Column(Modifier.weight(1f), verticalArrangement = Arrangement.spacedBy(20.dp)) {
            Text("CINEBASE", style = MaterialTheme.typography.displaySmall, color = CineColors.Accent, fontWeight = FontWeight.Bold)
            Text("Sign in on your TV", style = MaterialTheme.typography.headlineMedium)
            Text(
                "1. Scan the QR code with your phone, or open the address below on any signed-in browser.\n" +
                    "2. Check the code matches and tap Approve.",
                style = MaterialTheme.typography.bodyLarge,
                color = CineColors.Muted,
            )
            if (code != null) {
                Text(code.verificationUri, style = MaterialTheme.typography.titleLarge)
                Text(
                    code.userCode,
                    fontSize = 56.sp,
                    fontWeight = FontWeight.Bold,
                    letterSpacing = 8.sp,
                )
            }
            state.error?.let { err ->
                Text(err.userMessage(), color = CineColors.Accent, style = MaterialTheme.typography.bodyLarge)
                Button(onClick = vm::start) { Text("Get a new code") }
            }
            OutlinedButton(onClick = onUsePassword) { Text("Sign in with username and password") }
        }

        Box(
            Modifier.size(320.dp).background(Color.White, RoundedCornerShape(16.dp)).padding(16.dp),
            contentAlignment = Alignment.Center,
        ) {
            if (code != null) {
                val qr = remember(code.verificationUriComplete) { qrBitmap(code.verificationUriComplete) }
                Image(bitmap = qr, contentDescription = "QR code to pair this TV", modifier = Modifier.fillMaxSize())
            } else if (state.error == null) {
                LoadingView(message = "Getting a code…")
            }
        }
    }
}
