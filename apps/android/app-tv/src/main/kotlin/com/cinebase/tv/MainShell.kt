package com.cinebase.tv

import androidx.activity.compose.BackHandler
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.fillMaxHeight
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.filled.Favorite
import androidx.compose.material.icons.filled.Home
import androidx.compose.material.icons.automirrored.filled.List
import androidx.compose.material.icons.filled.PlayArrow
import androidx.compose.material.icons.filled.Search
import androidx.compose.material.icons.filled.Settings
import androidx.compose.material.icons.filled.Star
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
import androidx.tv.material3.DrawerValue
import androidx.tv.material3.Icon
import androidx.tv.material3.NavigationDrawer
import androidx.tv.material3.NavigationDrawerItem
import androidx.tv.material3.Text
import androidx.tv.material3.rememberDrawerState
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
import com.cinebase.feature.home.HomeScreen
import com.cinebase.feature.home.MyListScreen
import com.cinebase.feature.search.SearchScreen
import com.cinebase.feature.settings.SettingsScreen

/** Left navigation rail destinations (plan.md V1: Search, Home, Movies, Series, Anime, My List). */
private enum class Tab(val label: String, val icon: ImageVector) {
    SEARCH("Search", Icons.Default.Search),
    HOME("Home", Icons.Default.Home),
    MOVIES("Movies", Icons.Default.PlayArrow),
    SERIES("Series", Icons.AutoMirrored.Filled.List),
    ANIME("Anime", Icons.Default.Star),
    MY_LIST("My List", Icons.Default.Favorite),
    NOTIFICATIONS("Notifications", Icons.Default.Notifications),
    SETTINGS("Settings", Icons.Default.Settings),
}

@Composable
fun MainShell(container: AppContainer, state: SessionState.Ready) {
    val nav = rememberNavController()
    val openRef: (TitleRef) -> Unit = { ref -> nav.navigate("detail/${ref.source.path}/${ref.id}") }
    val openTitle: (CatalogItem) -> Unit = { item -> item.ref?.let(openRef) }
    val unread by container.people.unreadCount.collectAsStateWithLifecycle()

    // A Watch Next card on the home screen was opened: show that title (Resume is on its page)
    val deepLink by container.pendingDeepLink.collectAsStateWithLifecycle()
    LaunchedEffect(deepLink) {
        val ref = deepLink ?: return@LaunchedEffect
        container.pendingDeepLink.value = null
        openRef(ref)
    }
    // The title being played. Held here (not in the route) because a TitleDetail is too big for
    // navigation arguments; after process death the player route finds it empty and closes.
    var playing by remember { mutableStateOf<PlayRequest?>(null) }

    NavHost(navController = nav, startDestination = "main") {
        composable("main") {
            var tab by rememberSaveable { mutableStateOf(Tab.HOME) }
            // Back on any tab returns to Home first; Back on Home leaves the app
            BackHandler(enabled = tab != Tab.HOME) { tab = Tab.HOME }

            NavigationDrawer(
                drawerContent = { drawer ->
                    Column(
                        Modifier.fillMaxHeight().padding(12.dp),
                        verticalArrangement = Arrangement.spacedBy(4.dp, Alignment.CenterVertically),
                    ) {
                        // Active profile avatar at the top of the rail
                        Box(Modifier.padding(start = 8.dp, bottom = 16.dp)) {
                            RemoteImage(
                                container.resolve(state.profile.avatar),
                                state.profile.name,
                                Modifier.size(40.dp).clip(CircleShape),
                                ContentScale.Fit,
                            )
                        }
                        Tab.entries.forEach { t ->
                            NavigationDrawerItem(
                                selected = tab == t,
                                onClick = { tab = t },
                                leadingContent = { Icon(t.icon, contentDescription = null) },
                            ) {
                                Text(if (t == Tab.NOTIFICATIONS && unread > 0) "${t.label} ($unread)" else t.label)
                            }
                        }
                        if (drawer == DrawerValue.Open) {
                            Text(state.profile.name, modifier = Modifier.padding(start = 16.dp, top = 16.dp))
                        }
                    }
                },
                drawerState = rememberDrawerState(DrawerValue.Closed),
            ) {
                Box(Modifier.fillMaxSize()) {
                    when (tab) {
                        Tab.SEARCH -> SearchScreen(container.catalog, openTitle)
                        Tab.HOME -> HomeScreen(container.catalog, openTitle)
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
                            serverUrl = container.baseUrl,
                            appVersion = BuildConfig.VERSION_NAME,
                        )
                    }
                }
            }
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
            DetailScreen(
                ref = TitleRef(source, id),
                catalog = container.catalog,
                library = container.library,
                onOpen = openTitle,
                onPerson = { p -> nav.navigate("person/${p.source.path}/${p.id}") },
                onPlay = { req: PlayRequest ->
                    playing = req
                    nav.navigate("player") { launchSingleTop = true }
                },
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
                ),
                onExit = { nav.popBackStack() },
            )
        }
    }
}
