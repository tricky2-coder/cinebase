package com.cinebase.feature.home

import androidx.compose.foundation.background
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.PaddingValues
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.width
import androidx.compose.foundation.lazy.LazyColumn
import androidx.compose.foundation.lazy.itemsIndexed
import androidx.compose.foundation.lazy.rememberLazyListState
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.getValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.graphics.Brush
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.dp
import androidx.lifecycle.compose.collectAsStateWithLifecycle
import androidx.lifecycle.viewmodel.compose.viewModel
import androidx.tv.material3.MaterialTheme
import androidx.tv.material3.Text
import com.cinebase.core.data.CatalogRepository
import com.cinebase.core.model.CatalogItem
import com.cinebase.core.ui.CineColors
import com.cinebase.core.ui.ErrorView
import com.cinebase.core.ui.Images
import com.cinebase.core.ui.LoadingView
import com.cinebase.core.ui.PosterRow
import com.cinebase.core.ui.RemoteImage
import com.cinebase.core.ui.userMessage

@Composable
fun HomeScreen(catalog: CatalogRepository, onOpen: (CatalogItem) -> Unit) {
    val vm = viewModel { HomeViewModel(catalog) }
    val home by vm.home.collectAsStateWithLifecycle()
    val personal by vm.personal.collectAsStateWithLifecycle()
    val hero by vm.hero.collectAsStateWithLifecycle()
    val listState = rememberLazyListState()

    LaunchedEffect(Unit) { vm.refreshPersonal() }

    val data = home.data
    when {
        data == null && home.loading -> LoadingView()
        data == null -> ErrorView(home.error?.userMessage() ?: "Nothing to show.", onRetry = vm::load)
        else -> Box(Modifier.fillMaxSize().background(CineColors.Background)) {
            HeroBackdrop(hero)
            val rows = (personal + data.rows).filter { it.items.isNotEmpty() }
            LazyColumn(
                state = listState,
                contentPadding = PaddingValues(top = 300.dp, bottom = 48.dp),
                verticalArrangement = Arrangement.spacedBy(16.dp),
                modifier = Modifier.fillMaxSize(),
            ) {
                itemsIndexed(rows, key = { i, r -> "${r.name}#$i" }) { _, row ->
                    PosterRow(
                        row = row,
                        onItemClick = { vm.onOpened(it); onOpen(it) },
                        onItemFocused = vm::onFocused,
                        restoreKey = vm.restoreKey,
                        onRestored = vm::onRestored,
                    )
                }
            }
            if (home.error != null && home.fromCache) {
                Text(
                    "Offline — showing saved rows",
                    color = CineColors.Muted,
                    style = MaterialTheme.typography.labelMedium,
                    modifier = Modifier.align(Alignment.TopEnd).padding(24.dp),
                )
            }
        }
    }
}

/** Top-of-screen backdrop + title for the focused card (debounced in the ViewModel). */
@Composable
private fun HeroBackdrop(item: CatalogItem?) {
    if (item == null) return
    Box(Modifier.fillMaxWidth().height(420.dp)) {
        RemoteImage(Images.hero(item.backdropUrl ?: item.posterUrl), null, Modifier.fillMaxSize())
        Box(
            Modifier.fillMaxSize().background(
                Brush.verticalGradient(0f to Color(0x33000000), 0.6f to Color(0xCC0B0B0E), 1f to CineColors.Background)
            )
        )
        Box(
            Modifier.fillMaxSize().background(
                Brush.horizontalGradient(0f to Color(0xE60B0B0E), 0.55f to Color.Transparent)
            )
        )
        Column(Modifier.padding(start = 48.dp, top = 48.dp).width(560.dp), verticalArrangement = Arrangement.spacedBy(8.dp)) {
            Text(item.title, style = MaterialTheme.typography.displaySmall, maxLines = 2, overflow = TextOverflow.Ellipsis)
            val meta = listOfNotNull(item.releaseYear, item.type, item.genre?.takeIf { it.isNotBlank() }, item.rating?.let { "★ %.1f".format(it) })
            if (meta.isNotEmpty()) Text(meta.joinToString(" · "), color = CineColors.Muted)
            item.synopsis?.let {
                Text(it, maxLines = 3, overflow = TextOverflow.Ellipsis, style = MaterialTheme.typography.bodyMedium)
            }
        }
    }
}
