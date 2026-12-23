package com.cinebase.mobile.account

import androidx.compose.animation.core.*
import androidx.compose.foundation.*
import androidx.compose.foundation.layout.*
import androidx.compose.foundation.lazy.*
import androidx.compose.foundation.lazy.grid.*
import androidx.compose.foundation.shape.*
import androidx.compose.foundation.text.*
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.automirrored.rounded.*
import androidx.compose.material.icons.rounded.*
import androidx.compose.material3.*
import androidx.compose.runtime.*
import androidx.compose.runtime.saveable.*
import androidx.compose.ui.*
import androidx.compose.ui.draw.*
import androidx.compose.ui.graphics.*
import androidx.compose.ui.graphics.vector.ImageVector
import androidx.compose.ui.layout.*
import androidx.compose.ui.platform.*
import androidx.compose.ui.semantics.*
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.input.*
import androidx.compose.ui.text.style.*
import androidx.compose.ui.unit.*
import androidx.lifecycle.ViewModel
import androidx.lifecycle.compose.collectAsStateWithLifecycle
import androidx.lifecycle.viewModelScope
import androidx.lifecycle.viewmodel.compose.viewModel
import com.cinebase.core.data.*
import com.cinebase.core.model.*
import com.cinebase.core.network.*
import com.cinebase.mobile.*
import com.cinebase.mobile.R
import com.cinebase.mobile.ui.*
import kotlinx.coroutines.*
import androidx.compose.ui.autofill.*
import androidx.compose.ui.focus.*

@OptIn(ExperimentalComposeUiApi::class)
@Composable
fun SignInScreen(container: MobileContainer) {
    var username by rememberSaveable { mutableStateOf("") }
    var password by remember { mutableStateOf("") }
    var shown by remember { mutableStateOf(false) }
    var busy by remember { mutableStateOf(false) }
    var error by remember { mutableStateOf<String?>(null) }
    val scope = rememberCoroutineScope()
    val keyboard = LocalSoftwareKeyboardController.current
    val autofill = LocalContext.current.getSystemService(android.view.autofill.AutofillManager::class.java)
    val passwordField = remember { FocusRequester() }

    fun submit() {
        if (busy) return
        if (username.isBlank() || password.isEmpty()) { error = "Enter your username and password."; return }
        busy = true
        error = null
        keyboard?.hide()
        scope.launch {
            try {
                container.session.login(username, password)
                // The password manager may offer to save it now
                autofill?.commit()
            } catch (e: CancellationException) {
                throw e
            } catch (e: ApiException) {
                error = when (e.status) {
                    401 -> "Wrong username or password."
                    429 -> "Too many attempts. Try again in 15 minutes."
                    else -> e.friendly()
                }
            } catch (e: Exception) {
                error = e.friendly()
            } finally {
                busy = false
            }
        }
    }

    val scroll = rememberScrollState()
    var inPassword by remember { mutableStateOf(false) }
    val typing = WindowInsets.ime.getBottom(LocalDensity.current)
    // The button stays in view above the keyboard, also on small phones
    LaunchedEffect(inPassword, typing, scroll.maxValue, error) { if (inPassword && typing > 0) scroll.animateScrollTo(scroll.maxValue) }

    val theme = LocalCineTheme.current
    BoxWithConstraints(Modifier.fillMaxSize().background(Brush.verticalGradient(0f to theme.accent.copy(alpha = .16f), .5f to Color.Transparent)).safeDrawingPadding()) {
        Column(
            Modifier.fillMaxWidth().verticalScroll(scroll).heightIn(min = maxHeight).padding(horizontal = 24.dp, vertical = 20.dp),
            Arrangement.spacedBy(14.dp, Alignment.CenterVertically), Alignment.CenterHorizontally,
        ) {
            Text("CB", Modifier.semantics { contentDescription = "CineBase" }, style = MaterialTheme.typography.headlineLarge.copy(fontSize = 56.sp, lineHeight = 60.sp, fontWeight = FontWeight.Black, letterSpacing = (-4).sp), color = theme.accent)
            Text("Sign in", Modifier.semantics { heading() }, style = MaterialTheme.typography.headlineMedium)
            Text("Use the account you have on the website.", Modifier.padding(bottom = 8.dp), style = MaterialTheme.typography.bodyMedium, color = Tones.Muted, textAlign = TextAlign.Center)
            val field = Modifier.widthIn(max = 420.dp).fillMaxWidth()
            OutlinedTextField(
                username, { username = it; error = null }, field.fillsIn(AutofillType.Username) { username = it }, label = { Text("Username") }, singleLine = true, isError = error != null, shape = RoundedCornerShape(12.dp),
                keyboardOptions = KeyboardOptions(capitalization = KeyboardCapitalization.None, autoCorrectEnabled = false, imeAction = ImeAction.Next),
                keyboardActions = KeyboardActions(onNext = { passwordField.requestFocus() }),
            )
            OutlinedTextField(
                password, { password = it; error = null }, field.focusRequester(passwordField).onFocusChanged { inPassword = it.isFocused }.fillsIn(AutofillType.Password) { password = it },
                label = { Text("Password") }, singleLine = true, isError = error != null, shape = RoundedCornerShape(12.dp),
                visualTransformation = if (shown) VisualTransformation.None else PasswordVisualTransformation(),
                trailingIcon = { IconButton(onClick = { shown = !shown }) { Icon(if (shown) Icons.Rounded.VisibilityOff else Icons.Rounded.Visibility, if (shown) "Hide password" else "Show password", tint = Tones.Muted) } },
                keyboardOptions = KeyboardOptions(keyboardType = KeyboardType.Password, autoCorrectEnabled = false, imeAction = ImeAction.Done),
                keyboardActions = KeyboardActions(onDone = { submit() }),
            )
            error?.let { Text(it, field.announce(), style = MaterialTheme.typography.bodyMedium, color = MaterialTheme.colorScheme.error) }
            MainButton(if (busy) "Signing in…" else "Sign in", ::submit, field, icon = null, enabled = !busy)
        }
    }
}

/** Lets a password manager fill a field. (Compose 1.8 gets simpler semantics for this.) */
@OptIn(ExperimentalComposeUiApi::class)
@Composable
private fun Modifier.fillsIn(type: AutofillType, onFill: (String) -> Unit): Modifier {
    val fill by rememberUpdatedState(onFill)
    val node = remember { AutofillNode(listOf(type), onFill = { fill(it) }) }
    val tree = LocalAutofillTree.current
    val autofill = LocalAutofill.current
    DisposableEffect(node) { tree += node; onDispose { tree.children.remove(node.id) } }
    return onGloballyPositioned { node.boundingBox = it.boundsInWindow() }
        .onFocusChanged { if (node.boundingBox != null) autofill?.run { if (it.isFocused) requestAutofillForNode(node) else cancelAutofillForNode(node) } }
}
