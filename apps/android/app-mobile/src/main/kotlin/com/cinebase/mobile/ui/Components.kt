package com.cinebase.mobile.ui

import androidx.compose.foundation.background
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.PaddingValues
import androidx.compose.foundation.layout.aspectRatio
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.width
import androidx.compose.foundation.lazy.LazyRow
import androidx.compose.foundation.lazy.grid.GridCells
import androidx.compose.foundation.lazy.grid.LazyVerticalGrid
import androidx.compose.foundation.lazy.grid.itemsIndexed
import androidx.compose.foundation.lazy.itemsIndexed
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.material3.Button
import androidx.compose.material3.Card
import androidx.compose.material3.CircularProgressIndicator
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.remember
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.layout.ContentScale
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.text.style.TextAlign
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.Dp
import androidx.compose.ui.unit.dp
import coil.compose.AsyncImage
import coil.request.ImageRequest
import com.cinebase.core.model.CatalogItem
import com.cinebase.core.model.CatalogRow

/** TMDB image sizes for phone cards (smaller than the TV's). */
object PhoneImages {
    private val TMDB_SIZE = Regex("(image\\.tmdb\\.org/t/p/)(w\\d+|original)/")
    fun poster(url: String?) = resize(url, "w342")
    fun backdrop(url: String?) = resize(url, "w780")
    fun still(url: String?) = resize(url, "w300")
    fun profile(url: String?) = resize(url, "w185")
    private fun resize(url: String?, size: String): String? =
        url?.takeIf { it.isNotBlank() }?.replace(TMDB_SIZE) { m -> "${m.groupValues[1]}$size/" }
}

@Composable
fun NetImage(url: String?, contentDescription: String?, modifier: Modifier = Modifier, contentScale: ContentScale = ContentScale.Crop) {
    val context = LocalContext.current
    val request = remember(url) { ImageRequest.Builder(context).data(url).crossfade(true).build() }
    AsyncImage(model = request, contentDescription = contentDescription, modifier = modifier, contentScale = contentScale)
}

@Composable
fun PosterCard(item: CatalogItem, onClick: () -> Unit, modifier: Modifier = Modifier, width: Dp = 112.dp) {
    Column(modifier.width(width)) {
        Card(onClick = onClick, shape = RoundedCornerShape(8.dp), modifier = Modifier.fillMaxWidth().aspectRatio(2f / 3f)) {
            Box(Modifier.fillMaxSize().background(MobileColors.SurfaceRaised)) {
                val poster = PhoneImages.poster(item.posterUrl)
                if (poster != null) NetImage(poster, item.title, Modifier.fillMaxSize())
                else Text(item.title, modifier = Modifier.align(Alignment.Center).padding(6.dp), style = MaterialTheme.typography.labelMedium, textAlign = TextAlign.Center, maxLines = 4)
                item.progressFraction?.let { p ->
                    Box(Modifier.align(Alignment.BottomStart).fillMaxWidth().height(3.dp).background(Color(0x66FFFFFF))) {
                        Box(Modifier.fillMaxWidth(p.coerceAtLeast(0.05f)).height(3.dp).background(MobileColors.Accent))
                    }
                }
            }
        }
        Text(item.title, style = MaterialTheme.typography.labelMedium, maxLines = 1, overflow = TextOverflow.Ellipsis, modifier = Modifier.padding(top = 4.dp))
        val meta = listOfNotNull(
            if (item.season != null && item.episode != null) (if (item.type == "Anime") "Ep ${item.episode}" else "S${item.season} E${item.episode}") else null,
            item.releaseYear,
        ).joinToString(" · ")
        if (meta.isNotEmpty()) Text(meta, style = MaterialTheme.typography.labelSmall, color = MobileColors.Muted, maxLines = 1)
    }
}

@Composable
fun PosterRow(row: CatalogRow, onOpen: (CatalogItem) -> Unit, modifier: Modifier = Modifier) {
    Column(modifier) {
        Text(row.name, style = MaterialTheme.typography.titleMedium, modifier = Modifier.padding(start = 16.dp, bottom = 8.dp))
        LazyRow(contentPadding = PaddingValues(horizontal = 16.dp), horizontalArrangement = Arrangement.spacedBy(10.dp)) {
            itemsIndexed(row.items, key = { i, it -> "${it.key}#$i" }) { _, item -> PosterCard(item, onClick = { onOpen(item) }) }
        }
    }
}

@Composable
fun PosterGrid(items: List<CatalogItem>, onOpen: (CatalogItem) -> Unit, modifier: Modifier = Modifier) {
    LazyVerticalGrid(
        columns = GridCells.Adaptive(108.dp),
        contentPadding = PaddingValues(16.dp),
        horizontalArrangement = Arrangement.spacedBy(10.dp),
        verticalArrangement = Arrangement.spacedBy(16.dp),
        modifier = modifier.fillMaxSize(),
    ) {
        itemsIndexed(items, key = { i, it -> "${it.key}#$i" }) { _, item -> PosterCard(item, onClick = { onOpen(item) }, width = Dp.Unspecified) }
    }
}

@Composable
fun Loading(modifier: Modifier = Modifier) {
    Box(modifier.fillMaxSize(), contentAlignment = Alignment.Center) { CircularProgressIndicator() }
}

@Composable
fun ErrorBox(message: String, onRetry: (() -> Unit)?, modifier: Modifier = Modifier) {
    Column(
        modifier.fillMaxSize().padding(32.dp),
        verticalArrangement = Arrangement.spacedBy(16.dp, Alignment.CenterVertically),
        horizontalAlignment = Alignment.CenterHorizontally,
    ) {
        Text(message, textAlign = TextAlign.Center)
        if (onRetry != null) Button(onClick = onRetry) { Text("Retry") }
    }
}

/** Human message for a failed call. */
fun Throwable.friendly(): String = when (this) {
    is java.net.UnknownHostException, is java.net.ConnectException -> "Can't reach the CineBase server. Check your connection."
    is java.net.SocketTimeoutException -> "The server took too long to answer. Try again."
    else -> if (message?.contains("upstream_unavailable") == true) "The catalogue is busy right now. Try again in a minute." else "Something went wrong. Try again."
}
