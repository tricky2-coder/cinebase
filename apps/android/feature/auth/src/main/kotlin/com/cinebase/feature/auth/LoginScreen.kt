package com.cinebase.feature.auth

import androidx.compose.foundation.BorderStroke
import androidx.compose.foundation.background
import androidx.compose.foundation.border
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.imePadding
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.width
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.foundation.text.BasicTextField
import androidx.compose.foundation.text.KeyboardActions
import androidx.compose.foundation.text.KeyboardOptions
import androidx.compose.foundation.verticalScroll
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.rememberCoroutineScope
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.focus.FocusRequester
import androidx.compose.ui.focus.focusRequester
import androidx.compose.ui.focus.onFocusChanged
import androidx.compose.ui.graphics.SolidColor
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.unit.sp
import androidx.compose.ui.text.input.ImeAction
import androidx.compose.ui.text.input.KeyboardType
import androidx.compose.ui.text.input.PasswordVisualTransformation
import androidx.compose.ui.text.input.VisualTransformation
import androidx.compose.ui.unit.dp
import androidx.tv.material3.Button
import androidx.tv.material3.MaterialTheme
import androidx.tv.material3.OutlinedButton
import androidx.tv.material3.Text
import com.cinebase.core.data.SessionRepository
import com.cinebase.core.network.ApiException
import com.cinebase.core.ui.CineColors
import com.cinebase.core.ui.userMessage
import kotlinx.coroutines.launch

/** Username/password fallback. Typing on a remote is slow, so pairing is the default. */
@Composable
fun LoginScreen(session: SessionRepository, onBack: () -> Unit) {
    var username by remember { mutableStateOf("") }
    var password by remember { mutableStateOf("") }
    var busy by remember { mutableStateOf(false) }
    var error by remember { mutableStateOf<String?>(null) }
    val scope = rememberCoroutineScope()
    val first = remember { FocusRequester() }

    fun submit() {
        if (busy || username.isBlank() || password.isEmpty()) return
        busy = true
        error = null
        scope.launch {
            try {
                session.login(username, password)
            } catch (e: ApiException) {
                error = when (e.status) {
                    401 -> "Wrong username or password."
                    429 -> "Too many attempts. Try again in 15 minutes."
                    else -> e.userMessage()
                }
            } catch (e: Exception) {
                error = e.userMessage()
            } finally {
                busy = false
            }
        }
    }

    AccountStage {
        // Shrinks above the on-screen keyboard and scrolls, so the field being typed in stays visible
        Column(Modifier.imePadding().verticalScroll(rememberScrollState()).width(396.dp).padding(top = 32.dp), verticalArrangement = Arrangement.spacedBy(14.dp)) {
            AccountHeading("Welcome back")
            Text("Sign in with your Cinebase account.", fontSize = 15.sp, color = Color.LightGray)
            TvTextField("Username", username, { username = it }, Modifier.focusRequester(first))
            TvTextField("Password", password, { password = it }, isPassword = true, onDone = ::submit)
            error?.let { Text(it, color = Color(0xffff9198), maxLines = 2) }
            Row(horizontalArrangement = Arrangement.spacedBy(12.dp)) {
                Button(onClick = ::submit, enabled = !busy) { Text(if (busy) "Signing in…" else "Sign in") }
                OutlinedButton(onClick = onBack) { Text("Use QR code") }
            }
        }
    }
    LaunchedEffect(Unit) { runCatching { first.requestFocus() } }
}

@Composable
private fun TvTextField(
    label: String,
    value: String,
    onValueChange: (String) -> Unit,
    modifier: Modifier = Modifier,
    isPassword: Boolean = false,
    onDone: () -> Unit = {},
) {
    var focused by remember { mutableStateOf(false) }
    Column(verticalArrangement = Arrangement.spacedBy(6.dp)) {
        Text(label, style = MaterialTheme.typography.labelLarge, color = CineColors.Muted)
        BasicTextField(
            value = value,
            onValueChange = onValueChange,
            singleLine = true,
            textStyle = MaterialTheme.typography.titleMedium.copy(color = CineColors.OnBackground),
            cursorBrush = SolidColor(CineColors.OnBackground),
            visualTransformation = if (isPassword) PasswordVisualTransformation() else VisualTransformation.None,
            keyboardOptions = KeyboardOptions(
                keyboardType = if (isPassword) KeyboardType.Password else KeyboardType.Text,
                imeAction = if (isPassword) ImeAction.Done else ImeAction.Next,
                autoCorrectEnabled = false,
            ),
            keyboardActions = KeyboardActions(onDone = { onDone() }),
            modifier = modifier
                .fillMaxWidth()
                .onFocusChanged { focused = it.isFocused }
                .background(Color.White.copy(.08f), RoundedCornerShape(12.dp))
                .border(BorderStroke(2.dp, if (focused) CineColors.Focus else Color.White.copy(.12f)), RoundedCornerShape(12.dp))
                .padding(horizontal = 16.dp, vertical = 14.dp),
        )
    }
}