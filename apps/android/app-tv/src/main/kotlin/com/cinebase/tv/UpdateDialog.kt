package com.cinebase.tv

import androidx.compose.animation.core.LinearEasing
import androidx.compose.animation.core.RepeatMode
import androidx.compose.animation.core.animateFloat
import androidx.compose.animation.core.infiniteRepeatable
import androidx.compose.animation.core.rememberInfiniteTransition
import androidx.compose.animation.core.tween
import androidx.compose.foundation.Canvas
import androidx.compose.foundation.background
import androidx.compose.foundation.border
import androidx.compose.foundation.focusGroup
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.widthIn
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.getValue
import androidx.compose.runtime.remember
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.focus.FocusRequester
import androidx.compose.ui.focus.focusProperties
import androidx.compose.ui.focus.focusRequester
import androidx.compose.ui.geometry.CornerRadius
import androidx.compose.ui.geometry.Offset
import androidx.compose.ui.geometry.Size
import androidx.compose.ui.graphics.Brush
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.input.pointer.pointerInput
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import androidx.compose.ui.window.Dialog
import androidx.compose.ui.window.DialogProperties
import androidx.lifecycle.compose.collectAsStateWithLifecycle
import androidx.tv.material3.Button
import androidx.tv.material3.ButtonDefaults
import androidx.tv.material3.MaterialTheme
import androidx.tv.material3.OutlinedButton
import androidx.tv.material3.Text
import com.cinebase.core.data.AppUpdater
import com.cinebase.core.data.UpdateState
import com.cinebase.core.ui.CineColors
import java.io.File
import java.util.Locale

private const val DEFAULT_DOWNLOADER_CODE = "8913513"

@Composable
fun UpdateDialog(updater: AppUpdater, baseUrl: String) {
    val state by updater.state.collectAsStateWithLifecycle()
    val s = state
    val stateKey = when (s) {
        is UpdateState.Available -> "available-${s.update.latestCode}-${s.forced}"
        is UpdateState.Downloading -> "downloading-${s.update.latestCode}"
        is UpdateState.ReadyToInstall -> "ready-${s.update.latestCode}"
        is UpdateState.NeedsInstallPermission -> "perm-${s.update.latestCode}"
        is UpdateState.Error -> "error-${s.update?.latestCode}-${s.forced}-${s.message}"
        UpdateState.Idle,
        UpdateState.Checking,
        UpdateState.UpToDate,
        -> return
    }

    val forced = when (s) {
        is UpdateState.Available -> s.forced
        is UpdateState.Downloading -> s.forced
        is UpdateState.ReadyToInstall -> s.forced
        is UpdateState.NeedsInstallPermission -> s.forced
        is UpdateState.Error -> s.forced
        else -> false
    }

    val canBackCancel = !forced || s is UpdateState.Downloading

    val fallbackHost = remember(baseUrl) {
        baseUrl.substringBefore('?')
            .trimEnd('/')
            .removePrefix("https://")
            .removePrefix("http://")
            .ifBlank { "cinebase" }
    }
    val primaryFocus = remember { FocusRequester() }
    val primaryColors = ButtonDefaults.colors(
        containerColor = CineColors.Accent,
        contentColor = CineColors.OnAccent,
        focusedContainerColor = Color.White,
        focusedContentColor = Color.Black,
        pressedContainerColor = CineColors.Accent.copy(alpha = 0.85f),
        pressedContentColor = CineColors.OnAccent,
    )
    val cardShape = RoundedCornerShape(24.dp)

    // Render in a dedicated Dialog window so PairingScreen / MainShell underneath can never steal D-pad focus.
    Dialog(
        onDismissRequest = {
            when (s) {
                is UpdateState.Downloading -> updater.cancelDownload()
                is UpdateState.Available -> if (!s.forced) updater.dismiss()
                is UpdateState.ReadyToInstall -> if (!s.forced) updater.dismiss()
                is UpdateState.NeedsInstallPermission -> if (!s.forced) updater.dismiss()
                is UpdateState.Error -> if (!s.forced) updater.dismiss()
                else -> Unit
            }
        },
        properties = DialogProperties(
            dismissOnBackPress = canBackCancel,
            dismissOnClickOutside = false,
            usePlatformDefaultWidth = false,
        ),
    ) {
        Box(
            modifier = Modifier
                .fillMaxSize()
                .background(Color(0xCC060609))
                .pointerInput(Unit) {
                    awaitPointerEventScope {
                        while (true) {
                            awaitPointerEvent().changes.forEach { it.consume() }
                        }
                }
            },
        contentAlignment = Alignment.Center,
    ) {
        Column(
            modifier = Modifier
                .widthIn(min = 460.dp, max = 600.dp)
                .padding(horizontal = 32.dp)
                .clip(cardShape)
                .background(
                    Brush.verticalGradient(
                        listOf(
                            Color(0xF51A1C22),
                            CineColors.Background.copy(alpha = 0.96f),
                        ),
                    ),
                )
                .border(1.dp, Color.White.copy(alpha = 0.14f), cardShape)
                .padding(horizontal = 36.dp, vertical = 32.dp)
                .focusGroup(),
            verticalArrangement = Arrangement.spacedBy(16.dp),
        ) {
            Text(
                text = if (forced) "REQUIRED UPDATE" else "CINEBASE UPDATE",
                color = CineColors.Accent,
                fontSize = 11.sp,
                fontWeight = FontWeight.Bold,
                letterSpacing = 1.4.sp,
            )

            when (s) {
                is UpdateState.Available -> {
                    Text(
                        text = if (s.forced) "Update required" else "Update available",
                        style = MaterialTheme.typography.headlineSmall,
                        color = CineColors.OnBackground,
                        fontWeight = FontWeight.SemiBold,
                    )
                    if (s.forced) {
                        Text(
                            text = "An update is required to continue using CineBase.",
                            style = MaterialTheme.typography.bodyMedium,
                            color = CineColors.Muted,
                        )
                    }
                    if (s.update.notes.isNotBlank()) {
                        Text(
                            text = s.update.notes.trim(),
                            style = MaterialTheme.typography.bodyMedium,
                            color = Color(0xFFD5D5DF),
                            maxLines = 5,
                            overflow = TextOverflow.Ellipsis,
                        )
                    }
                    val downloaderCode = s.update.downloaderCode.ifBlank { DEFAULT_DOWNLOADER_CODE }
                    Text(
                        text = "Downloader code: $downloaderCode · $fallbackHost/download/tv",
                        style = MaterialTheme.typography.labelMedium,
                        color = CineColors.Muted,
                    )
                    Row(
                        modifier = Modifier
                            .padding(top = 8.dp)
                            .focusProperties { exit = { FocusRequester.Cancel } },
                        horizontalArrangement = Arrangement.spacedBy(12.dp),
                    ) {
                        Button(
                            onClick = { updater.startDownload(s.update, s.forced) },
                            colors = primaryColors,
                            modifier = Modifier.focusRequester(primaryFocus),
                        ) {
                            Text("Update now", fontWeight = FontWeight.SemiBold)
                        }
                        if (!s.forced) {
                            OutlinedButton(onClick = { updater.dismiss() }) {
                                Text("Later")
                            }
                        }
                    }
                }

                is UpdateState.Downloading -> {
                    val determinate = s.totalBytes > 0L && s.percent >= 0
                    val progressText = when {
                        determinate -> {
                            val clamped = s.percent.coerceIn(0, 100)
                            "$clamped% · ${formatMb(s.downloadedBytes)} / ${formatMb(s.totalBytes)} MB"
                        }
                        s.downloadedBytes > 0L -> "${formatMb(s.downloadedBytes)} MB downloaded"
                        else -> "Starting download…"
                    }
                    Text(
                        text = "Downloading update",
                        style = MaterialTheme.typography.headlineSmall,
                        color = CineColors.OnBackground,
                        fontWeight = FontWeight.SemiBold,
                    )
                    Text(
                        text = progressText,
                        style = MaterialTheme.typography.bodyMedium,
                        color = CineColors.Muted,
                    )
                    UpdateProgressBar(
                        progress = if (determinate) s.percent.coerceIn(0, 100) / 100f else null,
                        modifier = Modifier
                            .fillMaxWidth()
                            .padding(vertical = 4.dp),
                    )
                    Row(
                        modifier = Modifier
                            .padding(top = 8.dp)
                            .focusProperties { exit = { FocusRequester.Cancel } },
                        horizontalArrangement = Arrangement.spacedBy(12.dp),
                    ) {
                        OutlinedButton(
                            onClick = { updater.cancelDownload() },
                            modifier = Modifier.focusRequester(primaryFocus),
                        ) {
                            Text("Cancel")
                        }
                    }
                }

                is UpdateState.ReadyToInstall -> {
                    Text(
                        text = "Ready to install",
                        style = MaterialTheme.typography.headlineSmall,
                        color = CineColors.OnBackground,
                        fontWeight = FontWeight.SemiBold,
                    )
                    Text(
                        text = "Open the system installer to finish updating CineBase.",
                        style = MaterialTheme.typography.bodyMedium,
                        color = CineColors.Muted,
                    )
                    Row(
                        modifier = Modifier
                            .padding(top = 8.dp)
                            .focusProperties { exit = { FocusRequester.Cancel } },
                        horizontalArrangement = Arrangement.spacedBy(12.dp),
                    ) {
                        Button(
                            onClick = { updater.tryLaunchInstall(File(s.apkPath), s.update, s.forced) },
                            colors = primaryColors,
                            modifier = Modifier.focusRequester(primaryFocus),
                        ) {
                            Text("Install now", fontWeight = FontWeight.SemiBold)
                        }
                        if (!s.forced) {
                            OutlinedButton(onClick = { updater.dismiss() }) {
                                Text("Later")
                            }
                        }
                    }
                }

                is UpdateState.NeedsInstallPermission -> {
                    Text(
                        text = "Allow app updates",
                        style = MaterialTheme.typography.headlineSmall,
                        color = CineColors.OnBackground,
                        fontWeight = FontWeight.SemiBold,
                    )
                    Text(
                        text = "Allow CineBase to install app updates in TV settings, then return here.",
                        style = MaterialTheme.typography.bodyMedium,
                        color = CineColors.Muted,
                    )
                    Row(
                        modifier = Modifier
                            .padding(top = 8.dp)
                            .focusProperties { exit = { FocusRequester.Cancel } },
                        horizontalArrangement = Arrangement.spacedBy(12.dp),
                    ) {
                        Button(
                            onClick = { updater.openInstallPermissionSettings() },
                            colors = primaryColors,
                            modifier = Modifier.focusRequester(primaryFocus),
                        ) {
                            Text("Allow installs", fontWeight = FontWeight.SemiBold)
                        }
                        if (!s.forced) {
                            OutlinedButton(onClick = { updater.dismiss() }) {
                                Text("Later")
                            }
                        }
                    }
                }

                is UpdateState.Error -> {
                    val retryUpdate = s.update
                    Text(
                        text = if (retryUpdate == null) "Update check failed" else "Update failed",
                        style = MaterialTheme.typography.headlineSmall,
                        color = CineColors.OnBackground,
                        fontWeight = FontWeight.SemiBold,
                    )
                    Text(
                        text = s.message,
                        style = MaterialTheme.typography.bodyMedium,
                        color = CineColors.Error,
                        maxLines = 4,
                        overflow = TextOverflow.Ellipsis,
                    )
                    Row(
                        modifier = Modifier
                            .padding(top = 8.dp)
                            .focusProperties { exit = { FocusRequester.Cancel } },
                        horizontalArrangement = Arrangement.spacedBy(12.dp),
                    ) {
                        if (retryUpdate != null) {
                            Button(
                                onClick = { updater.startDownload(retryUpdate, s.forced) },
                                colors = primaryColors,
                                modifier = Modifier.focusRequester(primaryFocus),
                            ) {
                                Text("Try again", fontWeight = FontWeight.SemiBold)
                            }
                        }
                        if (!s.forced) {
                            OutlinedButton(
                                onClick = { updater.dismiss() },
                                modifier = if (retryUpdate == null) Modifier.focusRequester(primaryFocus) else Modifier,
                            ) {
                                Text(if (retryUpdate == null) "Close" else "Later")
                            }
                        }
                    }
                }

                else -> Unit
            }
        }
        LaunchedEffect(stateKey) {
            kotlinx.coroutines.delay(50)
            runCatching { primaryFocus.requestFocus() }
        }
    }
    }
}

@Composable
private fun UpdateProgressBar(progress: Float?, modifier: Modifier = Modifier) {
    val trackColor = Color.White.copy(alpha = 0.14f)
    val fillColor = CineColors.Accent
    if (progress != null) {
        Canvas(modifier = modifier.height(6.dp)) {
            val radius = CornerRadius(size.height / 2f, size.height / 2f)
            drawRoundRect(color = trackColor, size = size, cornerRadius = radius)
            val fillWidth = (size.width * progress.coerceIn(0f, 1f)).coerceAtLeast(0f)
            if (fillWidth > 0f) {
                drawRoundRect(
                    color = fillColor,
                    size = Size(fillWidth, size.height),
                    cornerRadius = radius,
                )
            }
        }
    } else {
        val transition = rememberInfiniteTransition(label = "update_progress")
        val phase by transition.animateFloat(
            initialValue = -0.35f,
            targetValue = 1.0f,
            animationSpec = infiniteRepeatable(
                animation = tween(durationMillis = 1200, easing = LinearEasing),
                repeatMode = RepeatMode.Restart,
            ),
            label = "update_progress_phase",
        )
        Canvas(modifier = modifier.height(6.dp)) {
            val radius = CornerRadius(size.height / 2f, size.height / 2f)
            drawRoundRect(color = trackColor, size = size, cornerRadius = radius)
            val barWidth = size.width * 0.35f
            val startX = (phase * size.width).coerceIn(0f, size.width)
            val endX = ((phase * size.width) + barWidth).coerceIn(0f, size.width)
            if (endX > startX) {
                drawRoundRect(
                    color = fillColor,
                    topLeft = Offset(startX, 0f),
                    size = Size(endX - startX, size.height),
                    cornerRadius = radius,
                )
            }
        }
    }
}

private fun formatMb(bytes: Long): String =
    String.format(Locale.US, "%.1f", bytes.coerceAtLeast(0L) / (1024.0 * 1024.0))
