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
import androidx.activity.compose.BackHandler
import androidx.compose.foundation.selection.selectable
import androidx.compose.ui.focus.*

/** Choosing and editing profiles, with the PINs both need. Survives rotation; a PIN is only ever kept in memory. */
class ProfileSwitcher(private val container: MobileContainer) : ViewModel() {
    /** The profile that is being opened. */
    var busy by mutableStateOf<Int?>(null)
        private set
    var ask by mutableStateOf<PinAsk?>(null)
        private set
    var message by mutableStateOf<String?>(null)
        private set
    /** Counts wrong PINs, so each one shakes the boxes. */
    var wrong by mutableIntStateOf(0)
        private set
    /** Which profile's form is open: its id, 0 for a new one. */
    var editing by mutableStateOf<Int?>(null)
    private val pins = mutableMapOf<Int, String>()

    fun pinOf(id: Int): String? = pins[id]
    fun close() { if (busy == null) { ask = null; message = null } }
    fun forget() { pins.clear(); editing = null; ask = null; message = null }

    fun choose(target: Profile, active: Profile?, all: List<Profile>) {
        if (busy != null) return
        message = null
        val need = pinFor(target, active, all)
        if (need != null) ask = need else go(PinAsk(target), null, null, all)
    }

    /** Opens the form for [target], or for a new profile. Moves the device to a profile that may do that first. */
    fun edit(target: Profile?, active: Profile?, all: List<Profile>) {
        if (busy != null) return
        message = null
        val id = target?.id ?: 0
        val manager = managerFor(target, active, all)
        // Its own PIN is needed to change its lock, also when it is already the one that is active
        val self = target?.takeIf { it.hasPin && !it.isKids && pins[it.id] == null }
        when {
            self != null -> ask = PinAsk(self, edit = id)
            manager == null -> editing = id
            else -> {
                val need = pinFor(manager, active, all)
                if (need != null) ask = need.copy(edit = id) else go(PinAsk(manager, edit = id), null, null, all)
            }
        }
    }

    fun typed(pin: String, adult: Profile?, all: List<Profile>) { ask?.let { go(it, pin, adult, all) } }

    private fun go(what: PinAsk, pin: String?, adult: Profile?, all: List<Profile>) {
        if (busy != null) return
        busy = what.target.id
        message = null
        viewModelScope.launch {
            try {
                if (what.edit == null) container.session.switchProfile(what.target, pin, adult?.id)
                else {
                    container.session.manageAs(what.target, pin, adult?.id)
                    if (pin != null && what.target.hasPin) pins[what.target.id] = pin
                    editing = what.edit
                }
                ask = null
                if (what.edit == null) forget()
            } catch (e: CancellationException) {
                throw e
            } catch (e: ApiException) {
                when {
                    e.body.incorrectPin -> { wrong++; message = "Wrong PIN. Try again." }
                    // The profiles changed on another device since this list was loaded
                    e.body.pinRequired -> {
                        val adults = if (what.target.hasPin) emptyList() else all.filter { !it.isKids && it.hasPin }
                        ask = what.copy(adults = adults)
                    }
                    e.status == 429 -> { wrong++; message = "Too many wrong PINs. Try again in 10 minutes." }
                    else -> message = e.friendly()
                }
            } catch (e: Exception) {
                message = e.friendly()
            } finally {
                busy = null
            }
        }
    }

    /** Saves or deletes, then loads the list again. */
    fun change(id: Int, form: ProfileForm?, done: (String?) -> Unit) {
        viewModelScope.launch {
            val problem = try {
                if (form == null) container.api.deleteProfile(id) else container.api.saveProfile(id.takeIf { it != 0 }, form)
                pins.remove(id)
                if (form != null && !form.kids && !form.removePin) (form.newPin ?: form.oldPin)?.let { if (id != 0) pins[id] = it }
                // It is saved: a list that can't be loaded right now must not look like a failure
                runCatching { container.session.refreshProfiles() }
                null
            } catch (e: CancellationException) {
                throw e
            } catch (e: Exception) {
                if ((e as? ApiException)?.code == "profile_required") "Choose a profile first, then try again." else e.friendly()
            }
            done(problem)
        }
    }
}

@Composable
fun WhoIsWatchingScreen(state: SessionState.ChooseProfile, container: MobileContainer) {
    val vm = viewModel(key = "who") { ProfileSwitcher(container) }
    val scope = rememberCoroutineScope()
    var manage by rememberSaveable { mutableStateOf(state.manage) }
    var signingOut by rememberSaveable { mutableStateOf(false) }
    val active = state.profiles.firstOrNull { it.id == state.lastProfileId }

    val editing = vm.editing
    if (editing != null) {
        val profile = state.profiles.firstOrNull { it.id == editing }
        // Gone meanwhile (just deleted)
        if (editing != 0 && profile == null) LaunchedEffect(Unit) { vm.editing = null }
        else { EditProfile(profile, state.profiles, container, vm) { vm.editing = null }; return }
    }

    fun leaveManage() { manage = false; vm.forget() }
    val mayGoBack = state.back?.profile?.hasPin == false
    BackHandler(manage || mayGoBack) { if (manage && !(state.manage && mayGoBack)) leaveManage() else { vm.forget(); container.session.closeProfilePicker() } }

    if (state.profiles.isEmpty()) {
        Message(if (state.offline) "CineBase can’t be reached" else "No profiles found", if (state.offline) "Check your connection and try again." else null, Modifier.systemBarsPadding(), Icons.Rounded.CloudOff, "Try again") {
            scope.launch { container.session.reloadProfiles() }
        }
        return
    }

    val columns = with(LocalSizes.current) { if (width < 600.dp) 2 else minOf(5, maxOf(3, state.profiles.size)) }
    val face = if (LocalSizes.current.width < 360.dp) 100.dp else 116.dp
    val tiles: List<Profile?> = state.profiles + if (manage && state.profiles.size < 6) listOf(null) else emptyList()
    BoxWithConstraints(Modifier.fillMaxSize().safeDrawingPadding()) {
        Column(
            Modifier.fillMaxWidth().verticalScroll(rememberScrollState()).heightIn(min = maxHeight).padding(horizontal = 20.dp, vertical = 24.dp),
            Arrangement.spacedBy(28.dp, Alignment.CenterVertically), Alignment.CenterHorizontally,
        ) {
            Column(horizontalAlignment = Alignment.CenterHorizontally, verticalArrangement = Arrangement.spacedBy(8.dp)) {
                Text(if (manage) "Edit profiles" else "Who’s watching?", Modifier.semantics { heading() }, style = MaterialTheme.typography.headlineMedium, textAlign = TextAlign.Center)
                if (state.offline) Text("You are offline.", style = MaterialTheme.typography.bodyMedium, color = Tones.Muted)
                vm.message?.takeIf { vm.ask == null }?.let { Text(it, Modifier.announce(), style = MaterialTheme.typography.bodyMedium, color = MaterialTheme.colorScheme.error, textAlign = TextAlign.Center) }
            }
            Column(verticalArrangement = Arrangement.spacedBy(24.dp), horizontalAlignment = Alignment.CenterHorizontally) {
                tiles.chunked(columns).forEach { row ->
                    Row(horizontalArrangement = Arrangement.spacedBy(28.dp)) {
                        row.forEach { p ->
                            if (p == null) FaceTile("Add profile", face, onClick = { vm.edit(null, active, state.profiles) }) {
                                Box(Modifier.fillMaxSize().background(Tones.Fill), Alignment.Center) { Icon(Icons.Rounded.Add, null, tint = Tones.Muted, modifier = Modifier.size(44.dp)) }
                            } else FaceTile(p.name, face, p.hasPin, p.isKids, onClick = { if (manage) vm.edit(p, active, state.profiles) else vm.choose(p, active, state.profiles) }) {
                                Picture(container.resolve(p.avatar), null, Modifier.fillMaxSize())
                                if (vm.busy == p.id && vm.ask == null) Box(Modifier.fillMaxSize().background(Color.Black.copy(alpha = .5f)), Alignment.Center) { CircularProgressIndicator(Modifier.size(32.dp), Color.White, 3.dp) }
                                else if (manage) Box(Modifier.fillMaxSize().background(Color.Black.copy(alpha = .5f)), Alignment.Center) { Icon(Icons.Rounded.Edit, null, tint = Color.White, modifier = Modifier.size(34.dp)) }
                            }
                        }
                    }
                }
            }
            Column(horizontalAlignment = Alignment.CenterHorizontally, verticalArrangement = Arrangement.spacedBy(4.dp)) {
                SideButton(if (manage) "Done" else "Manage profiles", { if (manage) leaveManage() else manage = true }, icon = if (manage) Icons.Rounded.Check else Icons.Rounded.Edit)
                if (!manage && active?.isKids != true) TextButton(onClick = { signingOut = true }, Modifier.heightIn(min = 48.dp)) { Text("Sign out", color = Tones.Muted) }
            }
        }
    }

    PinDialog(vm, container, state.profiles)
    if (signingOut) SignOut(container) { signingOut = false }
}

@Composable
fun SignOut(container: MobileContainer, onNo: () -> Unit) =
    Ask("Sign out on this phone?", "Your lists and what you watched stay in your account.", "Sign out", onNo) { container.appScope.launch { container.session.signOut() } }

fun Modifier.announce() = semantics { liveRegion = LiveRegionMode.Polite }

@Composable
private fun FaceTile(name: String, size: Dp, locked: Boolean = false, kids: Boolean = false, onClick: () -> Unit, picture: @Composable BoxScope.() -> Unit) {
    Column(Modifier.width(size + 12.dp).clip(RoundedCornerShape(14.dp)).clickable(onClick = onClick).padding(6.dp), horizontalAlignment = Alignment.CenterHorizontally) {
        Box(Modifier.size(size).clip(RoundedCornerShape(12.dp)), content = picture)
        Row(Modifier.padding(top = 8.dp), Arrangement.spacedBy(4.dp), Alignment.CenterVertically) {
            Text(name, Modifier.weight(1f, fill = false), style = MaterialTheme.typography.titleSmall, maxLines = 1, overflow = TextOverflow.Ellipsis)
            if (locked) Icon(Icons.Rounded.Lock, "Has a PIN", tint = Tones.Dim, modifier = Modifier.size(16.dp))
        }
        if (kids) KidsLabel(Modifier.padding(top = 4.dp))
    }
}

@Composable
fun KidsLabel(modifier: Modifier = Modifier) =
    Text("Kids", modifier.clip(CircleShape).background(Color.White.copy(alpha = .14f)).padding(horizontal = 8.dp, vertical = 2.dp), style = MaterialTheme.typography.labelSmall)

// ---------------------------------------------------------------- PIN

/** Shows itself when [vm] needs a PIN. */
@Composable
fun PinDialog(vm: ProfileSwitcher, container: MobileContainer, all: List<Profile>) {
    val ask = vm.ask ?: return
    var pin by remember(ask) { mutableStateOf("") }
    var adult by remember(ask) { mutableStateOf(ask.adults.firstOrNull()) }
    val shake = remember { Animatable(0f) }
    val haptics = LocalView.current
    val seen = remember { vm.wrong }
    LaunchedEffect(vm.wrong) {
        if (vm.wrong == seen) return@LaunchedEffect
        haptics.performHapticFeedback(android.view.HapticFeedbackConstants.LONG_PRESS)
        shake.animateTo(0f, keyframes { durationMillis = 360; -14f at 50; 14f at 120; -9f at 190; 9f at 260; 0f at 360 })
        pin = ""
    }
    // Anything else that went wrong (no connection) also starts over
    LaunchedEffect(vm.busy, vm.message) { if (vm.busy == null && vm.message != null) { delay(360); pin = "" } }

    val who = adult ?: ask.target
    BasicAlertDialog(onDismissRequest = vm::close) {
        Column(
            Modifier.clip(RoundedCornerShape(28.dp)).background(LocalCineTheme.current.surface).verticalScroll(rememberScrollState()).padding(24.dp),
            Arrangement.spacedBy(16.dp), Alignment.CenterHorizontally,
        ) {
            if (ask.adults.size > 1) Row(Modifier.horizontalScroll(rememberScrollState()), Arrangement.spacedBy(12.dp)) {
                ask.adults.forEach { a ->
                    Picture(
                        container.resolve(a.avatar), a.name,
                        Modifier.size(56.dp).clip(RoundedCornerShape(10.dp)).border(if (a == adult) 3.dp else 0.dp, if (a == adult) Color.White else Color.Transparent, RoundedCornerShape(10.dp))
                            .selectable(a == adult) { adult = a; pin = "" },
                    )
                }
            // On its side the phone only has room for the boxes above the keyboard
            } else if (LocalSizes.current.height >= 480.dp) Picture(container.resolve(who.avatar), null, Modifier.size(64.dp).clip(RoundedCornerShape(12.dp)))
            Column(horizontalAlignment = Alignment.CenterHorizontally, verticalArrangement = Arrangement.spacedBy(4.dp)) {
                Text("Enter ${who.name}’s PIN", style = MaterialTheme.typography.titleLarge, textAlign = TextAlign.Center)
                val problem = vm.message
                Text(
                    problem ?: if (vm.busy != null) "Checking…" else if (ask.adults.isNotEmpty()) "A grown-up has to unlock this." else "4 digits",
                    Modifier.announce(), style = MaterialTheme.typography.bodyMedium, color = if (problem != null) MaterialTheme.colorScheme.error else Tones.Muted, textAlign = TextAlign.Center,
                )
            }
            PinBoxes(pin, { v -> if (vm.busy == null) { pin = v; if (v.length == 4) vm.typed(v, adult, all) } }, "4-digit PIN", Modifier.graphicsLayer { translationX = shake.value.dp.toPx() }, focus = true)
            TextButton(onClick = vm::close, modifier = Modifier.heightIn(min = 48.dp)) { Text("Cancel", color = Color.White) }
        }
    }
}

/** Four boxes that are one number field, so the phone's own keyboard, pasting and TalkBack work. */
@Composable
fun PinBoxes(pin: String, change: (String) -> Unit, label: String, modifier: Modifier = Modifier, focus: Boolean = false) {
    val requester = remember { FocusRequester() }
    val keyboard = LocalSoftwareKeyboardController.current
    if (focus) LaunchedEffect(Unit) { delay(80); runCatching { requester.requestFocus() }; keyboard?.show() }
    var focused by remember { mutableStateOf(false) }
    BasicTextField(
        // The cursor always stays behind the last digit
        value = TextFieldValue(pin, androidx.compose.ui.text.TextRange(pin.length)),
        onValueChange = { v -> v.text.filter { it in '0'..'9' }.take(4).let { if (it != pin) change(it) } },
        modifier = modifier.focusRequester(requester).onFocusChanged { focused = it.isFocused }.semantics { contentDescription = label },
        singleLine = true,
        visualTransformation = PasswordVisualTransformation(),
        keyboardOptions = KeyboardOptions(keyboardType = KeyboardType.NumberPassword, imeAction = ImeAction.Done),
        decorationBox = {
            Row(horizontalArrangement = Arrangement.spacedBy(10.dp)) {
                repeat(4) { i ->
                    val here = focused && i == minOf(pin.length, 3)
                    Box(
                        Modifier.size(50.dp, 58.dp).clip(RoundedCornerShape(12.dp)).background(Tones.Fill).border(if (here) 2.dp else 1.dp, if (here) Color.White else Tones.Line, RoundedCornerShape(12.dp)),
                        Alignment.Center,
                    ) { if (i < pin.length) Box(Modifier.size(13.dp).clip(CircleShape).background(Color.White)) }
                }
            }
        },
    )
}

// ---------------------------------------------------------------- FORM

@Composable
private fun EditProfile(profile: Profile?, all: List<Profile>, container: MobileContainer, vm: ProfileSwitcher, onDone: () -> Unit) {
    val id = profile?.id ?: 0
    var name by rememberSaveable { mutableStateOf(profile?.name.orEmpty()) }
    var avatar by rememberSaveable { mutableStateOf(profile?.avatar.orEmpty()) }
    var kids by rememberSaveable { mutableStateOf(profile?.isKids == true) }
    val hadPin = profile?.hasPin == true
    var lock by rememberSaveable { mutableStateOf(hadPin) }
    var changing by rememberSaveable { mutableStateOf(false) }
    var pin by remember { mutableStateOf("") }
    var avatars by remember { mutableStateOf<List<Avatar>>(emptyList()) }
    var busy by remember { mutableStateOf(false) }
    var problem by remember { mutableStateOf<String?>(null) }
    var deleting by rememberSaveable { mutableStateOf(false) }
    val keyboard = LocalSoftwareKeyboardController.current
    LaunchedEffect(Unit) {
        try {
            avatars = container.api.profilesPage().avatars
            if (avatar.isEmpty()) {
                // One nobody has yet
                val taken = all.map { it.avatar }
                avatar = (avatars.filter { it.path !in taken }.ifEmpty { avatars }).randomOrNull()?.path.orEmpty()
            }
        } catch (e: CancellationException) { throw e } catch (e: Exception) { problem = e.friendly() }
    }
    BackHandler { if (!busy) onDone() }

    // Its PIN can only be changed by the profile itself, and a Kids profile may not change anything
    val fixedPin = hadPin && profile?.isKids == true
    val needsPin = !kids && lock && (!hadPin || changing)
    val ready = !busy && name.isNotBlank() && (!needsPin || pin.length == 4)
    fun save() {
        if (!ready) return
        busy = true; problem = null; keyboard?.hide()
        val remove = hadPin && !fixedPin && (kids || !lock)
        val new = pin.takeIf { needsPin }
        vm.change(id, ProfileForm(name, avatar, kids, new, if (remove || (hadPin && new != null)) vm.pinOf(id) else null, remove)) { busy = false; problem = it; if (it == null) onDone() }
    }

    Column(Modifier.fillMaxSize().safeDrawingPadding()) {
        Row(Modifier.fillMaxWidth().heightIn(min = 56.dp).padding(horizontal = 4.dp), verticalAlignment = Alignment.CenterVertically) {
            IconButton(onClick = onDone, enabled = !busy) { Icon(Icons.Rounded.Close, "Close") }
            Text(if (profile == null) "New profile" else "Edit profile", Modifier.weight(1f).padding(start = 8.dp).semantics { heading() }, style = MaterialTheme.typography.titleLarge)
            TextButton(onClick = ::save, enabled = ready, modifier = Modifier.heightIn(min = 48.dp)) { Text(if (busy) "Saving…" else "Save") }
        }
        Column(
            Modifier.weight(1f).fillMaxWidth().verticalScroll(rememberScrollState()).wrapContentWidth().widthIn(max = 560.dp).padding(vertical = 12.dp),
            Arrangement.spacedBy(18.dp), Alignment.CenterHorizontally,
        ) {
            Picture(container.resolve(avatar.ifEmpty { null }), null, Modifier.size(112.dp).clip(RoundedCornerShape(16.dp)))
            LazyRow(contentPadding = PaddingValues(horizontal = 20.dp), horizontalArrangement = Arrangement.spacedBy(10.dp)) {
                items(avatars, key = { it.id }) { a ->
                    val on = a.path == avatar
                    Picture(
                        container.resolve(a.path), a.name,
                        Modifier.size(64.dp).clip(RoundedCornerShape(12.dp)).border(if (on) 3.dp else 0.dp, if (on) Color.White else Color.Transparent, RoundedCornerShape(12.dp)).selectable(on, role = Role.RadioButton) { avatar = a.path },
                    )
                }
            }
            OutlinedTextField(
                name, { name = it.take(40) }, Modifier.fillMaxWidth().padding(horizontal = 20.dp), label = { Text("Name") }, singleLine = true, shape = RoundedCornerShape(12.dp),
                keyboardOptions = KeyboardOptions(capitalization = KeyboardCapitalization.Words, imeAction = ImeAction.Done), keyboardActions = KeyboardActions(onDone = { keyboard?.hide() }),
            )
            Column {
                val may = kids || mayBeKids(profile?.id, all)
                SwitchLine("Kids profile", kids, { kids = it }, if (may) "Leaving it needs a grown-up’s PIN." else "Lock another grown-up’s profile with a PIN first, so children can’t leave Kids.", may && !fixedPin, 20.dp)
                if (!kids) {
                    SwitchLine("Lock with a PIN", lock, { lock = it; changing = false; pin = "" }, "Asks for 4 digits before this profile opens.", inset = 20.dp)
                    if (lock && hadPin && !changing) TextButton(onClick = { changing = true }, Modifier.padding(horizontal = 8.dp).heightIn(min = 48.dp)) { Text("Change PIN") }
                }
            }
            if (needsPin) Column(horizontalAlignment = Alignment.CenterHorizontally, verticalArrangement = Arrangement.spacedBy(10.dp)) {
                Text(if (hadPin) "New PIN" else "Choose a PIN", style = MaterialTheme.typography.titleSmall)
                PinBoxes(pin, { pin = it; if (it.length == 4) keyboard?.hide() }, "New 4-digit PIN", focus = true)
            }
            problem?.let { Text(it, Modifier.padding(horizontal = 20.dp).announce(), style = MaterialTheme.typography.bodyMedium, color = MaterialTheme.colorScheme.error, textAlign = TextAlign.Center) }
            if (profile != null && all.size > 1 && !fixedPin) TextButton(onClick = { deleting = true }, enabled = !busy, modifier = Modifier.heightIn(min = 48.dp)) {
                Icon(Icons.Rounded.Delete, null, tint = MaterialTheme.colorScheme.error, modifier = Modifier.size(20.dp))
                Text("Delete profile", Modifier.padding(start = 8.dp), color = MaterialTheme.colorScheme.error)
            }
        }
    }
    if (deleting && profile != null) Ask("Delete ${profile.name}?", "Its lists and what it watched are deleted too. This can’t be undone.", "Delete", { deleting = false }) {
        busy = true; problem = null
        vm.change(id, null) { busy = false; problem = it; if (it == null) onDone() }
    }
}
