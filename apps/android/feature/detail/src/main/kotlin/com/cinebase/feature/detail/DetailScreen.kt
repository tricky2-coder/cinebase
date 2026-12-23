package com.cinebase.feature.detail

import androidx.compose.foundation.BorderStroke
import androidx.compose.foundation.background
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.PaddingValues
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.aspectRatio
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.layout.width
import androidx.compose.foundation.lazy.LazyColumn
import androidx.compose.foundation.lazy.LazyRow
import androidx.compose.foundation.lazy.items
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.getValue
import androidx.compose.runtime.remember
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.focus.FocusRequester
import androidx.compose.ui.focus.focusRequester
import androidx.compose.ui.focus.focusRestorer
import androidx.compose.ui.graphics.Brush
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.dp
import androidx.lifecycle.compose.collectAsStateWithLifecycle
import androidx.lifecycle.viewmodel.compose.viewModel
import androidx.tv.material3.Border
import androidx.tv.material3.Button
import androidx.tv.material3.Card
import androidx.tv.material3.CardDefaults
import androidx.tv.material3.FilterChip
import androidx.tv.material3.MaterialTheme
import androidx.tv.material3.OutlinedButton
import androidx.tv.material3.Text
import com.cinebase.core.data.CatalogRepository
import com.cinebase.core.data.LibraryRepository
import com.cinebase.core.model.CastMember
import com.cinebase.core.model.CatalogItem
import com.cinebase.core.model.CatalogRow
import com.cinebase.core.model.Episode
import com.cinebase.core.model.PersonRef
import com.cinebase.core.model.PersonSource
import com.cinebase.core.model.PlayRequest
import com.cinebase.core.presentation.DetailViewModel
import com.cinebase.core.model.TitleDetail
import com.cinebase.core.model.TitleRef
import com.cinebase.core.ui.CineColors
import com.cinebase.core.ui.ErrorView
import com.cinebase.core.ui.Images
import com.cinebase.core.ui.LoadingView
import com.cinebase.core.ui.PosterRow
import com.cinebase.core.ui.RemoteImage
import com.cinebase.core.ui.cardBorder
import com.cinebase.core.ui.cardScale
import com.cinebase.core.ui.userMessage

@Composable
fun DetailScreen(
    ref: TitleRef,
    catalog: CatalogRepository,
    library: LibraryRepository,
    onOpen: (CatalogItem) -> Unit,
    onPlay: (PlayRequest) -> Unit,
    onPerson: (PersonRef) -> Unit = {},
) {
    val vm = viewModel(key = "detail-${ref.key}") { DetailViewModel(catalog, library, ref) }
    val state by vm.detail.collectAsStateWithLifecycle()
    val season by vm.season.collectAsStateWithLifecycle()
    val episodes by vm.episodes.collectAsStateWithLifecycle()
    val progress by vm.progress.collectAsStateWithLifecycle()
    val inList by vm.inWatchlist.collectAsStateWithLifecycle()
    val message by vm.message.collectAsStateWithLifecycle()
    val playFocus = remember { FocusRequester() }
    // Back from the player: refresh the Resume button
    LaunchedEffect(Unit) { vm.onResume() }

    val d = state.data
    when {
        d == null && state.loading -> LoadingView()
        d == null -> ErrorView(state.error?.userMessage() ?: "Title not found.", onRetry = vm::load)
        else -> Box(Modifier.fillMaxSize().background(CineColors.Background)) {
            Box(Modifier.fillMaxWidth().height(480.dp)) {
                RemoteImage(Images.hero(d.item.backdropUrl ?: d.item.posterUrl), null, Modifier.fillMaxSize())
                Box(Modifier.fillMaxSize().background(Brush.verticalGradient(0.18f to Color.Transparent, 0.72f to Color(0xAC0B0B0E), 1f to CineColors.Background)))
                Box(Modifier.fillMaxSize().background(Brush.horizontalGradient(0f to Color(0xF20B0B0E), 0.48f to Color(0xC90B0B0E), 0.9f to Color.Transparent)))
            }
            val sections = androidx.compose.foundation.lazy.rememberLazyListState()
            LazyColumn(
                state = sections,
                contentPadding = PaddingValues(top = 64.dp, bottom = 48.dp),
                verticalArrangement = Arrangement.spacedBy(28.dp),
                modifier = Modifier.fillMaxSize(),
            ) {
                item(key = "header") {
                    Header(
                        d = d,
                        resumeLabel = progress?.let { p ->
                            val at = p.progressSeconds ?: 0.0
                            when {
                                at < 30 -> null
                                d.isSeries && p.episode != null ->
                                    if (d.item.anilistId != null) "Resume Ep ${p.episode}" else "Resume S${p.season ?: 1} E${p.episode}"
                                else -> "Resume ${formatTime(at)}"
                            }
                        },
                        inList = inList,
                        message = message,
                        playModifier = Modifier.focusRequester(playFocus),
                        onPlay = {
                            val p = progress
                            onPlay(PlayRequest(ref, d, p?.season ?: season ?: d.seasons?.firstOrNull()?.n, p?.episode ?: if (d.isSeries) 1 else null, p?.progressSeconds))
                        },
                        onToggleList = vm::toggleWatchlist,
                    )
                }
                val seasons = d.seasons
                if (!seasons.isNullOrEmpty()) {
                    item(key = "seasons") {
                        LazyRow(
                            contentPadding = PaddingValues(horizontal = 48.dp),
                            horizontalArrangement = Arrangement.spacedBy(8.dp),
                            modifier = Modifier.focusRestorer(),
                        ) {
                            items(seasons, key = { it.n }) { s ->
                                FilterChip(selected = s.n == season, onClick = { vm.selectSeason(s.n) }) { Text(s.name.ifBlank { "Season ${s.n}" }) }
                            }
                        }
                    }
                    item(key = "episodes") {
                        val eps = episodes.data
                        when {
                            eps == null && episodes.loading -> Text("Loading episodes…", color = CineColors.Muted, modifier = Modifier.padding(start = 48.dp))
                            eps == null && episodes.error != null -> Text(episodes.error!!.userMessage(), modifier = Modifier.padding(start = 48.dp))
                            eps != null -> LazyRow(
                                contentPadding = PaddingValues(horizontal = 48.dp, vertical = 8.dp),
                                horizontalArrangement = Arrangement.spacedBy(16.dp),
                                modifier = Modifier.focusRestorer(),
                            ) {
                                items(eps, key = { it.n }) { ep ->
                                    EpisodeCard(ep, watching = progress?.episode == ep.n && (d.item.anilistId != null || progress?.season == season)) {
                                        val resume = progress?.takeIf { it.episode == ep.n && (d.item.anilistId != null || it.season == season) }?.progressSeconds
                                        onPlay(PlayRequest(ref, d, season, ep.n, resume))
                                    }
                                }
                            }
                        }
                    }
                }
                if (d.cast.isNotEmpty()) {
                    item(key = "cast") { CastRow(d.castTitle ?: "Cast", d.cast, anime = d.isAnime, onPerson = onPerson) }
                }
                if (d.related.isNotEmpty()) {
                    item(key = "related") { PosterRow(CatalogRow("Related", items = d.related), onItemClick = onOpen) }
                }
                if (d.similar.isNotEmpty()) {
                    item(key = "similar") { PosterRow(CatalogRow("More like this", items = d.similar), onItemClick = onOpen) }
                }
            }
            LaunchedEffect(ref) {
                playFocus.requestFocus()
                // TV focus centering can push the heading past the top edge.
                androidx.compose.runtime.withFrameNanos { }
                sections.scrollToItem(0)
            }
        }
    }
}

@Composable
private fun Header(
    d: TitleDetail,
    resumeLabel: String?,
    inList: Boolean,
    message: String?,
    playModifier: Modifier,
    onPlay: () -> Unit,
    onToggleList: () -> Unit,
) {
    val i = d.item
    Column(Modifier.padding(horizontal = 48.dp).width(540.dp), verticalArrangement = Arrangement.spacedBy(12.dp)) {
        Text(i.title, fontWeight = androidx.compose.ui.text.font.FontWeight.Black, style = MaterialTheme.typography.displaySmall, maxLines = 2, overflow = TextOverflow.Ellipsis)
        val meta = listOfNotNull(
            i.releaseYear,
            i.type,
            i.genre,
            i.durationMin?.takeIf { it > 0 }?.let { if (d.isSeries) "${it}m / ep" else "${it / 60}h ${it % 60}m" },
            i.episodeCount?.takeIf { d.item.anilistId != null }?.let { "$it episodes" },
            i.rating?.let { "★ %.1f".format(it) },
        )
        if (meta.isNotEmpty()) Text(meta.joinToString(" · "), color = CineColors.OnBackground, style = MaterialTheme.typography.labelLarge)
        i.synopsis?.let { Text(it, maxLines = 3, overflow = TextOverflow.Ellipsis, style = MaterialTheme.typography.bodyLarge) }
        Row(horizontalArrangement = Arrangement.spacedBy(12.dp), verticalAlignment = Alignment.CenterVertically) {
            Button(onClick = onPlay, modifier = playModifier) { Text(resumeLabel ?: "▶  Play") }
            OutlinedButton(onClick = onToggleList) { Text(if (inList) "✓  My List" else "+  My List") }
            message?.let { Text(it, color = CineColors.Muted) }
        }
    }
}

@Composable
private fun EpisodeCard(ep: Episode, watching: Boolean, onClick: () -> Unit) {
    Column(Modifier.width(260.dp), verticalArrangement = Arrangement.spacedBy(6.dp)) {
        Card(
            onClick = onClick,
            modifier = Modifier.fillMaxWidth().aspectRatio(16f / 9f),
            shape = CardDefaults.shape(RoundedCornerShape(8.dp)),
            scale = cardScale(),
            border = if (watching) CardDefaults.border(
                border = Border(BorderStroke(2.dp, CineColors.Accent), shape = RoundedCornerShape(8.dp)),
                focusedBorder = Border(BorderStroke(2.dp, CineColors.Focus), shape = RoundedCornerShape(8.dp)),
            ) else cardBorder(),
        ) {
            Box(Modifier.fillMaxSize().background(CineColors.SurfaceRaised)) {
                val still = Images.still(ep.still)
                if (still != null) RemoteImage(still, null, Modifier.fillMaxSize())
                else Text("Episode ${ep.n}", modifier = Modifier.align(Alignment.Center))
                if (!ep.aired) {
                    Text(
                        "Upcoming",
                        style = MaterialTheme.typography.labelSmall,
                        modifier = Modifier.align(Alignment.TopStart).padding(6.dp).background(Color(0xCC000000), RoundedCornerShape(4.dp)).padding(horizontal = 6.dp, vertical = 2.dp),
                    )
                }
            }
        }
        Text("${ep.n}. ${ep.name}", maxLines = 1, overflow = TextOverflow.Ellipsis, style = MaterialTheme.typography.labelLarge)
        val sub = listOfNotNull(ep.runtime?.let { "${it}m" }, ep.airDate).joinToString(" · ")
        if (sub.isNotEmpty()) Text(sub, color = CineColors.Muted, style = MaterialTheme.typography.labelSmall)
    }
}

/** Cast strip; a card opens the person page (actor, or the voice actor for anime characters). */
@Composable
private fun CastRow(title: String, cast: List<CastMember>, anime: Boolean, onPerson: (PersonRef) -> Unit) {
    Column {
        Text(title, style = MaterialTheme.typography.titleMedium, modifier = Modifier.padding(start = 48.dp, bottom = 8.dp))
        LazyRow(
            contentPadding = PaddingValues(horizontal = 48.dp, vertical = 8.dp),
            horizontalArrangement = Arrangement.spacedBy(20.dp),
            modifier = Modifier.focusRestorer(),
        ) {
            items(cast, key = { "${it.id}:${it.name}:${it.character}" }) { c ->
                Column(Modifier.width(110.dp), horizontalAlignment = Alignment.CenterHorizontally) {
                    // TMDB cast -> the actor; anime characters -> their voice actor (vaId)
                    val person = if (anime) c.vaId?.let { PersonRef(PersonSource.ANIME, it) } else c.id?.let { PersonRef(PersonSource.TMDB, it) }
                    Card(
                        onClick = { person?.let(onPerson) },
                        modifier = Modifier.size(96.dp),
                        shape = CardDefaults.shape(CircleShape),
                        scale = cardScale(),
                        border = CardDefaults.border(focusedBorder = Border(BorderStroke(2.dp, CineColors.Focus), shape = CircleShape)),
                    ) {
                        Box(Modifier.fillMaxSize().clip(CircleShape).background(CineColors.SurfaceRaised)) {
                            val photo = Images.profile(c.photo)
                            if (photo != null) RemoteImage(photo, c.name, Modifier.fillMaxSize())
                            else Text(c.name.take(1), modifier = Modifier.align(Alignment.Center), style = MaterialTheme.typography.headlineSmall)
                        }
                    }
                    Text(c.name, maxLines = 1, overflow = TextOverflow.Ellipsis, style = MaterialTheme.typography.labelMedium, modifier = Modifier.padding(top = 6.dp))
                    c.character?.let { Text(it, maxLines = 1, overflow = TextOverflow.Ellipsis, style = MaterialTheme.typography.labelSmall, color = CineColors.Muted) }
                }
            }
        }
    }
}

private fun formatTime(seconds: Double): String {
    val s = seconds.toInt()
    val h = s / 3600
    val m = (s % 3600) / 60
    return if (h > 0) "%d:%02d:%02d".format(h, m, s % 60) else "%d:%02d".format(m, s % 60)
}
