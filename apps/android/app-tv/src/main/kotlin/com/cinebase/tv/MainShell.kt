package com.cinebase.tv

import androidx.activity.compose.BackHandler
import androidx.compose.animation.animateColorAsState
import androidx.compose.animation.core.animateFloatAsState
import androidx.compose.animation.core.tween
import androidx.compose.animation.fadeIn
import androidx.compose.animation.fadeOut
import androidx.compose.foundation.background
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.fillMaxHeight
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.ui.graphics.Brush
import androidx.compose.ui.input.key.*
import androidx.compose.foundation.clickable
import androidx.compose.foundation.focusGroup
import androidx.compose.runtime.saveable.rememberSaveableStateHolder
import androidx.compose.ui.focus.FocusRequester
import androidx.compose.ui.focus.focusProperties
import androidx.compose.ui.focus.focusRequester
import androidx.compose.ui.focus.focusRestorer
import androidx.compose.ui.focus.onFocusChanged
import androidx.lifecycle.Lifecycle
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.width
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.runtime.CompositionLocalProvider
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.graphics.graphicsLayer
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.unit.sp
import com.cinebase.core.ui.CineColors
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.filled.Favorite
import androidx.compose.material.icons.filled.Home


import androidx.compose.material.icons.filled.Search
import androidx.compose.material.icons.filled.Settings

import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.remember
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.saveable.rememberSaveable
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.graphics.vector.ImageVector
import androidx.compose.ui.layout.ContentScale
import androidx.compose.ui.unit.dp
import androidx.navigation.NavType
import androidx.navigation.compose.NavHost
import androidx.navigation.compose.composable
import androidx.navigation.compose.rememberNavController
import androidx.navigation.navArgument
import androidx.tv.material3.Icon
import androidx.tv.material3.Text
import com.cinebase.core.data.SessionState
import com.cinebase.core.model.CatalogItem
import com.cinebase.core.model.TitleRef
import com.cinebase.core.model.TitleSource
import com.cinebase.core.ui.RemoteImage
import com.cinebase.feature.detail.DetailScreen
import com.cinebase.core.model.PersonRef
import com.cinebase.core.model.PersonSource
import com.cinebase.core.model.PlayRequest
import com.cinebase.feature.person.NotificationsScreen
import com.cinebase.feature.person.PersonScreen
import androidx.lifecycle.compose.collectAsStateWithLifecycle
import androidx.compose.material.icons.filled.Notifications
import com.cinebase.core.presentation.PlayerDeps
import com.cinebase.feature.player.PlayerScreen
import com.cinebase.feature.home.BrowseKind
import com.cinebase.feature.home.BrowseScreen
import com.cinebase.feature.home.MyListScreen
import com.cinebase.feature.search.SearchScreen
import com.cinebase.feature.settings.SettingsScreen

val LocalReducedMotion = com.cinebase.core.ui.ReduceMotion

internal enum class Tab(val label: String, val icon: ImageVector) {

    SEARCH("Search", Icons.Default.Search),
    HOME("Home", Icons.Default.Home),
    MOVIES("Movies", MovieIcon),
    SERIES("TV Shows", TelevisionIcon),
    ANIME("Anime", AnimeIcon),
    MY_LIST("My List", Icons.Default.Favorite),
    NOTIFICATIONS("Notifications", Icons.Default.Notifications),
    SETTINGS("Settings", Icons.Default.Settings),
}

@Composable
fun MainShell(container: AppContainer, state: SessionState.Ready) {
    val nav = rememberNavController()
    // Only navigate from a settled page. A second OK pressed while the first page is still
    // opening (its entry is not RESUMED yet) would otherwise stack a duplicate page.
    fun openRoute(route: String) {
        if (nav.currentBackStackEntry?.lifecycle?.currentState == Lifecycle.State.RESUMED) nav.navigate(route)
    }
    fun titleRoute(ref: TitleRef) = "detail/${ref.source.path}/${ref.id}"
    val openRef: (TitleRef) -> Unit = { ref -> openRoute(titleRoute(ref)) }
    val openTitle: (CatalogItem) -> Unit = { item -> item.ref?.let(openRef) }
    val unread by container.people.unreadCount.collectAsStateWithLifecycle()
    val hasUpdateBadge by container.updater.hasUpdateBadge.collectAsStateWithLifecycle()
    val updateStatus by container.updater.lastCheckStatus.collectAsStateWithLifecycle()

    // A Watch Next card on the home screen was opened: show that title (Resume is on its page).
    // Not guarded like openRoute(): the app may still be resuming. Close a player left under it first,
    // or its ViewModel (and ExoPlayer) would live on beneath the title page.
    val deepLink by container.pendingDeepLink.collectAsStateWithLifecycle()
    LaunchedEffect(deepLink) {
        val ref = deepLink ?: return@LaunchedEffect
        container.pendingDeepLink.value = null
        nav.navigate(titleRoute(ref)) { popUpTo("player") { inclusive = true } }
    }
    // The title being played. Held here (not in the route) because a TitleDetail is too big for
    // navigation arguments; after process death the player route finds it empty and closes.
    var playing by remember { mutableStateOf<PlayRequest?>(null) }

    val prefs = LocalContext.current.getSharedPreferences("tv_display", 0)
    var reduced by remember { mutableStateOf(prefs.getBoolean("reduce_motion", false)) }
    val duration = if (reduced) 0 else 240
    val play: (PlayRequest) -> Unit = { request ->
        playing = request
        // One player at a time: drop any older player entry (and its ExoPlayer) first
        nav.navigate("player") {
            popUpTo("player") { inclusive = true }
            launchSingleTop = true
        }
    }

    CompositionLocalProvider(LocalReducedMotion provides reduced) {
        NavHost(
            navController = nav, startDestination = "main",
            enterTransition = { fadeIn(tween(duration)) },
            exitTransition = { fadeOut(tween(duration)) },
        ) {
            composable("main") {
                var tab by rememberSaveable { mutableStateOf(Tab.HOME) }
                val states = rememberSaveableStateHolder()
                val tabs = remember { Tab.entries.associateWith { FocusRequester() } }
                val page = remember(tab) { FocusRequester() }
                var last by remember(tab) { mutableStateOf<FocusRequester?>(null) }
                fun returnToPage() {
                    val target = last
                    if (target == null || runCatching { target.requestFocus(); true }.getOrDefault(false) == false) {
                        page.requestFocus()
                    }
                }
                var expanded by remember { mutableStateOf(false) }
                var showFireworks by rememberSaveable { mutableStateOf(true) }
                val openMenu = { tabs.getValue(tab).requestFocus(); Unit }
                BackHandler(expanded || tab != Tab.HOME) {
                    if (expanded) {
                        if (tab == Tab.HOME) returnToPage() else tab = Tab.HOME
                    } else openMenu()
                }

                Box(Modifier.fillMaxSize()) {
                    states.SaveableStateProvider(tab.name) {
                        var entered by remember(tab) { mutableStateOf(false) }
                        LaunchedEffect(tab) { entered = true }
                        val opacity by animateFloatAsState(if (entered) 1f else 0f, tween(duration))
                        // Right from the rail returns to the card used last (not the first chip/row).
                        // Home and Search track that themselves through `last`, so they keep a plain group: two
                        // restorers inside each other cancel, and then nothing has the focus.
                        Box(Modifier.fillMaxSize().padding(start = if (tab == Tab.HOME) 0.dp else 40.dp)
                            .graphicsLayer { alpha = opacity; translationX = (1f - opacity) * 22.dp.toPx() }
                            .focusRequester(page)
                            .then(if (tab == Tab.HOME || tab == Tab.SEARCH) Modifier else Modifier.focusRestorer())
                            .focusGroup()) {
                            when (tab) {
                                Tab.SEARCH -> SearchScreen(container.catalog, state.profile.id, openTitle, { p -> openRoute("person/${p.source.path}/${p.id}") }) { last = it }
                                Tab.HOME -> TvHome(container, openTitle, play, expanded, openMenu, { openRoute("provider/$it") }) { last = it }
                                Tab.MOVIES -> BrowseScreen(container.catalog, BrowseKind.MOVIES, openTitle)
                                Tab.SERIES -> BrowseScreen(container.catalog, BrowseKind.SERIES, openTitle)
                                Tab.ANIME -> BrowseScreen(container.catalog, BrowseKind.ANIME, openTitle)
                                Tab.MY_LIST -> MyListScreen(container.library, openTitle)
                                Tab.NOTIFICATIONS -> NotificationsScreen(container.people, onOpenTitle = openRef)
                                Tab.SETTINGS -> SettingsScreen(
                                    user = state.user,
                                    profile = state.profile,
                                    prefs = container.prefs,
                                    session = container.session,
                                    serverUrl = container.baseUrl.substringBefore('?'),
                                    appVersion = BuildConfig.VERSION_NAME,
                                    reducedMotion = reduced,
                                    onMotionChange = {
                                        reduced = it
                                        prefs.edit().putBoolean("reduce_motion", it).apply()
                                    },
                                    updateStatus = updateStatus,
                                    hasUpdateBadge = hasUpdateBadge,
                                    onCheckUpdates = { container.updater.checkNow() },
                                )
                            }
                        }
                    }
                    val reveal by animateFloatAsState(if (expanded) 1f else 0f,
                        tween(0), label = "menu reveal")
                    Box(Modifier.fillMaxSize().graphicsLayer { alpha = reveal }
                        .background(Brush.horizontalGradient(0f to Color.Black,
                            .22f to Color(0xFA08080A), .54f to Color(0x99000000), 1f to Color(0x50000000))))
                    Column(Modifier.fillMaxHeight().width(64.dp + 168.dp * reveal)
                        .background(Brush.horizontalGradient(listOf(Color(0xEE08080A), Color.Transparent)))
                        .onFocusChanged { expanded = it.hasFocus }
                        .focusProperties { enter = { tabs.getValue(tab) } }
                        .onPreviewKeyEvent {
                            if (it.key == Key.DirectionRight && it.type == KeyEventType.KeyDown) {
                                returnToPage()
                                true
                            } else false
                        }.focusGroup().padding(vertical = 14.dp)) {
                        var profileFocused by remember { mutableStateOf(false) }
                        Row(Modifier.fillMaxWidth().height(48.dp)
                            .onFocusChanged { profileFocused = it.isFocused }
                            .padding(horizontal = 10.dp).clip(RoundedCornerShape(24.dp))
                            .background(if (profileFocused) Color.White else Color.Transparent)
                            .clickable { container.session.showProfilePicker() },
                            verticalAlignment = Alignment.CenterVertically) {
                            Box(Modifier.width(44.dp), contentAlignment = Alignment.Center) {
                                RemoteImage(container.resolve(state.profile.avatar), state.profile.name,
                                    Modifier.size(30.dp).clip(CircleShape), ContentScale.Crop)
                            }
                            if (expanded) Column(Modifier.padding(start = 9.dp)) {
                                Text(state.profile.name, fontWeight = FontWeight.Bold, maxLines = 1,
                                    fontSize = 15.sp, color = if (profileFocused) Color.Black else Color.White)
                                Text("Switch profile", fontSize = 11.sp,
                                    color = if (profileFocused) Color.DarkGray else Color.LightGray)
                            }
                        }
                        Spacer(Modifier.weight(1f))
                        Tab.entries.forEach { item ->
                            if (item == Tab.NOTIFICATIONS) Spacer(Modifier.weight(1f))
                            var focused by remember { mutableStateOf(false) }
                            val focus by animateFloatAsState(if (focused) 1f else 0f,
                                tween(0), label = "menu focus")
                            val ink by animateColorAsState(when {
                                focused -> Color.Black
                                item == tab -> Color.White
                                else -> Color(0xFFBCBCC1)
                            }, tween(0))
                            Row(Modifier.padding(horizontal = 10.dp, vertical = 2.dp)
                                .fillMaxWidth().height(42.dp).focusRequester(tabs.getValue(item))
                                .onFocusChanged { focused = it.isFocused }
                                .clip(RoundedCornerShape(22.dp))
                                .background(Color.White.copy(alpha = focus))
                                .clickable { if (tab == item) returnToPage() else tab = item },
                                verticalAlignment = Alignment.CenterVertically) {
                                Box(Modifier.width(44.dp).fillMaxHeight(), contentAlignment = Alignment.Center) {
                                    Icon(item.icon, item.label, Modifier.size(22.dp).graphicsLayer {
                                        scaleX = 1f + focus * .09f; scaleY = scaleX
                                    }, tint = ink)
                                    if (tab == item && !focused) Box(Modifier.align(Alignment.BottomCenter)
                                        .width(21.dp).height(3.dp).background(CineColors.Accent))
                                    if (item == Tab.NOTIFICATIONS && unread > 0) Box(Modifier.align(Alignment.TopEnd)
                                        .padding(5.dp).size(7.dp).background(if (focused) Color.Black else CineColors.Accent, CircleShape))
                                    if (item == Tab.SETTINGS && hasUpdateBadge) Box(Modifier.align(Alignment.TopEnd)
                                        .padding(5.dp).size(7.dp).background(if (focused) Color.Black else CineColors.Accent, CircleShape))
                                }
                                Text(if (item == Tab.NOTIFICATIONS && unread > 0) "Notifications ($unread)" else item.label,
                                    color = ink, fontWeight = FontWeight.SemiBold, fontSize = 16.sp, maxLines = 1,
                                    modifier = Modifier.graphicsLayer { alpha = reveal; translationX = 12.dp.toPx() * (1f - reveal) })
                            }
                        }
                    }
                    if (showFireworks && tab == Tab.HOME) {
                        NewYearFireworksOverlay(reducedMotion = reduced, onFinished = { showFireworks = false })
                    }
                }
            }

            composable("provider/{index}") { entry ->
                val index = entry.arguments?.getString("index")?.toIntOrNull()
                val provider = index?.let { providers.getOrNull(it) }
                if (provider != null) ProviderPage(provider, container, openTitle)
                else LaunchedEffect(Unit) { nav.popBackStack() }
            }

            composable(
                "detail/{source}/{id}",
                arguments = listOf(navArgument("source") { type = NavType.StringType }, navArgument("id") { type = NavType.StringType }),
            ) { entry ->
                val source = TitleSource.fromPath(entry.arguments?.getString("source"))
                val id = entry.arguments?.getString("id")
                if (source == null || id == null) {
                    LaunchedEffect(Unit) { nav.popBackStack() }
                    return@composable
                }
                // Kari may be asleep on its free host: wake it while the page is read, as the website does
                LaunchedEffect(Unit) { container.kari.warmUp() }
                DetailScreen(
                    ref = TitleRef(source, id),
                    catalog = container.catalog,
                    library = container.library,
                    onOpen = openTitle,
                    onPerson = { p -> openRoute("person/${p.source.path}/${p.id}") },
                    onPlay = play,
                )
            }

            composable(
                "person/{source}/{id}",
                arguments = listOf(navArgument("source") { type = NavType.StringType }, navArgument("id") { type = NavType.StringType }),
            ) { entry ->
                val source = PersonSource.fromPath(entry.arguments?.getString("source"))
                val id = entry.arguments?.getString("id")
                if (source == null || id == null) {
                    LaunchedEffect(Unit) { nav.popBackStack() }
                    return@composable
                }
                PersonScreen(ref = PersonRef(source, id), people = container.people, onOpen = openTitle)
            }

            composable("player") {
                val req = playing
                if (req == null) {
                    LaunchedEffect(Unit) { nav.popBackStack() }
                    return@composable
                }
                PlayerScreen(
                    request = req,
                    deps = PlayerDeps(
                        api = container.api,
                        apiClient = container.apiClient,
                        progress = container.progress,
                        prefs = container.prefs,
                        profileId = state.profile.id,
                        kari = container.kari,
                    ),
                    onExit = { nav.popBackStack() },
                )
            }
        }
    }
}