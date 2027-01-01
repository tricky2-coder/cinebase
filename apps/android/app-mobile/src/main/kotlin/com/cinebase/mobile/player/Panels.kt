package com.cinebase.mobile.player

import android.content.ClipData
import android.content.ClipboardManager
import android.content.Context
import android.content.Intent
import androidx.activity.compose.BackHandler
import androidx.compose.animation.AnimatedVisibility
import androidx.compose.animation.core.tween
import androidx.compose.animation.fadeIn
import androidx.compose.animation.fadeOut
import androidx.compose.animation.slideInHorizontally
import androidx.compose.animation.slideInVertically
import androidx.compose.animation.slideOutHorizontally
import androidx.compose.animation.slideOutVertically
import androidx.compose.foundation.background
import androidx.compose.foundation.clickable
import androidx.compose.foundation.gestures.detectTapGestures
import androidx.compose.foundation.interaction.MutableInteractionSource
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.BoxWithConstraints
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.ExperimentalLayoutApi
import androidx.compose.foundation.layout.FlowRow
import androidx.compose.foundation.layout.PaddingValues
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.WindowInsets
import androidx.compose.foundation.layout.WindowInsetsSides
import androidx.compose.foundation.layout.defaultMinSize
import androidx.compose.foundation.layout.fillMaxHeight
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.heightIn
import androidx.compose.foundation.layout.only
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.safeDrawing
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.layout.width
import androidx.compose.foundation.layout.windowInsetsPadding
import androidx.compose.foundation.lazy.LazyColumn
import androidx.compose.foundation.lazy.LazyRow
import androidx.compose.foundation.lazy.items
import androidx.compose.foundation.lazy.rememberLazyListState
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.selection.selectable
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.foundation.verticalScroll
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.rounded.Check
import androidx.compose.material.icons.rounded.Close
import androidx.compose.material.icons.rounded.ContentCopy
import androidx.compose.material.icons.rounded.Group
import androidx.compose.material.icons.rounded.Search
import androidx.compose.material.icons.rounded.Share
import androidx.compose.material.icons.rounded.Subtitles
import androidx.compose.material3.CircularProgressIndicator
import androidx.compose.material3.HorizontalDivider
import androidx.compose.material3.Icon
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableIntStateOf
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.alpha
import androidx.compose.ui.draw.clip
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.input.pointer.pointerInput
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.semantics.Role
import androidx.compose.ui.semantics.clearAndSetSemantics
import androidx.compose.ui.semantics.heading
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.IntOffset
import androidx.compose.ui.unit.dp
import androidx.media3.common.C
import com.cinebase.core.model.Episode
import com.cinebase.core.player.PlaybackSource
import com.cinebase.mobile.DEFAULT_SERVER_CHOICES
import com.cinebase.mobile.LocalApp
import com.cinebase.mobile.serverMatches
import com.cinebase.mobile.ui.Corners
import com.cinebase.mobile.ui.LocalCineTheme
import com.cinebase.mobile.ui.MainButton
import com.cinebase.mobile.ui.Message
import com.cinebase.mobile.ui.Motion
import com.cinebase.mobile.ui.Pick
import com.cinebase.mobile.ui.Picture
import com.cinebase.mobile.ui.Pictures
import com.cinebase.mobile.ui.RoundButton
import com.cinebase.mobile.ui.SideButton
import com.cinebase.mobile.ui.Tones
import com.cinebase.mobile.ui.friendly
import com.cinebase.mobile.ui.minutes
import kotlinx.coroutines.delay

private val leave = tween<IntOffset>(Motion.NORMAL, easing = Motion.Out)

/**
 * A sheet inside the player: from the right when the phone lies on its side, from the bottom when it is upright.
 * Not a dialog, because a dialog's window would bring the system bars back.
 */
@Composable
fun SidePanel(panel: Panel?, onClose: () -> Unit, content: @Composable (Panel) -> Unit) {
    BackHandler(panel != null, onClose)
    AnimatedVisibility(panel != null, enter = fadeIn(Motion.normal()), exit = fadeOut(Motion.normal())) {
        Box(Modifier.fillMaxSize().background(Color.Black.copy(alpha = .5f)).clickable(remember { MutableInteractionSource() }, null, onClickLabel = "Close", onClick = onClose))
    }
    BoxWithConstraints(Modifier.fillMaxSize()) {
        val aside = maxWidth > maxHeight
        AnimatedVisibility(
            panel != null, Modifier.align(if (aside) Alignment.CenterEnd else Alignment.BottomCenter),
            enter = if (aside) slideInHorizontally(Motion.page()) { it } else slideInVertically(Motion.page()) { it },
            exit = if (aside) slideOutHorizontally(leave) { it } else slideOutVertically(leave) { it },
        ) {
            val p = remember { mutableStateOf(panel) }.apply { if (panel != null) value = panel }.value ?: return@AnimatedVisibility
            val shape = if (aside) RoundedCornerShape(topStart = Corners.Sheet, bottomStart = Corners.Sheet) else RoundedCornerShape(topStart = Corners.Sheet, topEnd = Corners.Sheet)
            val sides = if (aside) WindowInsetsSides.Vertical + WindowInsetsSides.End else WindowInsetsSides.Horizontal + WindowInsetsSides.Bottom
            Column(
                (if (aside) Modifier.fillMaxHeight().width(minOf(440.dp, this@BoxWithConstraints.maxWidth * .66f)) else Modifier.fillMaxWidth().then(if (p == Panel.EPISODES) Modifier.fillMaxHeight(.62f) else Modifier.heightIn(max = this@BoxWithConstraints.maxHeight * .7f)))
                    .clip(shape).background(Tones.Panel)
                    // Taps here must not reach the picture
                    .pointerInput(Unit) { detectTapGestures { } }
                    .windowInsetsPadding(WindowInsets.safeDrawing.only(sides)),
            ) {
                Row(Modifier.fillMaxWidth().padding(start = 20.dp, end = 8.dp, top = 8.dp), verticalAlignment = Alignment.CenterVertically) {
                    Text(p.title, Modifier.weight(1f).semantics { heading() }, style = MaterialTheme.typography.titleLarge, color = Color.White)
                    RoundButton(Icons.Rounded.Close, "Close", onClose, back = Color.Transparent)
                }
                content(p)
            }
        }
    }
}

@Composable
private fun Choice(text: String, chosen: Boolean, onClick: () -> Unit, enabled: Boolean = true) {
    Row(
        Modifier.fillMaxWidth().clip(RoundedCornerShape(Corners.Panel)).selectable(chosen, enabled, Role.RadioButton, onClick).defaultMinSize(minHeight = 48.dp).padding(horizontal = 12.dp, vertical = 8.dp).alpha(if (enabled) 1f else .4f),
        Arrangement.spacedBy(12.dp), Alignment.CenterVertically,
    ) {
        if (chosen) Icon(Icons.Rounded.Check, null, Modifier.size(22.dp), tint = LocalCineTheme.current.accent) else Spacer(Modifier.size(22.dp))
        Text(text, style = MaterialTheme.typography.bodyLarge, color = if (chosen) Color.White else Tones.Muted)
    }
}

@Composable
private fun Heading(text: String) = Text(text, Modifier.padding(start = 12.dp, top = 12.dp, bottom = 4.dp).semantics { heading() }, style = MaterialTheme.typography.titleSmall, color = Tones.Dim)

@Composable
fun TracksPanel(vm: PhonePlayerViewModel) {
    val accent = LocalCineTheme.current.accent
    Column(Modifier.fillMaxWidth().verticalScroll(rememberScrollState()).padding(horizontal = 8.dp).padding(bottom = 16.dp)) {
        if (vm.isAnimeTitle) {
            Heading("Version")
            Choice("Original with subtitles", !vm.dub, { vm.chooseDub(false) })
            Choice("Dubbed", vm.dub, { vm.chooseDub(true) })
        }
        Heading("Subtitles")
        if (vm.texts.isEmpty()) Text("None for this stream", Modifier.padding(12.dp), style = MaterialTheme.typography.bodyMedium, color = Tones.Muted)
        else {
            Choice("Off", vm.texts.none { it.chosen }, { vm.choose(C.TRACK_TYPE_TEXT, null) })
            vm.texts.forEach { t -> Choice(t.label, t.chosen, { vm.choose(C.TRACK_TYPE_TEXT, t.id) }) }
        }
        Row(
            Modifier.fillMaxWidth()
                .clip(RoundedCornerShape(Corners.Panel))
                .clickable(enabled = !vm.subtitleSearchBusy) { vm.findOnlineSubtitles() }
                .defaultMinSize(minHeight = 48.dp)
                .padding(horizontal = 12.dp, vertical = 8.dp)
                .alpha(if (vm.subtitleSearchBusy) .7f else 1f),
            Arrangement.spacedBy(12.dp),
            Alignment.CenterVertically,
        ) {
            if (vm.subtitleSearchBusy) {
                CircularProgressIndicator(Modifier.size(20.dp), color = accent, strokeWidth = 2.dp)
            } else {
                Icon(Icons.Rounded.Subtitles, null, Modifier.size(22.dp), tint = accent)
            }
            Text(
                if (vm.subtitleSearchBusy) "Searching online subtitles…" else "Find online subtitles",
                style = MaterialTheme.typography.bodyLarge,
                color = Color.White,
            )
        }
        vm.subtitleSearchMessage?.let { msg ->
            Text(msg, Modifier.padding(horizontal = 12.dp, vertical = 2.dp), style = MaterialTheme.typography.bodySmall, color = Tones.Muted)
        }

        Heading("Audio")
        val hasEmbeddedMultiple = vm.audios.size > 1
        val hasSourceMultiple = vm.sourceAudios.size >= 2
        when {
            hasEmbeddedMultiple -> {
                vm.audios.forEach { t -> Choice(t.label, t.chosen, { vm.choose(C.TRACK_TYPE_AUDIO, t.id) }) }
                if (hasSourceMultiple) {
                    Heading("Source language")
                    vm.sourceAudios.forEach { option ->
                        Choice(option.label, vm.isSourceAudioSelected(option), { vm.switchSourceAudio(option) })
                    }
                }
            }
            hasSourceMultiple -> {
                vm.sourceAudios.forEach { option ->
                    Choice(option.label, vm.isSourceAudioSelected(option), { vm.switchSourceAudio(option) })
                }
            }
            vm.audios.isNotEmpty() -> {
                val single = vm.audios.first()
                val label = if (single.label == "Default" || single.label.startsWith("Track ")) {
                    vm.sourceAudios.firstOrNull()?.label ?: single.label
                } else single.label
                Choice(label, true, { vm.choose(C.TRACK_TYPE_AUDIO, single.id) })
            }
            else -> {
                Choice(vm.sourceAudios.firstOrNull()?.label ?: "Default", true, {})
            }
        }
    }
}

@Composable
fun QualityPanel(vm: PhonePlayerViewModel) {
    Column(Modifier.fillMaxWidth().verticalScroll(rememberScrollState()).padding(horizontal = 8.dp).padding(bottom = 16.dp)) {
        vm.qualities.forEach { option ->
            Choice(option.label, option.chosen, { vm.switchQuality(option) })
        }
        if (vm.qualities.size <= 1) {
            Text(
                "Adaptive quality — this stream doesn’t list separate resolutions.",
                Modifier.padding(horizontal = 12.dp, vertical = 8.dp),
                style = MaterialTheme.typography.bodySmall,
                color = Tones.Muted,
            )
        }
    }
}

@Composable
fun SpeedPanel(vm: PhonePlayerViewModel) {
    val together = vm.party.isOn
    Column(Modifier.fillMaxWidth().verticalScroll(rememberScrollState()).padding(horizontal = 8.dp).padding(bottom = 16.dp)) {
        if (together) Text("In a watch party everybody watches at normal speed.", Modifier.padding(12.dp), style = MaterialTheme.typography.bodyMedium, color = Tones.Muted)
        listOf(.5f, .75f, 1f, 1.25f, 1.5f, 2f).forEach { s -> Choice(if (s == 1f) "Normal" else speedLabel(s), vm.speed == s, { vm.changeSpeed(s) }, enabled = !together) }
    }
}

private fun mirrorHint(source: PlaybackSource): String? {
    val embed = source as? PlaybackSource.Embed ?: return null
    val known = DEFAULT_SERVER_CHOICES.firstOrNull { serverMatches(it.key, embed.option.key) }?.label ?: return embed.option.key
    val paren = known.substringAfter('(', "").substringBefore(')', "")
    return paren.takeIf { it.isNotBlank() && !embed.label.contains(it, ignoreCase = true) }
}

@Composable
fun ServersPanel(vm: PhonePlayerViewModel, onPick: () -> Unit) {
    val accent = LocalCineTheme.current.accent
    Column(Modifier.fillMaxWidth().verticalScroll(rememberScrollState()).padding(horizontal = 8.dp).padding(bottom = 16.dp)) {
        if (vm.isWebStage) {
            Text(
                "Playing in the web player. Switch to Direct for native controls, PiP, and watch parties.",
                Modifier.padding(horizontal = 12.dp, vertical = 6.dp),
                style = MaterialTheme.typography.bodySmall,
                color = Tones.Muted,
            )
        }
        if (vm.sources.isEmpty()) {
            Text("No servers available for this title.", Modifier.padding(12.dp), style = MaterialTheme.typography.bodyMedium, color = Tones.Muted)
        } else {
            vm.sources.forEach { source ->
                val chosen = source == vm.activeSource
                val isNative = source is PlaybackSource.Direct || (chosen && !vm.isWebStage && vm.phase == Phase.PLAYING)
                val badge = if (isNative) "Native" else "Web"
                val hint = mirrorHint(source)
                Row(
                    Modifier.fillMaxWidth()
                        .clip(RoundedCornerShape(Corners.Panel))
                        .selectable(chosen, role = Role.RadioButton) {
                            vm.switchSource(source)
                            onPick()
                        }
                        .defaultMinSize(minHeight = 48.dp)
                        .padding(horizontal = 12.dp, vertical = 8.dp),
                    Arrangement.spacedBy(12.dp),
                    Alignment.CenterVertically,
                ) {
                    if (chosen) Icon(Icons.Rounded.Check, null, Modifier.size(22.dp), tint = accent) else Spacer(Modifier.size(22.dp))
                    Column(Modifier.weight(1f)) {
                        Text(source.label, style = MaterialTheme.typography.bodyLarge, color = if (chosen) Color.White else Tones.Muted, maxLines = 1, overflow = TextOverflow.Ellipsis)
                        if (hint != null) Text(hint, style = MaterialTheme.typography.bodySmall, color = Tones.Dim, maxLines = 1, overflow = TextOverflow.Ellipsis)
                    }
                    Text(
                        badge,
                        Modifier.clip(CircleShape)
                            .background(if (isNative) accent.copy(alpha = .18f) else Tones.Fill)
                            .padding(horizontal = 8.dp, vertical = 3.dp),
                        style = MaterialTheme.typography.labelSmall,
                        color = if (isNative) accent else Tones.Muted,
                    )
                }
            }
        }
        if (vm.canSearchAll) {
            HorizontalDivider(Modifier.padding(horizontal = 12.dp, vertical = 8.dp), color = Tones.Line)
            Row(
                Modifier.fillMaxWidth()
                    .clip(RoundedCornerShape(Corners.Panel))
                    .clickable {
                        vm.tryAllSources()
                        onPick()
                    }
                    .defaultMinSize(minHeight = 52.dp)
                    .padding(horizontal = 12.dp, vertical = 8.dp),
                Arrangement.spacedBy(12.dp),
                Alignment.CenterVertically,
            ) {
                Icon(Icons.Rounded.Search, null, Modifier.size(22.dp), tint = accent)
                Column(Modifier.weight(1f)) {
                    Text("Search all sources", style = MaterialTheme.typography.bodyLarge, color = Color.White)
                    Text("Checks every provider for a direct stream", style = MaterialTheme.typography.bodySmall, color = Tones.Muted)
                }
            }
        }
    }
}

@Composable
fun EpisodesPanel(vm: PhonePlayerViewModel, onPick: (Int, Int) -> Unit) {
    val seasons = vm.detail?.seasons.orEmpty()
    var season by remember { mutableIntStateOf(vm.season ?: seasons.firstOrNull()?.n ?: 1) }
    var tries by remember { mutableIntStateOf(0) }
    var found by remember { mutableStateOf<Result<List<Episode>>?>(null) }
    LaunchedEffect(season, tries) { found = null; found = vm.episodes(season) }

    if (seasons.size > 1) {
        val at = seasons.indexOfFirst { it.n == season }.coerceAtLeast(0)
        LazyRow(state = rememberLazyListState(at), contentPadding = PaddingValues(horizontal = 20.dp), horizontalArrangement = Arrangement.spacedBy(8.dp)) {
            items(seasons, key = { it.n }) { s -> Pick(s.name.ifBlank { "Season ${s.n}" }, s.n == season, { season = s.n }) }
        }
    }
    val list = found
    val current = if (season == vm.season) vm.episode else null
    // The wheel only when it takes a moment; most seasons are there at once
    when {
        list == null -> Box(Modifier.fillMaxSize(), Alignment.Center) {
            var slow by remember { mutableStateOf(false) }
            LaunchedEffect(Unit) { delay(250); slow = true }
            if (slow) CircularProgressIndicator(color = Color.White, strokeWidth = 3.dp)
        }
        list.isFailure -> Message("Episodes didn’t load", list.exceptionOrNull()?.friendly(), button = "Try again", onClick = { tries++ })
        list.getOrThrow().isEmpty() -> Message("No episodes yet", null)
        else -> {
            val episodes = list.getOrThrow()
            val pictures = remember(episodes) { episodes.any { !it.still.isNullOrBlank() } }
            val state = remember(episodes) { androidx.compose.foundation.lazy.LazyListState((episodes.indexOfFirst { it.n == current } - 1).coerceAtLeast(0)) }
            LazyColumn(state = state, contentPadding = PaddingValues(start = 8.dp, end = 8.dp, top = 8.dp, bottom = 20.dp)) {
                items(episodes, key = { it.n }, contentType = { "episode" }) { e -> EpisodeLine(e, pictures, e.n == current) { onPick(season, e.n) } }
            }
        }
    }
}

@Composable
private fun EpisodeLine(e: Episode, pictures: Boolean, current: Boolean, onClick: () -> Unit) {
    val app = LocalApp.current
    Row(
        Modifier.fillMaxWidth().clip(RoundedCornerShape(Corners.Panel)).background(if (current) Tones.Fill else Color.Transparent)
            .clickable(enabled = e.aired && !current, onClick = onClick).padding(8.dp).alpha(if (e.aired) 1f else .5f),
        Arrangement.spacedBy(12.dp), Alignment.CenterVertically,
    ) {
        // Without a picture of its own the names still line up
        if (pictures) Picture(app.container.resolve(Pictures.still(e.still)), null, Modifier.size(112.dp, 63.dp).clip(RoundedCornerShape(Corners.Small)))
        Column(Modifier.weight(1f).defaultMinSize(minHeight = 40.dp), Arrangement.Center) {
            val plain = e.name.isBlank() || e.name == "Episode ${e.n}"
            Text(if (plain) "Episode ${e.n}" else "${e.n}. ${e.name}", style = MaterialTheme.typography.titleSmall, color = Color.White, maxLines = 2, overflow = TextOverflow.Ellipsis)
            val line = when {
                current -> "Now playing"
                !e.aired -> e.airDate?.let { "Out on $it" } ?: "Not out yet"
                else -> e.runtime?.takeIf { it > 0 }?.let(::minutes)
            }
            if (line != null) Text(line, style = MaterialTheme.typography.bodySmall, color = if (current) LocalCineTheme.current.accent else Tones.Muted)
        }
    }
}

@OptIn(ExperimentalLayoutApi::class)
@Composable
fun PartyPanel(vm: PhonePlayerViewModel) {
    val app = LocalApp.current
    val context = LocalContext.current
    val party = vm.party
    val code = party.code
    Column(Modifier.fillMaxWidth().verticalScroll(rememberScrollState()).padding(horizontal = 20.dp).padding(top = 4.dp, bottom = 20.dp), Arrangement.spacedBy(12.dp)) {
        if (code == null) {
            Text("Watch together, each on your own screen. When somebody plays, pauses, jumps or changes the episode, it happens for everyone.", style = MaterialTheme.typography.bodyLarge, color = Color.White)
            Text("You get a link to send to your friends. They need an account here to join.", style = MaterialTheme.typography.bodyMedium, color = Tones.Muted)
            var asked by remember { mutableStateOf(false) }
            LaunchedEffect(asked) { if (asked) { delay(3_000); asked = false } }
            MainButton("Start a watch party", { asked = true; vm.startParty() }, icon = Icons.Rounded.Group, enabled = !asked)
            return@Column
        }
        val link = app.container.resolve("/party/$code") ?: code
        Text("Send this link to the people you want to watch with.", style = MaterialTheme.typography.bodyMedium, color = Tones.Muted)
        Text(link, Modifier.fillMaxWidth().background(Tones.Fill, RoundedCornerShape(Corners.Panel)).padding(12.dp), style = MaterialTheme.typography.bodyMedium, color = Color.White)
        FlowRow(horizontalArrangement = Arrangement.spacedBy(8.dp), verticalArrangement = Arrangement.spacedBy(8.dp)) {
            MainButton("Share", { share(context, vm.detail?.item?.title, link) }, icon = Icons.Rounded.Share)
            var copied by remember { mutableStateOf(false) }
            LaunchedEffect(copied) { if (copied) { delay(2_000); copied = false } }
            SideButton(if (copied) "Copied" else "Copy link", { context.getSystemService(ClipboardManager::class.java)?.setPrimaryClip(ClipData.newPlainText("Watch party", link)); copied = true }, icon = if (copied) Icons.Rounded.Check else Icons.Rounded.ContentCopy)
        }
        party.people.forEach { p ->
            Row(Modifier.fillMaxWidth().defaultMinSize(minHeight = 48.dp).semantics(mergeDescendants = true) { }, Arrangement.spacedBy(12.dp), Alignment.CenterVertically) {
                Box(Modifier.size(36.dp).clip(CircleShape).background(Tones.Fill), Alignment.Center) {
                    Text(p.name.take(1).uppercase(), Modifier.clearAndSetSemantics { }, style = MaterialTheme.typography.titleSmall, color = Color.White)
                    app.container.resolve(p.avatar)?.let { Picture(it, null, Modifier.fillMaxSize(), ghost = false) }
                }
                Text(p.name + if (p.id == party.id) " (you)" else "", Modifier.weight(1f), style = MaterialTheme.typography.titleSmall, color = Color.White, maxLines = 1, overflow = TextOverflow.Ellipsis)
                Text(if (!p.follow) "Not in sync" else if (party.waitingFor != null && !p.ready) "Loading" else "In sync", style = MaterialTheme.typography.bodySmall, color = if (p.follow) LocalCineTheme.current.accent else Tones.Muted)
            }
        }
        FlowRow(horizontalArrangement = Arrangement.spacedBy(8.dp), verticalArrangement = Arrangement.spacedBy(8.dp)) {
            SideButton("Leave", party::leave)
            if (party.isMine) {
                var sure by remember { mutableStateOf(false) }
                LaunchedEffect(sure) { if (sure) { delay(4_000); sure = false } }
                SideButton(if (sure) "End it now?" else "End for everyone", { if (sure) party.endForAll() else sure = true })
            }
        }
    }
}

/** The system's share sheet. It is not "leaving the app", so the film doesn't shrink into a small window. */
private fun share(context: Context, title: String?, link: String) {
    val send = Intent(Intent.ACTION_SEND).setType("text/plain").putExtra(Intent.EXTRA_SUBJECT, "Watch party").putExtra(Intent.EXTRA_TEXT, "Watch ${title ?: "this"} with me on CineBase:\n$link")
    runCatching { context.startActivity(Intent.createChooser(send, null).addFlags(Intent.FLAG_ACTIVITY_NO_USER_ACTION)) }
}
