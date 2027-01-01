package com.cinebase.mobile

import androidx.compose.animation.AnimatedVisibility
import androidx.compose.animation.core.tween
import androidx.compose.animation.fadeIn
import androidx.compose.animation.fadeOut
import androidx.compose.animation.slideInHorizontally
import androidx.compose.animation.slideInVertically
import androidx.compose.animation.slideOutHorizontally
import androidx.compose.animation.slideOutVertically
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.WindowInsets
import androidx.compose.foundation.layout.asPaddingValues
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.navigationBars
import androidx.compose.foundation.layout.navigationBarsPadding
import androidx.compose.foundation.layout.padding
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.outlined.Animation
import androidx.compose.material.icons.outlined.Home
import androidx.compose.material.icons.outlined.Movie
import androidx.compose.material.icons.outlined.Tv
import androidx.compose.material.icons.rounded.Animation
import androidx.compose.material.icons.rounded.Home
import androidx.compose.material.icons.rounded.Movie
import androidx.compose.material.icons.rounded.Search
import androidx.compose.material.icons.rounded.Tv
import androidx.compose.material3.Icon
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.NavigationBar
import androidx.compose.material3.NavigationBarItem
import androidx.compose.material3.NavigationBarItemDefaults
import androidx.compose.material3.SnackbarHost
import androidx.compose.material3.SnackbarHostState
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.CompositionLocalProvider
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.rememberCoroutineScope
import androidx.compose.runtime.rememberUpdatedState
import androidx.compose.runtime.saveable.rememberSaveable
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.graphics.vector.ImageVector
import androidx.compose.ui.unit.dp
import androidx.lifecycle.compose.collectAsStateWithLifecycle
import androidx.navigation.NavBackStackEntry
import androidx.navigation.compose.NavHost
import androidx.navigation.compose.composable
import androidx.navigation.compose.currentBackStackEntryAsState
import androidx.navigation.compose.rememberNavController
import com.cinebase.core.data.SessionState
import com.cinebase.core.model.PersonRef
import com.cinebase.core.model.PersonSource
import com.cinebase.core.model.TitleRef
import com.cinebase.core.model.TitleSource
import com.cinebase.mobile.account.AccountSheets
import com.cinebase.mobile.account.CalendarScreen
import com.cinebase.mobile.account.FollowingScreen
import com.cinebase.mobile.account.HistoryScreen
import com.cinebase.mobile.account.ListScreen
import com.cinebase.mobile.account.ListsScreen
import com.cinebase.mobile.account.MyListScreen
import com.cinebase.mobile.account.NotificationsScreen
import com.cinebase.mobile.account.SettingsScreen
import com.cinebase.mobile.browse.AnimeScreen
import com.cinebase.mobile.browse.BrowseScreen
import com.cinebase.mobile.browse.ScheduleScreen
import com.cinebase.mobile.browse.SearchScreen
import com.cinebase.mobile.home.HomeScreen
import com.cinebase.mobile.player.PlayerScreen
import com.cinebase.mobile.ui.Motion
import com.cinebase.mobile.title.PersonScreen
import com.cinebase.mobile.title.TitleScreen
import com.cinebase.mobile.ui.LocalBottomBar
import kotlinx.coroutines.flow.collectLatest

private enum class Tab(val route: String, val label: String, val icon: ImageVector, val chosen: ImageVector) {
    HOME(Routes.HOME, "Home", Icons.Outlined.Home, Icons.Rounded.Home),
    MOVIES(Routes.MOVIES, "Movies", Icons.Outlined.Movie, Icons.Rounded.Movie),
    SHOWS(Routes.SHOWS, "Shows", Icons.Outlined.Tv, Icons.Rounded.Tv),
    ANIME(Routes.ANIME, "Anime", Icons.Outlined.Animation, Icons.Rounded.Animation),
    SEARCH(Routes.SEARCH, "Search", Icons.Rounded.Search, Icons.Rounded.Search),
}

private val BAR = 80.dp

@Composable
fun MainScreen(container: MobileContainer, state: SessionState.Ready) {
    val controller = rememberNavController()
    val nav = remember(controller) { Navigator(controller) }
    val scope = rememberCoroutineScope()
    val app = remember(container, state, nav) { AppEnv(container, state, nav, SnackbarHostState(), scope) }
    val entry by controller.currentBackStackEntryAsState()
    val route = entry?.destination?.route
    val isTab = Tab.entries.any { it.route == route }
    val system = WindowInsets.navigationBars.asPaddingValues().calculateBottomPadding()
    val calm by container.mobile.calm.collectAsStateWithLifecycle()
    var showFireworks by rememberSaveable { mutableStateOf(true) }

    // A link that opened the app (cinebase://m/123) waits until somebody is signed in and has picked a profile
    val link by container.pendingLink.collectAsStateWithLifecycle()
    LaunchedEffect(link, route != null) {
        val l = link ?: return@LaunchedEffect
        if (route == null) return@LaunchedEffect
        container.pendingLink.value = null
        if (l.startsWith("/party/")) { com.cinebase.mobile.player.Party.join(app, l); return@LaunchedEffect }
        if (!nav.href(l)) app.say("The app has no page for that link.")
    }

    CompositionLocalProvider(LocalApp provides app, LocalBottomBar provides system + if (isTab) BAR else 0.dp) {
        Box(Modifier.fillMaxSize()) {
            NavHost(
                controller, startDestination = Routes.HOME, modifier = Modifier.fillMaxSize(),
                enterTransition = { if (toTab()) fadeIn(tween(160)) else slideInHorizontally(Motion.page()) { it / 6 } + fadeIn(Motion.normal()) },
                exitTransition = { if (toTab()) fadeOut(tween(120)) else slideOutHorizontally(Motion.page()) { -it / 14 } + fadeOut(tween(Motion.NORMAL, easing = Motion.Out)) },
                popEnterTransition = { if (toTab() && fromTab()) fadeIn(tween(160)) else slideInHorizontally(Motion.page()) { -it / 14 } + fadeIn(Motion.normal()) },
                popExitTransition = { if (toTab() && fromTab()) fadeOut(tween(120)) else slideOutHorizontally(tween(260, easing = Motion.Out)) { it / 6 } + fadeOut(tween(Motion.QUICK, easing = Motion.Out)) },
            ) {
                composable(Routes.HOME) { HomeScreen() }
                composable(Routes.MOVIES) { BrowseScreen(Catalogue.MOVIE, emptyMap(), null, isTab = true) }
                composable(Routes.SHOWS) { BrowseScreen(Catalogue.TV, emptyMap(), null, isTab = true) }
                composable(Routes.ANIME) { AnimeScreen() }
                composable(Routes.SEARCH) { SearchScreen() }

                composable(Routes.TITLE) { e -> Title(e, nav) { TitleScreen(it) } }
                composable(Routes.PLAY) { e -> Title(e, nav) { PlayerScreen(it, e.number("s"), e.number("e")) } }
                composable(Routes.BROWSE) { e ->
                    BrowseScreen(Catalogue.of(e.text("kind")), Place.query("?" + e.text("q").orEmpty()), e.text("title")?.ifBlank { null }, isTab = false)
                }
                composable(Routes.PERSON) { e ->
                    val source = PersonSource.fromPath(e.text("source"))
                    val id = e.text("id")
                    if (source != null && id != null) PersonScreen(PersonRef(source, id)) else LaunchedEffect(Unit) { nav.back() }
                }
                composable(Routes.LIST) { e -> ListScreen(e.text("id").orEmpty()) }
                composable(Routes.LISTS) { ListsScreen() }
                composable(Routes.MY_LIST) { MyListScreen() }
                composable(Routes.HISTORY) { HistoryScreen() }
                composable(Routes.CALENDAR) { CalendarScreen() }
                composable(Routes.SCHEDULE) { ScheduleScreen() }
                composable(Routes.NOTIFICATIONS) { NotificationsScreen() }
                composable(Routes.FOLLOWING) { FollowingScreen() }
                composable(Routes.SETTINGS) { SettingsScreen() }
            }

            AnimatedVisibility(isTab, Modifier.align(Alignment.BottomCenter), enter = slideInVertically { it } + fadeIn(), exit = slideOutVertically { it } + fadeOut()) {
                BottomBar(route, nav)
            }
            SnackbarHost(app.snackbar, Modifier.align(Alignment.BottomCenter).then(if (isTab) Modifier.padding(bottom = system + BAR) else Modifier.navigationBarsPadding()))
            AccountSheets()
            if (showFireworks && route == Routes.HOME) {
                NewYearFireworksOverlay(calm = calm, onFinished = { showFireworks = false })
            }
        }
    }
}

private fun androidx.compose.animation.AnimatedContentTransitionScope<NavBackStackEntry>.toTab() = Tab.entries.any { it.route == targetState.destination.route }
private fun androidx.compose.animation.AnimatedContentTransitionScope<NavBackStackEntry>.fromTab() = Tab.entries.any { it.route == initialState.destination.route }
private fun NavBackStackEntry.text(name: String) = arguments?.getString(name)
private fun NavBackStackEntry.number(name: String) = text(name)?.toIntOrNull()?.takeIf { it >= 0 }

@Composable
private fun Title(entry: NavBackStackEntry, nav: Navigator, page: @Composable (TitleRef) -> Unit) {
    val source = TitleSource.fromPath(entry.text("source"))
    val id = entry.text("id")
    if (source != null && id != null) page(TitleRef(source, id)) else LaunchedEffect(Unit) { nav.back() }
}

@Composable
private fun BottomBar(route: String?, nav: Navigator) {
    NavigationBar(containerColor = MaterialTheme.colorScheme.background.copy(alpha = .96f), tonalElevation = 0.dp) {
        Tab.entries.forEach { tab ->
            val on = tab.route == route
            NavigationBarItem(
                selected = on,
                onClick = { if (on) nav.controller.currentBackStackEntry?.savedStateHandle?.set(TO_TOP, System.nanoTime()) else nav.tab(tab.route) },
                icon = { Icon(if (on) tab.chosen else tab.icon, null) },
                label = { Text(tab.label, softWrap = false, overflow = androidx.compose.ui.text.style.TextOverflow.Visible, maxLines = 1) },
                colors = NavigationBarItemDefaults.colors(
                    selectedIconColor = Color.White, selectedTextColor = Color.White, indicatorColor = com.cinebase.mobile.ui.LocalCineTheme.current.fill,
                    unselectedIconColor = Color.White.copy(alpha = .6f), unselectedTextColor = Color.White.copy(alpha = .6f),
                ),
            )
        }
    }
}

/** Tapping the tab you are on scrolls its page to the top: a page watches this key of its saved state. See [ScrollToTop]. */
const val TO_TOP = "toTop"

@Composable
fun ScrollToTop(scroll: suspend () -> Unit) {
    val entry = androidx.lifecycle.compose.LocalLifecycleOwner.current as? NavBackStackEntry ?: return
    val go by rememberUpdatedState(scroll)
    // Not an effect keyed on the value: putting it back to 0 would stop the scrolling it just started
    LaunchedEffect(entry) {
        entry.savedStateHandle.getStateFlow(TO_TOP, 0L).collectLatest { at ->
            if (at != 0L) try { go() } finally { if (entry.savedStateHandle.get<Long>(TO_TOP) == at) entry.savedStateHandle[TO_TOP] = 0L }
        }
    }
}
