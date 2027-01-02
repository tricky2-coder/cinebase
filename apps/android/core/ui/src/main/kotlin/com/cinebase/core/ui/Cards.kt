package com.cinebase.core.ui

import androidx.compose.foundation.BorderStroke
import androidx.compose.foundation.lazy.grid.*
import androidx.compose.runtime.*
import androidx.compose.runtime.saveable.rememberSaveable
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
import androidx.compose.foundation.lazy.itemsIndexed
import androidx.compose.foundation.lazy.rememberLazyListState
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.remember
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.focus.FocusRequester
import androidx.compose.ui.focus.focusRequester
import androidx.compose.ui.focus.focusRestorer
import androidx.compose.ui.focus.onFocusChanged
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.layout.ContentScale
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.Dp
import androidx.compose.ui.unit.dp
import androidx.tv.material3.Border
import androidx.tv.material3.Card
import androidx.tv.material3.CardDefaults
import androidx.tv.material3.MaterialTheme
import androidx.tv.material3.Text
import coil.compose.AsyncImage
import coil.request.ImageRequest
import com.cinebase.core.model.CatalogItem
import com.cinebase.core.model.CatalogRow

/** Focus scale/border shared by every card: GPU-only (graphicsLayer) inside tv-material. */
private val CardShape = RoundedCornerShape(8.dp)

/** How much a focused card or tile grows, everywhere (Home rows, provider tiles, grids, cast). 1 with Reduce motion. */
const val CardFocusScale = 1.05f

@Composable
fun cardScale() = CardDefaults.scale(focusedScale = if (ReduceMotion.current) 1f else CardFocusScale)

@Composable
fun cardBorder() = CardDefaults.border(
    focusedBorder = Border(BorderStroke(2.dp, CineColors.Focus), shape = CardShape),
)

@Composable
fun RemoteImage(url: String?, contentDescription: String?, modifier: Modifier = Modifier, contentScale: ContentScale = ContentScale.Crop) {
    val context = LocalContext.current
    val request = remember(url) {
        ImageRequest.Builder(context).data(url).crossfade(false).build()
    }
    AsyncImage(model = request, contentDescription = contentDescription, modifier = modifier, contentScale = contentScale)
}

/** 2:3 poster with title fallback, rating badge and resume bar. */
@Composable
fun PosterCard(
    item: CatalogItem,
    onClick: () -> Unit,
    modifier: Modifier = Modifier,
    width: Dp = 150.dp,
    onFocused: () -> Unit = {},
    focusRequester: FocusRequester? = null,
) {
    Column(modifier = modifier.width(width)) {
        Card(
            onClick = onClick,
            modifier = Modifier
                .fillMaxWidth()
                .aspectRatio(2f / 3f)
                .then(if (focusRequester != null) Modifier.focusRequester(focusRequester) else Modifier)
                .onFocusChanged { if (it.isFocused) onFocused() },
            shape = CardDefaults.shape(CardShape),
            scale = cardScale(),
            border = cardBorder(),
        ) {
            Box(Modifier.fillMaxSize().background(CineColors.SurfaceRaised)) {
                val poster = Images.poster(item.posterUrl)
                if (poster != null) {
                    RemoteImage(poster, item.title, Modifier.fillMaxSize())
                } else {
                    Text(
                        item.title,
                        modifier = Modifier.align(Alignment.Center).padding(8.dp),
                        style = MaterialTheme.typography.titleSmall,
                        maxLines = 4,
                    )
                }
                item.rating?.let { r ->
                    Text(
                        "★ ${"%.1f".format(r)}",
                        style = MaterialTheme.typography.labelSmall,
                        modifier = Modifier
                            .align(Alignment.TopEnd)
                            .padding(6.dp)
                            .background(Color(0xB3000000), RoundedCornerShape(4.dp))
                            .padding(horizontal = 6.dp, vertical = 2.dp),
                    )
                }
                item.progressFraction?.let { p ->
                    Box(
                        Modifier.align(Alignment.BottomStart).fillMaxWidth().height(4.dp).background(Color(0x66FFFFFF))
                    ) {
                        Box(Modifier.fillMaxWidth(p.coerceAtLeast(0.05f)).height(4.dp).background(CineColors.Accent))
                    }
                }
            }
        }
        val meta = listOfNotNull(
            if (item.season != null && item.episode != null) {
                if (item.type == "Anime") "Ep ${item.episode}" else "S${item.season} E${item.episode}"
            } else null,
            item.releaseYear,
            item.type,
        ).joinToString(" · ")
        Text(
            item.title,
            style = MaterialTheme.typography.labelLarge,
            maxLines = 1,
            overflow = TextOverflow.Ellipsis,
            modifier = Modifier.padding(top = 11.dp),
        )
        if (meta.isNotEmpty()) {
            Text(meta, style = MaterialTheme.typography.labelSmall, color = CineColors.Muted, maxLines = 1)
        }
    }
}

/**
 * A titled horizontal row of posters.
 * - [focusRestorer] brings focus back to the last card used when the row is re-entered.
 * - [restoreKey]: after Back from a detail page, the card with this key requests focus once.
 */
@Composable
fun PosterRow(
    row: CatalogRow,
    onItemClick: (CatalogItem) -> Unit,
    modifier: Modifier = Modifier,
    onItemFocused: (CatalogItem) -> Unit = {},
    restoreKey: String? = null,
    onRestored: () -> Unit = {},
) {
    val listState = rememberLazyListState()
    Column(modifier) {
        Text(
            row.name,
            style = MaterialTheme.typography.titleMedium,
            modifier = Modifier.padding(start = 48.dp, bottom = 8.dp),
        )
        LazyRow(
            state = listState,
            contentPadding = PaddingValues(horizontal = 48.dp, vertical = 12.dp),
            horizontalArrangement = Arrangement.spacedBy(16.dp),
            modifier = Modifier.focusRestorer(),
        ) {
            itemsIndexed(row.items, key = { i, item -> "${item.key}#$i" }) { _, item ->
                val requester = remember { FocusRequester() }
                val shouldRestore = restoreKey != null && restoreKey == item.key
                if (shouldRestore) {
                    LaunchedEffect(restoreKey) {
                        runCatching { requester.requestFocus() }
                        onRestored()
                    }
                }
                PosterCard(
                    item = item,
                    onClick = { onItemClick(item) },
                    onFocused = { onItemFocused(item) },
                    focusRequester = requester,
                )
            }
        }
    }
}

val ReduceMotion = compositionLocalOf { false }

/**
 * Persist the selected card alongside the grid's saved viewport across detail navigation.
 * [footer] spans the full width under the last row (e.g. "couldn't load more" + Retry).
 */
@Composable
fun CatalogGrid(
    items: List<CatalogItem>,
    onOpen: (CatalogItem) -> Unit,
    modifier: Modifier = Modifier,
    gridState: LazyGridState = rememberLazyGridState(),
    contentPadding: PaddingValues = PaddingValues(horizontal = 48.dp, vertical = 22.dp),
    footer: (@Composable () -> Unit)? = null,
) {
    var selected by rememberSaveable { mutableStateOf<String?>(null) }
    val returning = remember { selected }
    LazyVerticalGrid(
        columns = GridCells.Adaptive(122.dp),
        state = gridState,
        contentPadding = contentPadding,
        horizontalArrangement = Arrangement.spacedBy(16.dp),
        verticalArrangement = Arrangement.spacedBy(22.dp),
        modifier = modifier.fillMaxSize().focusRestorer(),
    ) {
        itemsIndexed(items, key = { i, item -> "${item.key}#$i" }) { _, item ->
            val focus = remember { FocusRequester() }
            if (returning == item.key && selected == returning) {
                LaunchedEffect(item.key) {
                    // If the card isn't attached (any more), skip the restore rather than crash
                    runCatching { focus.requestFocus() }
                    selected = null
                }
            }
            PosterCard(item, onClick = { selected = item.key; onOpen(item) }, focusRequester = focus)
        }
        if (footer != null) {
            item(key = "footer", span = { GridItemSpan(maxLineSpan) }) { footer() }
        }
    }
}
