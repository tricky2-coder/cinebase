package com.cinebase.feature.home

import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.withContext
import androidx.compose.foundation.background
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.padding
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.setValue
import androidx.compose.ui.Modifier
import androidx.compose.ui.unit.dp
import androidx.tv.material3.MaterialTheme
import androidx.tv.material3.Text
import com.cinebase.core.data.Loadable
import com.cinebase.core.data.LibraryRepository
import com.cinebase.core.model.CatalogItem
import com.cinebase.core.ui.CineColors
import com.cinebase.core.ui.CatalogGrid
import com.cinebase.core.ui.ErrorView
import com.cinebase.core.ui.LoadingView
import com.cinebase.core.ui.userMessage

/** The active profile's watchlist, reloaded on every visit. */
@Composable
fun MyListScreen(library: LibraryRepository, onOpen: (CatalogItem) -> Unit) {
    var state by remember { mutableStateOf<Loadable<List<CatalogItem>>>(Loadable.loading()) }
    var attempt by remember { mutableStateOf(0) }

    LaunchedEffect(attempt) {
        state = Loadable.loading(state.data)
        state = try { Loadable(data = withContext(Dispatchers.IO) { library.watchlist() }) } catch (e: Exception) { Loadable(data = state.data, error = e) }
    }

    Column(Modifier.fillMaxSize().background(CineColors.Background).padding(top = 16.dp)) {
        Text("My List", style = MaterialTheme.typography.headlineMedium, modifier = Modifier.padding(start = 48.dp, bottom = 8.dp))
        val items = state.data
        when {
            items == null && state.loading -> LoadingView()
            items == null -> ErrorView(state.error?.userMessage() ?: "Couldn't load your list.", onRetry = { attempt++ })
            items.isEmpty() -> Text(
                "Your list is empty. Add titles from their detail page to watch them later.",
                color = CineColors.Muted,
                modifier = Modifier.padding(48.dp),
            )
            else -> CatalogGrid(items, onOpen)
        }
    }
}
