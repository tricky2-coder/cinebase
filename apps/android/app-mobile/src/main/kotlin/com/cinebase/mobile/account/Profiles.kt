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
import androidx.compose.animation.*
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
    var manage by rememberSaveable { mutableStateOf(state.manage) }
    var signingOut by rememberSaveable { mutableStateOf(false) }
    val active = state.profiles.firstOrNull { it.id == state.lastProfileId }

    // Gone meanwhile (just deleted)
    val editing = vm.editing?.takeIf { id -> id == 0 || state.profiles.any { it.id == id } }
    LaunchedEffect(editing, vm.editing) { if (editing == null) vm.editing = null }
    // The form comes up over the faces and goes down again
    AnimatedContent(
        editing, Modifier.fillMaxSize().ambient(), label = "form",
        transitionSpec = {
            if (targetState != null) fadeIn(Motion.normal()) + slideInVertically(Motion.page()) { it / 14 } togetherWith fadeOut(tween(90))
            else fadeIn(Motion.normal()) togetherWith fadeOut(tween(Motion.QUICK, easing = Motion.Out)) + slideOutVertically(tween(Motion.QUICK, easing = Motion.Out)) { it / 14 }
        },
    ) { id ->
        if (id == null) Faces(state, container, vm, active, manage, { manage = it }) { signingOut = true }
        else {
            // Still known while the form of a deleted profile goes away
            val before = remember { arrayOfNulls<Profile>(1) }
            state.profiles.firstOrNull { it.id == id }?.let { before[0] = it }
            EditProfile(before[0], state.profiles, container, vm) { vm.editing = null }
        }
    }
    PinDialog(vm, container, state.profiles)
    if (signingOut) SignOut(container) { signingOut = false }
}

@Composable
private fun Faces(state: SessionState.ChooseProfile, container: MobileContainer, vm: ProfileSwitcher, active: Profile?, manage: Boolean, setManage: (Boolean) -> Unit, signOut: () -> Unit) {
    val scope = rememberCoroutineScope()
    fun leaveManage() { setManage(false); vm.forget() }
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
            Column(horizontalAlignment = Alignment.CenterHorizontally) {
                // On its side the phone needs the height for the faces
                if (LocalSizes.current.height >= 480.dp) Mark(52.dp, Modifier.padding(bottom = 24.dp))
                AnimatedContent(if (manage) "Edit profiles" else "Who’s watching?", contentAlignment = Alignment.Center, transitionSpec = { fadeIn(Motion.normal()) togetherWith fadeOut(tween(90)) }, label = "title") {
                    Text(it, Modifier.semantics { heading() }, style = MaterialTheme.typography.headlineLarge, textAlign = TextAlign.Center)
                }
                if (state.offline) Text("You are offline.", Modifier.padding(top = 8.dp), style = MaterialTheme.typography.bodyMedium, color = Tones.Muted)
                Problem(vm.message.takeIf { vm.ask == null }, Modifier.padding(top = 8.dp), TextAlign.Center)
            }
            // The row for "Add profile" opens up instead of pushing everything away at once
            Column(Modifier.animateContentSize(Motion.normal()), Arrangement.spacedBy(20.dp), Alignment.CenterHorizontally) {
                tiles.chunked(columns).forEach { row ->
                    Row(horizontalArrangement = Arrangement.spacedBy(16.dp)) {
                        row.forEach { p ->
                            if (p == null) FaceTile("Add profile", face, onClick = { vm.edit(null, active, state.profiles) }) {
                                Box(Modifier.fillMaxSize().background(Tones.Fill), Alignment.Center) { Icon(Icons.Rounded.Add, null, tint = Tones.Muted, modifier = Modifier.size(44.dp)) }
                            } else FaceTile(p.name, face, p.hasPin, p.isKids, here = !manage && state.profiles.size > 1 && p.id == active?.id, dim = vm.busy != null && vm.busy != p.id && vm.ask == null, onClick = { if (manage) vm.edit(p, active, state.profiles) else vm.choose(p, active, state.profiles) }) {
                                Picture(container.resolve(p.avatar), null, Modifier.fillMaxSize())
                                val busy = vm.busy == p.id && vm.ask == null
                                Veil(manage && !busy) { Icon(Icons.Rounded.Edit, null, tint = Color.White, modifier = Modifier.size(32.dp)) }
                                Veil(busy) { CircularProgressIndicator(Modifier.size(32.dp), Color.White, 3.dp) }
                            }
                        }
                    }
                }
            }
            Column(horizontalAlignment = Alignment.CenterHorizontally, verticalArrangement = Arrangement.spacedBy(4.dp)) {
                SideButton(if (manage) "Done" else "Manage profiles", { if (manage) leaveManage() else setManage(true) }, icon = if (manage) Icons.Rounded.Check else Icons.Rounded.Edit)
                AnimatedVisibility(!manage && active?.isKids != true, enter = fadeIn(Motion.normal()) + expandVertically(Motion.normal()), exit = fadeOut(Motion.quick()) + shrinkVertically(Motion.normal())) {
                    TextButton(onClick = signOut, Modifier.heightIn(min = 48.dp)) { Text("Sign out", color = Tones.Muted) }
                }
            }
        }
    }
}

/** Darkens a face and puts something on it. */
@Composable
fun Veil(on: Boolean, content: @Composable () -> Unit) {
    AnimatedVisibility(on, enter = fadeIn(Motion.quick()), exit = fadeOut(Motion.quick())) {
        Box(Modifier.fillMaxSize().background(Color.Black.copy(alpha = .5f)), Alignment.Center) { content() }
    }
}

@Composable
fun SignOut(container: MobileContainer, onNo: () -> Unit) =
    Ask("Sign out on this phone?", "Your lists and what you watched stay in your account.", "Sign out", onNo) { container.appScope.launch { container.session.signOut() } }

fun Modifier.announce() = semantics { liveRegion = LiveRegionMode.Polite }

@Composable
private fun FaceTile(name: String, size: Dp, locked: Boolean = false, kids: Boolean = false, here: Boolean = false, dim: Boolean = false, onClick: () -> Unit, picture: @Composable BoxScope.() -> Unit) {
    val touch = rememberTouch()
    val accent = LocalCineTheme.current.accent
    val shape = RoundedCornerShape(Corners.Panel)
    val light = animateFloatAsState(if (dim) .35f else 1f, Motion.normal(), label = "dim")
    Column(
        Modifier.width(size + 12.dp).graphicsLayer { alpha = light.value }.press(touch).clickable(touch, null, role = Role.Button, onClick = onClick).padding(6.dp),
        horizontalAlignment = Alignment.CenterHorizontally,
    ) {
        // The website's edge: a thin light one, and the theme's colour around the profile this phone is on
        Box(Modifier.size(size).clip(shape).indication(touch, ripple()).border(if (here) 2.5.dp else 1.dp, if (here) accent else Color.White.copy(alpha = .1f), shape), content = picture)
        Row(Modifier.padding(top = 10.dp), Arrangement.spacedBy(4.dp), Alignment.CenterVertically) {
            Text(name, Modifier.weight(1f, fill = false), style = MaterialTheme.typography.titleSmall, color = if (here) accent else Color.White, maxLines = 1, overflow = TextOverflow.Ellipsis)
            if (locked) Icon(Icons.Rounded.Lock, "Has a PIN", tint = Tones.Dim, modifier = Modifier.size(14.dp))
        }
        if (kids) KidsLabel(Modifier.padding(top = 4.dp))
    }
}

/** A small face to pick from a row of them. */
@Composable
fun FacePick(url: String?, name: String?, on: Boolean, size: Dp, onClick: () -> Unit) {
    val touch = rememberTouch()
    val shape = RoundedCornerShape(Corners.Panel)
    val main = Tones.Main
    val edge by animateColorAsState(if (on) main else main.copy(alpha = 0f), Motion.quick(), label = "edge")
    Picture(url, name, Modifier.press(touch).size(size).clip(shape).border(3.dp, edge, shape).selectable(on, touch, ripple(), role = Role.RadioButton, onClick = onClick))
}

@Composable
fun KidsLabel(modifier: Modifier = Modifier) =
    Text("Kids", modifier.clip(CircleShape).background(Tones.Fill).padding(horizontal = 8.dp, vertical = 2.dp), style = MaterialTheme.typography.labelSmall)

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
            Modifier.clip(RoundedCornerShape(Corners.Sheet)).background(Tones.Panel).verticalScroll(rememberScrollState()).padding(24.dp),
            Arrangement.spacedBy(16.dp), Alignment.CenterHorizontally,
        ) {
            if (ask.adults.size > 1) Row(Modifier.horizontalScroll(rememberScrollState()), Arrangement.spacedBy(12.dp)) {
                ask.adults.forEach { a ->
                    FacePick(container.resolve(a.avatar), a.name, a == adult, 56.dp) { adult = a; pin = "" }
                }
            // On its side the phone only has room for the boxes above the keyboard
            } else if (LocalSizes.current.height >= 480.dp) Picture(container.resolve(who.avatar), null, Modifier.size(64.dp).clip(RoundedCornerShape(Corners.Panel)))
            Column(horizontalAlignment = Alignment.CenterHorizontally, verticalArrangement = Arrangement.spacedBy(4.dp)) {
                Text("Enter ${who.name}’s PIN", style = MaterialTheme.typography.titleLarge, textAlign = TextAlign.Center)
                val problem = vm.message
                Text(
                    problem ?: if (vm.busy != null) "Checking…" else if (ask.adults.isNotEmpty()) "A grown-up has to unlock this." else "4 digits",
                    Modifier.announce(), style = MaterialTheme.typography.bodyMedium, color = if (problem != null) MaterialTheme.colorScheme.error else Tones.Muted, textAlign = TextAlign.Center,
                )
            }
            PinBoxes(pin, { v -> if (vm.busy == null) { pin = v; if (v.length == 4) vm.typed(v, adult, all) } }, "4-digit PIN", Modifier.graphicsLayer { translationX = shake.value.dp.toPx() }, focus = true, wrong = vm.message != null && (pin.isEmpty() || pin.length == 4))
            TextButton(onClick = vm::close, modifier = Modifier.heightIn(min = 48.dp)) { Text("Cancel", color = Color.White) }
        }
    }
}

/** Four boxes that are one number field, so the phone's own keyboard, pasting and TalkBack work. */
@Composable
fun PinBoxes(pin: String, change: (String) -> Unit, label: String, modifier: Modifier = Modifier, focus: Boolean = false, wrong: Boolean = false) {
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
                    val shape = RoundedCornerShape(Corners.Panel)
                    val edge by animateColorAsState(if (wrong) MaterialTheme.colorScheme.error else if (here) Color.White else Tones.Line, Motion.quick(), label = "edge")
                    Box(Modifier.size(50.dp, 58.dp).clip(shape).background(Tones.Fill).border(if (here) 2.dp else 1.dp, edge, shape), Alignment.Center) {
                        // Each digit pops in under the finger
                        val dot = animateFloatAsState(if (i < pin.length) 1f else 0f, if (i < pin.length) spring(.55f, 700f) else tween(120), label = "digit")
                        Box(Modifier.size(13.dp).graphicsLayer { scaleX = dot.value; scaleY = dot.value; alpha = dot.value.coerceIn(0f, 1f) }.clip(CircleShape).background(Color.White))
                    }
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
    val margin = LocalSizes.current.margin
    // Starts at the face it has
    val faces = rememberLazyListState()
    LaunchedEffect(avatars) { avatars.indexOfFirst { it.path == avatar }.takeIf { it > 0 }?.let { faces.scrollToItem(it - 1) } }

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
        // Same bar as every page
        CenterAlignedTopAppBar(
            title = { Text(if (id == 0) "New profile" else "Edit profile", Modifier.semantics { heading() }, style = MaterialTheme.typography.titleMedium, maxLines = 1) },
            navigationIcon = { IconButton(onClick = onDone, enabled = !busy) { Icon(Icons.Rounded.Close, "Close") } },
            actions = { TextButton(onClick = ::save, enabled = ready, modifier = Modifier.heightIn(min = 48.dp)) { Text(if (busy) "Saving…" else "Save") } },
            windowInsets = WindowInsets(0), colors = TopAppBarDefaults.centerAlignedTopAppBarColors(containerColor = Color.Transparent),
        )
        Column(
            Modifier.weight(1f).fillMaxWidth().verticalScroll(rememberScrollState()).wrapContentWidth().widthIn(max = 560.dp).padding(vertical = 12.dp),
            Arrangement.spacedBy(20.dp), Alignment.CenterHorizontally,
        ) {
            Crossfade(avatar, Modifier.size(112.dp).clip(RoundedCornerShape(Corners.Sheet)), Motion.normal(), label = "face") { Picture(container.resolve(it.ifEmpty { null }), null, Modifier.fillMaxSize()) }
            // The height is there before the faces are
            LazyRow(Modifier.height(64.dp), faces, contentPadding = PaddingValues(horizontal = margin), horizontalArrangement = Arrangement.spacedBy(10.dp)) {
                items(avatars, key = { it.id }, contentType = { "face" }) { a -> FacePick(container.resolve(a.path), a.name, a.path == avatar, 64.dp) { avatar = a.path } }
            }
            Field(
                name, { name = it.take(40) }, "Name", Modifier.padding(horizontal = margin),
                options = KeyboardOptions(capitalization = KeyboardCapitalization.Words, imeAction = ImeAction.Done), actions = KeyboardActions(onDone = { keyboard?.hide() }),
            )
            Group {
                val may = kids || mayBeKids(profile?.id, all)
                SwitchLine("Kids profile", kids, { kids = it }, if (may) "Leaving it needs a grown-up’s PIN." else "Lock another grown-up’s profile with a PIN first, so children can’t leave Kids.", may && !fixedPin, 16.dp)
                Opening(!kids) {
                    Between()
                    SwitchLine("Lock with a PIN", lock, { lock = it; changing = false; pin = "" }, "Asks for 4 digits before this profile opens.", inset = 16.dp)
                }
                Opening(!kids && lock && hadPin && !changing) {
                    Between()
                    Line("Change PIN", { changing = true }, inset = 16.dp)
                }
                Opening(needsPin) {
                    Between()
                    Column(Modifier.fillMaxWidth().padding(16.dp), Arrangement.spacedBy(12.dp), Alignment.CenterHorizontally) {
                        Text(if (hadPin) "New PIN" else "Choose a PIN", style = MaterialTheme.typography.titleSmall)
                        PinBoxes(pin, { pin = it; if (it.length == 4) keyboard?.hide() }, "New 4-digit PIN", focus = true)
                    }
                }
            }
            Problem(problem, Modifier.padding(horizontal = margin), TextAlign.Center)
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

/** A part of the form that opens and closes. */
@Composable
private fun Opening(on: Boolean, content: @Composable ColumnScope.() -> Unit) =
    AnimatedVisibility(on, enter = fadeIn(Motion.normal()) + expandVertically(Motion.normal()), exit = fadeOut(Motion.quick()) + shrinkVertically(Motion.normal())) { Column(content = content) }
