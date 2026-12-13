package com.cinebase.mobile

import androidx.compose.foundation.background
import androidx.compose.foundation.clickable
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.PaddingValues
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.aspectRatio
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.layout.width
import androidx.compose.foundation.lazy.LazyColumn
import androidx.compose.foundation.lazy.LazyRow
import androidx.compose.foundation.lazy.items
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.automirrored.filled.ArrowBack
import androidx.compose.material3.Button
import androidx.compose.material3.FilterChip
import androidx.compose.material3.Icon
import androidx.compose.material3.IconButton
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.OutlinedButton
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.getValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.graphics.Brush
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.dp
import androidx.lifecycle.compose.collectAsStateWithLifecycle
import androidx.lifecycle.viewmodel.compose.viewModel
import com.cinebase.core.model.CatalogItem
import com.cinebase.core.model.CatalogRow
import com.cinebase.core.model.Episode
import com.cinebase.core.model.PlayRequest
import com.cinebase.core.model.TitleRef
import com.cinebase.core.presentation.DetailViewModel
import com.cinebase.mobile.ui.ErrorBox
import com.cinebase.mobile.ui.Loading
import com.cinebase.mobile.ui.MobileColors
import com.cinebase.mobile.ui.NetImage
import com.cinebase.mobile.ui.PhoneImages
import com.cinebase.mobile.ui.PosterRow
import com.cinebase.mobile.ui.friendly

/** Title page. Same ViewModel as the TV (seasons, resume point, website-compatible My List keys). */
@Composable
fun DetailScreen(
    ref: TitleRef,
    container: MobileContainer,
    onOpen: (CatalogItem) -> Unit,
    onBack: () -> Unit,
    onPlay: (PlayRequest) -> Unit,
) {
    val vm = viewModel(key = "detail-${ref.key}") { DetailViewModel(container.catalog, container.library, ref) }
    val state by vm.detail.collectAsStateWithLifecycle()
    val season by vm.season.collectAsStateWithLifecycle()
    val episodes by vm.episodes.collectAsStateWithLifecycle()
    val progress by vm.progress.collectAsStateWithLifecycle()
    val inList by vm.inWatchlist.collectAsStateWithLifecycle()
    val message by vm.message.collectAsStateWithLifecycle()
    // Back from the player: refresh the Resume button
    LaunchedEffect(Unit) { vm.onResume() }

    val d = state.data
    when {
        d == null && state.loading -> Loading()
        d == null -> ErrorBox(state.error?.friendly() ?: "Title not found.", onRetry = vm::load)
        else -> LazyColumn(Modifier.fillMaxSize(), contentPadding = PaddingValues(bottom = 24.dp), verticalArrangement = Arrangement.spacedBy(16.dp)) {
            item(key = "hero") {
                Box(Modifier.fillMaxWidth().aspectRatio(16f / 9f)) {
                    NetImage(PhoneImages.backdrop(d.item.backdropUrl ?: d.item.posterUrl), null, Modifier.fillMaxSize())
                    Box(Modifier.fillMaxSize().background(Brush.verticalGradient(0.5f to Color.Transparent, 1f to MobileColors.Background)))
                    IconButton(onClick = onBack, modifier = Modifier.padding(4.dp).background(Color(0x66000000), CircleShape)) {
                        Icon(Icons.AutoMirrored.Filled.ArrowBack, contentDescription = "Back", tint = Color.White)
                    }
                }
            }
            item(key = "info") {
                Column(Modifier.padding(horizontal = 16.dp), verticalArrangement = Arrangement.spacedBy(8.dp)) {
                    Text(d.item.title, style = MaterialTheme.typography.headlineSmall)
                    val meta = listOfNotNull(d.item.releaseYear, d.item.type, d.item.genre, d.item.rating?.let { "★ %.1f".format(it) })
                    if (meta.isNotEmpty()) Text(meta.joinToString(" · "), color = MobileColors.Muted)
                    val resumeLabel = progress?.let { p ->
                        val at = p.progressSeconds ?: 0.0
                        when {
                            at < 30 -> null
                            d.isSeries && p.episode != null -> if (d.isAnime) "Resume Ep ${p.episode}" else "Resume S${p.season ?: 1} E${p.episode}"
                            else -> "Resume"
                        }
                    }
                    Row(horizontalArrangement = Arrangement.spacedBy(10.dp), verticalAlignment = Alignment.CenterVertically) {
                        Button(onClick = {
                            val p = progress
                            onPlay(PlayRequest(ref, d, p?.season ?: season ?: d.seasons?.firstOrNull()?.n, p?.episode ?: if (d.isSeries) 1 else null, p?.progressSeconds))
                        }) { Text(resumeLabel ?: "▶  Play") }
                        OutlinedButton(onClick = vm::toggleWatchlist) { Text(if (inList) "✓ My List" else "+ My List") }
                    }
                    message?.let { Text(it, color = MobileColors.Muted, style = MaterialTheme.typography.bodySmall) }
                    d.item.synopsis?.let { Text(it, style = MaterialTheme.typography.bodyMedium) }
                }
            }
            val seasons = d.seasons
            if (!seasons.isNullOrEmpty()) {
                item(key = "seasons") {
                    LazyRow(contentPadding = PaddingValues(horizontal = 16.dp), horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                        items(seasons, key = { it.n }) { s ->
                            FilterChip(selected = s.n == season, onClick = { vm.selectSeason(s.n) }, label = { Text(s.name.ifBlank { "Season ${s.n}" }) })
                        }
                    }
                }
                val eps = episodes.data
                when {
                    eps == null && episodes.loading -> item(key = "eps-loading") { Text("Loading episodes…", color = MobileColors.Muted, modifier = Modifier.padding(horizontal = 16.dp)) }
                    eps == null && episodes.error != null -> item(key = "eps-error") { Text(episodes.error!!.friendly(), modifier = Modifier.padding(horizontal = 16.dp)) }
                    eps != null -> items(eps, key = { "ep-${it.n}" }) { ep ->
                        val watching = progress?.episode == ep.n && (d.isAnime || progress?.season == season)
                        EpisodeRow(ep, watching) {
                            val resume = progress?.takeIf { it.episode == ep.n && (d.isAnime || it.season == season) }?.progressSeconds
                            onPlay(PlayRequest(ref, d, season, ep.n, resume))
                        }
                    }
                }
            }
            if (d.cast.isNotEmpty()) {
                item(key = "cast") {
                    Column {
                        Text(d.castTitle ?: "Cast", style = MaterialTheme.typography.titleMedium, modifier = Modifier.padding(start = 16.dp, bottom = 8.dp))
                        LazyRow(contentPadding = PaddingValues(horizontal = 16.dp), horizontalArrangement = Arrangement.spacedBy(12.dp)) {
                            items(d.cast, key = { "${it.id}:${it.name}:${it.character}" }) { c ->
                                Column(Modifier.width(76.dp), horizontalAlignment = Alignment.CenterHorizontally) {
                                    Box(Modifier.size(64.dp).clip(CircleShape).background(MobileColors.SurfaceRaised)) {
                                        PhoneImages.profile(c.photo)?.let { NetImage(it, c.name, Modifier.fillMaxSize()) }
                                    }
                                    Text(c.name, style = MaterialTheme.typography.labelSmall, maxLines = 2, overflow = TextOverflow.Ellipsis)
                                }
                            }
                        }
                    }
                }
            }
            if (d.related.isNotEmpty()) item(key = "related") { PosterRow(CatalogRow("Related", items = d.related), onOpen) }
            if (d.similar.isNotEmpty()) item(key = "similar") { PosterRow(CatalogRow("More like this", items = d.similar), onOpen) }
        }
    }
}

@Composable
private fun EpisodeRow(ep: Episode, watching: Boolean, onClick: () -> Unit) {
    Row(
        Modifier.fillMaxWidth().clickable(onClick = onClick).padding(horizontal = 16.dp, vertical = 6.dp),
        horizontalArrangement = Arrangement.spacedBy(12.dp),
        verticalAlignment = Alignment.CenterVertically,
    ) {
        Box(Modifier.width(128.dp).aspectRatio(16f / 9f).clip(RoundedCornerShape(6.dp)).background(MobileColors.SurfaceRaised)) {
            PhoneImages.still(ep.still)?.let { NetImage(it, null, Modifier.fillMaxSize()) }
        }
        Column(Modifier.weight(1f)) {
            Text("${ep.n}. ${ep.name}", style = MaterialTheme.typography.bodyMedium, maxLines = 2, overflow = TextOverflow.Ellipsis,
                color = if (watching) MobileColors.Accent else MaterialTheme.colorScheme.onBackground)
            val sub = listOfNotNull(ep.runtime?.let { "${it}m" }, ep.airDate, if (!ep.aired) "Upcoming" else null).joinToString(" · ")
            if (sub.isNotEmpty()) Text(sub, color = MobileColors.Muted, style = MaterialTheme.typography.labelSmall)
        }
    }
}
