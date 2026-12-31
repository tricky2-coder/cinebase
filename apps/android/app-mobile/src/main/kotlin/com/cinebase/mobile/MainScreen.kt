package com.cinebase.mobile

import androidx.compose.foundation.layout.PaddingValues
import androidx.compose.foundation.layout.padding
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.filled.Favorite
import androidx.compose.material.icons.filled.Home
import androidx.compose.material.icons.filled.Search
import androidx.compose.material.icons.filled.Settings
import androidx.compose.material3.Icon
import androidx.compose.material3.NavigationBar
import androidx.compose.material3.NavigationBarItem
import androidx.compose.material3.Scaffold
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.setValue
import androidx.compose.ui.Modifier
import androidx.compose.ui.graphics.vector.ImageVector
import androidx.navigation.NavGraph.Companion.findStartDestination
import androidx.navigation.NavType
import androidx.navigation.compose.NavHost
import androidx.navigation.compose.composable
import androidx.navigation.compose.currentBackStackEntryAsState
import androidx.navigation.compose.rememberNavController
import androidx.navigation.navArgument
import com.cinebase.core.data.SessionState
import com.cinebase.core.model.CatalogItem
import com.cinebase.core.model.PlayRequest
import com.cinebase.core.model.TitleRef
import com.cinebase.core.model.TitleSource
import com.cinebase.core.presentation.PlayerDeps

private enum class TopTab(val route: String, val label: String, val icon: ImageVector) {
    HOME("home", "Home", Icons.Default.Home),
    SEARCH("search", "Search", Icons.Default.Search),
    MY_LIST("mylist", "My List", Icons.Default.Favorite),
    SETTINGS("settings", "Settings", Icons.Default.Settings),
}

@Composable
fun MainScreen(container: MobileContainer, state: SessionState.Ready) {
    val nav = rememberNavController()
    val backStack by nav.currentBackStackEntryAsState()
    val route = backStack?.destination?.route
    // The title being played (too big for a navigation argument); the player route closes if it's gone
    var playing by remember { mutableStateOf<PlayRequest?>(null) }

    val openRef: (TitleRef) -> Unit = { ref -> nav.navigate("detail/${ref.source.path}/${ref.id}") }
    val openTitle: (CatalogItem) -> Unit = { item -> item.ref?.let(openRef) }
    val inPlayer = route == "player"

    Scaffold(
        bottomBar = {
            if (!inPlayer && TopTab.entries.any { it.route == route }) {
                NavigationBar {
                    TopTab.entries.forEach { tab ->
                        NavigationBarItem(
                            selected = route == tab.route,
                            onClick = {
                                nav.navigate(tab.route) {
                                    popUpTo(nav.graph.findStartDestination().id) { saveState = true }
                                    launchSingleTop = true
                                    restoreState = true
                                }
                            },
                            icon = { Icon(tab.icon, contentDescription = null) },
                            label = { Text(tab.label) },
                        )
                    }
                }
            }
        },
    ) { inner ->
        // The player draws edge to edge; every other screen respects the bars
        val pad = if (inPlayer) PaddingValues() else inner
        NavHost(navController = nav, startDestination = TopTab.HOME.route, modifier = Modifier.padding(pad)) {
            composable(TopTab.HOME.route) { HomeScreen(container, openTitle) }
            composable(TopTab.SEARCH.route) { SearchScreen(container, openTitle) }
            composable(TopTab.MY_LIST.route) { MyListScreen(container, openTitle) }
            composable(TopTab.SETTINGS.route) { SettingsScreen(container, state) }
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
                    container = container,
                    onOpen = openTitle,
                    onBack = { nav.popBackStack() },
                    onPlay = { req ->
                        playing = req
                        nav.navigate("player") { launchSingleTop = true }
                    },
                )
            }
            composable("player") {
                val req = playing
                if (req == null) {
                    LaunchedEffect(Unit) { nav.popBackStack() }
                    return@composable
                }
                PhonePlayerScreen(
                    request = req,
                    deps = PlayerDeps(container.api, container.apiClient, container.progress, container.prefs, state.profile.id, kari = container.kari),
                    onExit = { nav.popBackStack() },
                )
            }
        }
    }
}
