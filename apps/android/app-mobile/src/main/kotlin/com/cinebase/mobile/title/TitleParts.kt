package com.cinebase.mobile.title

import android.text.format.DateFormat
import androidx.compose.foundation.background
import androidx.compose.foundation.clickable
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.ExperimentalLayoutApi
import androidx.compose.foundation.layout.FlowRow
import androidx.compose.foundation.layout.PaddingValues
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.aspectRatio
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.heightIn
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.layout.width
import androidx.compose.foundation.layout.widthIn
import androidx.compose.foundation.lazy.LazyColumn
import androidx.compose.foundation.lazy.LazyListScope
import androidx.compose.foundation.lazy.LazyRow
import androidx.compose.foundation.lazy.items
import androidx.compose.foundation.lazy.itemsIndexed
import androidx.compose.foundation.lazy.rememberLazyListState
import androidx.compose.foundation.selection.selectable
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.rounded.Check
import androidx.compose.material.icons.rounded.ExpandMore
import androidx.compose.material.icons.rounded.PlayArrow
import androidx.compose.material.icons.rounded.Schedule
import androidx.compose.material.icons.rounded.SwapVert
import androidx.compose.material3.CircularProgressIndicator
import androidx.compose.material3.Icon
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.ModalBottomSheet
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.saveable.rememberSaveable
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.alpha
import androidx.compose.ui.draw.clip
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.semantics.heading
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.style.TextAlign
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.dp
import com.cinebase.core.model.CastMember
import com.cinebase.core.model.Episode
import com.cinebase.core.model.TitleRef
import com.cinebase.mobile.LocalApp
import com.cinebase.mobile.Place
import com.cinebase.mobile.ui.LocalCineTheme
import com.cinebase.mobile.ui.LocalSizes
import com.cinebase.mobile.ui.Pick
import com.cinebase.mobile.ui.Picture
import com.cinebase.mobile.ui.Pictures
import com.cinebase.mobile.ui.ProgressLine
import com.cinebase.mobile.ui.RowHeader
import com.cinebase.mobile.ui.SideButton
import com.cinebase.mobile.ui.Tones
import com.cinebase.mobile.ui.friendly
import java.util.Date

private val READABLE = 860.dp

// ---------------------------------------------------------------- EPISODES

internal fun LazyListScope.episodes(ref: TitleRef, model: TitleModel, page: TitlePage, onSeasons: () -> Unit) {
    val load = model.episodes
    item("season", "season") { EpisodesHead(model, page, onSeasons) }
    val all = load.data
    when {
        !all.isNullOrEmpty() -> {
            val season = model.season
            items(if (model.newestFirst) all.asReversed() else all, key = { "e$season-${it.n}" }, contentType = { "episode" }) { e ->
                val app = LocalApp.current
                val now = isCurrent(page, model.progress, season, e.n)
                EpisodeRow(e, page.item.backdropUrl ?: page.item.posterUrl, now, if (now) model.progress?.fraction else null) { app.nav.play(ref, season, e.n) }
            }
        }
        load.error != null -> item("episodesFailed") {
            Hint(load.error!!.friendly()) { SideButton("Try again", model::retryEpisodes) }
        }
        all != null -> item("noEpisodes") { Hint("There is no episode list for this season yet.") }
        // As tall as the screen: with less below the season’s name the page would jump up when another season is picked
        else -> item("episodesLoading") { Box(Modifier.fillParentMaxHeight().fillMaxWidth().padding(top = 72.dp), Alignment.TopCenter) { CircularProgressIndicator(color = Color.White, strokeWidth = 3.dp) } }
    }
}

@Composable
private fun Hint(text: String, more: @Composable () -> Unit = {}) {
    Column(Modifier.fillMaxWidth().padding(32.dp), Arrangement.spacedBy(14.dp), Alignment.CenterHorizontally) {
        Text(text, style = MaterialTheme.typography.bodyMedium, color = Tones.Muted, textAlign = TextAlign.Center)
        more()
    }
}

@Composable
private fun EpisodesHead(model: TitleModel, page: TitlePage, onSeasons: () -> Unit) {
    val margin = LocalSizes.current.margin
    val season = page.seasonList.firstOrNull { it.n == model.season } ?: page.seasonList.first()
    val name = seasonName(page, season)
    Row(Modifier.widthIn(max = READABLE).fillMaxWidth().padding(horizontal = margin - 8.dp, vertical = 6.dp), verticalAlignment = Alignment.CenterVertically) {
        Box(Modifier.weight(1f)) {
            Row(
                Modifier.clip(RoundedCornerShape(8.dp)).then(if (page.seasonList.size > 1) Modifier.clickable(onClickLabel = "Choose a season", onClick = onSeasons) else Modifier)
                    .heightIn(min = 48.dp).padding(horizontal = 8.dp),
                verticalAlignment = Alignment.CenterVertically,
            ) {
                Text(name, Modifier.weight(1f, fill = false).semantics { heading() }, style = MaterialTheme.typography.titleMedium, color = Color.White, maxLines = 2, overflow = TextOverflow.Ellipsis)
                if (page.seasonList.size > 1) Icon(Icons.Rounded.ExpandMore, null, tint = Color.White, modifier = Modifier.padding(start = 4.dp).size(24.dp))
            }
        }
        Row(
            Modifier.clip(RoundedCornerShape(8.dp)).clickable(onClickLabel = "Turn the order around") { model.newestFirst = !model.newestFirst }.heightIn(min = 48.dp).padding(horizontal = 8.dp),
            Arrangement.spacedBy(4.dp), Alignment.CenterVertically,
        ) {
            Icon(Icons.Rounded.SwapVert, null, tint = Tones.Muted, modifier = Modifier.size(20.dp))
            Text(if (model.newestFirst) "Newest" else "Oldest", style = MaterialTheme.typography.titleSmall, color = Tones.Muted, maxLines = 1)
        }
    }
}

@Composable
private fun EpisodeRow(e: Episode, art: String?, now: Boolean, part: Float?, onPlay: () -> Unit) {
    val sizes = LocalSizes.current
    val theme = LocalCineTheme.current
    val facts = remember(e) { episodeFacts(e) }
    Column(Modifier.widthIn(max = READABLE).fillMaxWidth().padding(bottom = 10.dp).then(if (e.aired) Modifier else Modifier.alpha(.5f))) {
        Row(
            Modifier.fillMaxWidth().clickable(enabled = e.aired, onClickLabel = "Play", onClick = onPlay).padding(horizontal = sizes.margin, vertical = 6.dp),
            Arrangement.spacedBy(12.dp), Alignment.CenterVertically,
        ) {
            Box(Modifier.width(if (sizes.width < 360.dp) 112.dp else if (sizes.isWide) 176.dp else 132.dp).aspectRatio(16f / 9f).clip(RoundedCornerShape(sizes.radius)).background(theme.surface), Alignment.Center) {
                Picture(Pictures.still(e.still ?: art), null, Modifier.fillMaxSize(), ghost = false)
                Box(Modifier.size(34.dp).background(Color.Black.copy(alpha = .55f), CircleShape), Alignment.Center) {
                    Icon(if (e.aired) Icons.Rounded.PlayArrow else Icons.Rounded.Schedule, null, tint = Color.White, modifier = Modifier.size(22.dp))
                }
                if (part != null) ProgressLine(part, Modifier.align(Alignment.BottomCenter).padding(6.dp))
            }
            Column(Modifier.weight(1f), Arrangement.spacedBy(3.dp)) {
                Text(episodeTitle(e), style = MaterialTheme.typography.titleSmall, color = if (now) theme.accent else Color.White, maxLines = 3, overflow = TextOverflow.Ellipsis)
                if (facts.isNotEmpty()) Text(facts, style = MaterialTheme.typography.labelMedium, color = Tones.Muted)
            }
        }
        if (!e.overview.isNullOrBlank()) Overview(e.overview!!)
    }
}

@Composable
private fun Overview(text: String) {
    var open by rememberSaveable { mutableStateOf(false) }
    var long by remember { mutableStateOf(false) }
    Text(
        text,
        Modifier.fillMaxWidth().then(if (long || open) Modifier.clickable(onClickLabel = if (open) "Read less" else "Read more") { open = !open } else Modifier)
            .padding(horizontal = LocalSizes.current.margin, vertical = 4.dp),
        style = MaterialTheme.typography.bodySmall, color = Tones.Muted, maxLines = if (open) Int.MAX_VALUE else 2, overflow = TextOverflow.Ellipsis,
        onTextLayout = { if (!open && it.hasVisualOverflow != long) long = it.hasVisualOverflow },
    )
}

@Composable
internal fun SeasonSheet(page: TitlePage, season: Int?, onClose: () -> Unit, onPick: (Int) -> Unit) {
    val at = page.seasonList.indexOfFirst { it.n == season }.coerceAtLeast(0)
    ModalBottomSheet(onDismissRequest = onClose, containerColor = LocalCineTheme.current.surface) {
        LazyColumn(state = rememberLazyListState((at - 3).coerceAtLeast(0)), contentPadding = PaddingValues(bottom = 24.dp)) {
            itemsIndexed(page.seasonList, key = { _, s -> s.n }) { _, s ->
                val on = s.n == season
                Row(
                    Modifier.fillMaxWidth().selectable(on) { onPick(s.n) }.heightIn(min = 56.dp).padding(horizontal = 24.dp, vertical = 8.dp),
                    Arrangement.spacedBy(12.dp), Alignment.CenterVertically,
                ) {
                    Text(seasonName(page, s), Modifier.weight(1f), style = MaterialTheme.typography.titleMedium, color = if (on) Color.White else Tones.Muted)
                    if (!page.isAnime) s.episodes?.let { Text(count(it, "episode"), style = MaterialTheme.typography.bodySmall, color = Tones.Muted) }
                    if (on) Icon(Icons.Rounded.Check, null, tint = LocalCineTheme.current.accent)
                }
            }
        }
    }
}

// ---------------------------------------------------------------- PEOPLE, VIDEOS

@Composable
internal fun CastRow(title: String, people: List<CastMember>) {
    val app = LocalApp.current
    val sizes = LocalSizes.current
    Column(Modifier.padding(top = 10.dp)) {
        RowHeader(title)
        LazyRow(contentPadding = PaddingValues(horizontal = sizes.margin - 4.dp), horizontalArrangement = Arrangement.spacedBy(4.dp)) {
            itemsIndexed(people, key = { i, _ -> i }, contentType = { _, _ -> "face" }) { _, p ->
                // Actors have a TMDB id; a character's page is the one of its voice actor
                val id = p.id; val voice = p.vaId
                val open: (() -> Unit)? = if (id != null) ({ app.nav.person("tmdb", id) }) else if (voice != null) ({ app.nav.person("anime", voice) }) else null
                Face(p.name, p.character, p.photo, open)
            }
        }
    }
}

@Composable
internal fun Face(name: String, role: String?, photo: String?, onClick: (() -> Unit)?) {
    Column(
        Modifier.width(96.dp).clip(RoundedCornerShape(12.dp)).then(if (onClick != null) Modifier.clickable(onClick = onClick) else Modifier).padding(4.dp),
        Arrangement.spacedBy(2.dp), Alignment.CenterHorizontally,
    ) {
        Box(Modifier.padding(bottom = 4.dp).size(80.dp).clip(CircleShape).background(LocalCineTheme.current.surface), Alignment.Center) {
            if (photo.isNullOrBlank()) Text(initials(name), style = MaterialTheme.typography.titleLarge, color = Tones.Muted)
            else Picture(Pictures.face(photo), null, Modifier.fillMaxSize(), align = Alignment.TopCenter, ghost = false)
        }
        Text(name, style = MaterialTheme.typography.labelMedium, color = Color.White, textAlign = TextAlign.Center, maxLines = 2, overflow = TextOverflow.Ellipsis)
        if (!role.isNullOrBlank()) Text(role, style = MaterialTheme.typography.labelSmall, color = Tones.Muted, textAlign = TextAlign.Center, maxLines = 2, overflow = TextOverflow.Ellipsis)
    }
}

@Composable
internal fun VideosRow(videos: List<Video>) {
    val app = LocalApp.current
    val context = LocalContext.current
    val sizes = LocalSizes.current
    val w = sizes.wide * .92f
    Column(Modifier.padding(top = 10.dp)) {
        RowHeader("Trailers & clips")
        LazyRow(contentPadding = PaddingValues(horizontal = sizes.margin), horizontalArrangement = Arrangement.spacedBy(sizes.gap)) {
            itemsIndexed(videos, key = { i, _ -> i }, contentType = { _, _ -> "video" }) { _, v ->
                Column(Modifier.width(w).clip(RoundedCornerShape(sizes.radius)).clickable(onClickLabel = "Play on YouTube") { openVideo(context, v.key) { app.say(it) } }.padding(bottom = 6.dp)) {
                    Box(Modifier.fillMaxWidth().aspectRatio(16f / 9f).clip(RoundedCornerShape(sizes.radius)).background(LocalCineTheme.current.surface), Alignment.Center) {
                        Picture("https://i.ytimg.com/vi/${v.key}/mqdefault.jpg", null, Modifier.fillMaxSize(), ghost = false)
                        Box(Modifier.size(44.dp).background(Color.Black.copy(alpha = .55f), CircleShape), Alignment.Center) { Icon(Icons.Rounded.PlayArrow, null, tint = Color.White, modifier = Modifier.size(28.dp)) }
                    }
                    Text(v.name ?: "Trailer", Modifier.padding(top = 6.dp), style = MaterialTheme.typography.labelMedium, color = Color.White, maxLines = 2, overflow = TextOverflow.Ellipsis)
                    v.type?.let { Text(it, style = MaterialTheme.typography.labelSmall, color = Tones.Muted) }
                }
            }
        }
    }
}

// ---------------------------------------------------------------- DETAILS

@OptIn(ExperimentalLayoutApi::class)
@Composable
internal fun Details(page: TitlePage) {
    val app = LocalApp.current
    val context = LocalContext.current
    val sizes = LocalSizes.current
    val facts = remember(page) { details(page) { DateFormat.getTimeFormat(context).format(Date(System.currentTimeMillis() + it * 60_000L)) } }
    val genres = page.facts.genres.filter { !it.name.isNullOrBlank() }
    if (facts.isEmpty() && genres.isEmpty()) return
    Column(Modifier.padding(top = 10.dp)) {
        RowHeader("Details")
        Column(Modifier.padding(horizontal = sizes.margin).widthIn(max = READABLE), Arrangement.spacedBy(14.dp)) {
            if (genres.isNotEmpty()) FlowRow(horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                genres.forEach { g ->
                    if (Place.of(g.href) != null) Pick(g.name!!, false, { app.nav.href(g.href, g.name) })
                    else Box(Modifier.heightIn(min = 48.dp), Alignment.Center) { Text(g.name!!, Modifier.background(Tones.Fill, CircleShape).padding(horizontal = 14.dp, vertical = 8.dp), style = MaterialTheme.typography.titleSmall, color = Color.White) }
                }
            }
            facts.chunked(if (sizes.isWide) 4 else 2).forEach { row ->
                Row(horizontalArrangement = Arrangement.spacedBy(12.dp)) {
                    row.forEach { (k, v) ->
                        Column(Modifier.weight(1f).semantics(mergeDescendants = true) { }) {
                            Text(k, style = MaterialTheme.typography.labelMedium, color = Tones.Muted)
                            Text(v, style = MaterialTheme.typography.bodyMedium, fontWeight = FontWeight.Medium, color = Color.White)
                        }
                    }
                    repeat((if (sizes.isWide) 4 else 2) - row.size) { Box(Modifier.weight(1f)) }
                }
            }
        }
    }
}
