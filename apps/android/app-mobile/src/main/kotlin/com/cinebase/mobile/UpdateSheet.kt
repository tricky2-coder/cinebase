package com.cinebase.mobile

import androidx.compose.foundation.BorderStroke
import androidx.compose.foundation.background
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.layout.widthIn
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.foundation.verticalScroll
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.rounded.Download
import androidx.compose.material.icons.rounded.ErrorOutline
import androidx.compose.material.icons.rounded.Refresh
import androidx.compose.material.icons.rounded.Settings
import androidx.compose.material.icons.rounded.SystemUpdate
import androidx.compose.material3.Icon
import androidx.compose.material3.LinearProgressIndicator
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.Surface
import androidx.compose.material3.Text
import androidx.compose.material3.TextButton
import androidx.compose.runtime.Composable
import androidx.compose.runtime.getValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.graphics.vector.ImageVector
import androidx.compose.ui.semantics.heading
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.unit.dp
import androidx.compose.ui.window.Dialog
import androidx.compose.ui.window.DialogProperties
import androidx.lifecycle.compose.collectAsStateWithLifecycle
import com.cinebase.core.data.AppUpdater
import com.cinebase.core.data.UpdateState
import com.cinebase.mobile.ui.Corners
import com.cinebase.mobile.ui.LocalCineTheme
import com.cinebase.mobile.ui.MainButton
import com.cinebase.mobile.ui.SideButton
import com.cinebase.mobile.ui.Tones
import java.io.File
import java.util.Locale

@Composable
fun UpdateSheet(updater: AppUpdater, baseUrl: String) {
    val state by updater.state.collectAsStateWithLifecycle()
    val current = state
    val forced = when (current) {
        is UpdateState.Available -> current.forced
        is UpdateState.Downloading -> current.forced
        is UpdateState.ReadyToInstall -> current.forced
        is UpdateState.NeedsInstallPermission -> current.forced
        is UpdateState.Error -> current.forced
        UpdateState.Idle,
        UpdateState.Checking,
        UpdateState.UpToDate,
        -> return
    }

    val theme = LocalCineTheme.current
    val host = baseUrl.substringAfter("://").substringBefore('?').trimEnd('/')
    val canDismiss = !forced && current !is UpdateState.Downloading

    Dialog(
        onDismissRequest = { if (canDismiss) updater.dismiss() },
        properties = DialogProperties(
            dismissOnBackPress = canDismiss,
            dismissOnClickOutside = canDismiss,
        ),
    ) {
        Surface(
            modifier = Modifier.fillMaxWidth().widthIn(max = 420.dp),
            shape = RoundedCornerShape(Corners.Sheet),
            color = Tones.Panel,
            contentColor = Color.White,
            border = BorderStroke(1.dp, Tones.Line),
        ) {
            Column(
                modifier = Modifier.verticalScroll(rememberScrollState()).padding(24.dp),
                verticalArrangement = Arrangement.spacedBy(16.dp),
            ) {
                when (current) {
                    is UpdateState.Available -> {
                        UpdateHeader(
                            icon = Icons.Rounded.SystemUpdate,
                            title = if (current.forced) "Update required" else "Update available",
                            subtitle = if (current.forced) {
                                "An update is required to continue using CineBase."
                            } else {
                                null
                            },
                            tint = theme.accent,
                        )
                        if (current.update.notes.isNotBlank()) {
                            Column(
                                modifier = Modifier
                                    .fillMaxWidth()
                                    .clip(RoundedCornerShape(Corners.Panel))
                                    .background(Tones.Fill)
                                    .padding(14.dp),
                                verticalArrangement = Arrangement.spacedBy(6.dp),
                            ) {
                                Text("What’s new", style = MaterialTheme.typography.titleSmall, color = Color.White)
                                Text(
                                    current.update.notes.trim(),
                                    style = MaterialTheme.typography.bodyMedium,
                                    color = Tones.Muted,
                                )
                            }
                        }
                        Text(
                            "Or download at $host/download/mobile",
                            style = MaterialTheme.typography.bodySmall,
                            color = Tones.Dim,
                        )
                        Column(verticalArrangement = Arrangement.spacedBy(8.dp)) {
                            MainButton(
                                text = "Update now",
                                onClick = { updater.startDownload(current.update, current.forced) },
                                modifier = Modifier.fillMaxWidth(),
                                icon = Icons.Rounded.Download,
                            )
                            if (!current.forced) {
                                TextButton(
                                    onClick = updater::dismiss,
                                    modifier = Modifier.fillMaxWidth(),
                                ) {
                                    Text("Later", style = MaterialTheme.typography.labelLarge, color = Tones.Muted)
                                }
                            }
                        }
                    }

                    is UpdateState.Downloading -> {
                        UpdateHeader(
                            icon = Icons.Rounded.Download,
                            title = "Downloading update",
                            subtitle = "Update available",
                            tint = theme.accent,
                        )
                        Column(verticalArrangement = Arrangement.spacedBy(10.dp)) {
                            if (current.totalBytes > 0L) {
                                LinearProgressIndicator(
                                    progress = { (current.percent / 100f).coerceIn(0f, 1f) },
                                    modifier = Modifier.fillMaxWidth().height(6.dp).clip(CircleShape),
                                    color = theme.accent,
                                    trackColor = Tones.Fill,
                                )
                                Row(
                                    modifier = Modifier.fillMaxWidth(),
                                    horizontalArrangement = Arrangement.SpaceBetween,
                                ) {
                                    Text(
                                        "${current.percent}%",
                                        style = MaterialTheme.typography.bodySmall,
                                        color = Color.White,
                                    )
                                    Text(
                                        "${formatMegabytes(current.downloadedBytes)} / ${formatMegabytes(current.totalBytes)}",
                                        style = MaterialTheme.typography.bodySmall,
                                        color = Tones.Muted,
                                    )
                                }
                            } else {
                                LinearProgressIndicator(
                                    modifier = Modifier.fillMaxWidth().height(6.dp).clip(CircleShape),
                                    color = theme.accent,
                                    trackColor = Tones.Fill,
                                )
                                Row(
                                    modifier = Modifier.fillMaxWidth(),
                                    horizontalArrangement = Arrangement.SpaceBetween,
                                ) {
                                    Text(
                                        "Downloading…",
                                        style = MaterialTheme.typography.bodySmall,
                                        color = Color.White,
                                    )
                                    Text(
                                        formatMegabytes(current.downloadedBytes),
                                        style = MaterialTheme.typography.bodySmall,
                                        color = Tones.Muted,
                                    )
                                }
                            }
                        }
                        SideButton(
                            text = "Cancel",
                            onClick = updater::cancelDownload,
                            modifier = Modifier.fillMaxWidth(),
                        )
                    }

                    is UpdateState.ReadyToInstall -> {
                        UpdateHeader(
                            icon = Icons.Rounded.SystemUpdate,
                            title = "Ready to install",
                            subtitle = "Update available — downloaded and ready.",
                            tint = theme.accent,
                        )
                        Column(verticalArrangement = Arrangement.spacedBy(8.dp)) {
                            MainButton(
                                text = "Install now",
                                onClick = {
                                    updater.tryLaunchInstall(
                                        apkFile = File(current.apkPath),
                                        update = current.update,
                                        forced = current.forced,
                                    )
                                },
                                modifier = Modifier.fillMaxWidth(),
                                icon = Icons.Rounded.SystemUpdate,
                            )
                            if (!current.forced) {
                                TextButton(
                                    onClick = updater::dismiss,
                                    modifier = Modifier.fillMaxWidth(),
                                ) {
                                    Text("Later", style = MaterialTheme.typography.labelLarge, color = Tones.Muted)
                                }
                            }
                        }
                    }

                    is UpdateState.NeedsInstallPermission -> {
                        UpdateHeader(
                            icon = Icons.Rounded.Settings,
                            title = "Allow installs",
                            subtitle = "Turn on Install unknown apps for CineBase in Settings, then return here to finish updating.",
                            tint = theme.accent,
                        )
                        Column(verticalArrangement = Arrangement.spacedBy(8.dp)) {
                            MainButton(
                                text = "Allow installs",
                                onClick = updater::openInstallPermissionSettings,
                                modifier = Modifier.fillMaxWidth(),
                                icon = Icons.Rounded.Settings,
                            )
                            if (!current.forced) {
                                TextButton(
                                    onClick = updater::dismiss,
                                    modifier = Modifier.fillMaxWidth(),
                                ) {
                                    Text("Later", style = MaterialTheme.typography.labelLarge, color = Tones.Muted)
                                }
                            }
                        }
                    }

                    is UpdateState.Error -> {
                        val retryUpdate = current.update
                        UpdateHeader(
                            icon = Icons.Rounded.ErrorOutline,
                            title = "Update failed",
                            subtitle = current.message,
                            tint = MaterialTheme.colorScheme.error,
                        )
                        if (retryUpdate != null) {
                            Text(
                                "Or download at $host/download/mobile",
                                style = MaterialTheme.typography.bodySmall,
                                color = Tones.Dim,
                            )
                        }
                        Column(verticalArrangement = Arrangement.spacedBy(8.dp)) {
                            if (retryUpdate != null) {
                                MainButton(
                                    text = "Try again",
                                    onClick = { updater.startDownload(retryUpdate, current.forced) },
                                    modifier = Modifier.fillMaxWidth(),
                                    icon = Icons.Rounded.Refresh,
                                )
                            }
                            if (!current.forced) {
                                TextButton(
                                    onClick = updater::dismiss,
                                    modifier = Modifier.fillMaxWidth(),
                                ) {
                                    Text("Close", style = MaterialTheme.typography.labelLarge, color = Tones.Muted)
                                }
                            }
                        }
                    }

                    UpdateState.Idle,
                    UpdateState.Checking,
                    UpdateState.UpToDate,
                    -> Unit
                }
            }
        }
    }
}

@Composable
private fun UpdateHeader(
    icon: ImageVector,
    title: String,
    subtitle: String?,
    tint: Color,
) {
    Row(
        horizontalArrangement = Arrangement.spacedBy(14.dp),
        verticalAlignment = Alignment.CenterVertically,
    ) {
        Box(
            modifier = Modifier
                .size(44.dp)
                .clip(RoundedCornerShape(Corners.Panel))
                .background(tint.copy(alpha = 0.14f)),
            contentAlignment = Alignment.Center,
        ) {
            Icon(icon, contentDescription = null, tint = tint, modifier = Modifier.size(24.dp))
        }
        Column(Modifier.weight(1f), verticalArrangement = Arrangement.spacedBy(2.dp)) {
            Text(
                title,
                modifier = Modifier.semantics { heading() },
                style = MaterialTheme.typography.titleLarge,
                color = Color.White,
            )
            if (!subtitle.isNullOrBlank()) {
                Text(subtitle, style = MaterialTheme.typography.bodyMedium, color = Tones.Muted)
            }
        }
    }
}

private fun formatMegabytes(bytes: Long): String =
    String.format(Locale.US, "%.1f MB", bytes.coerceAtLeast(0L) / 1_048_576.0)
