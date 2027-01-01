package com.cinebase.mobile.browse

import androidx.compose.animation.Crossfade
import androidx.compose.animation.animateColorAsState
import androidx.compose.animation.core.animateFloatAsState
import androidx.compose.foundation.background
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.PaddingValues
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.defaultMinSize
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.layout.widthIn
import androidx.compose.foundation.clickable
import androidx.compose.foundation.lazy.grid.GridCells
import androidx.compose.foundation.lazy.grid.LazyVerticalGrid
import androidx.compose.foundation.lazy.grid.items
import androidx.compose.foundation.pager.HorizontalPager
import androidx.compose.foundation.pager.rememberPagerState
import androidx.compose.foundation.selection.selectable
import androidx.compose.foundation.selection.selectableGroup
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.rounded.CloudOff
import androidx.compose.material.icons.rounded.EventBusy
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.Text
import androidx.compose.material3.ripple
import androidx.compose.runtime.Composable
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableLongStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.rememberCoroutineScope
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.alpha
import androidx.compose.ui.draw.clip
import androidx.compose.ui.draw.clipToBounds
import androidx.compose.ui.draw.drawBehind
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.platform.LocalDensity
import androidx.compose.ui.semantics.Role
import androidx.compose.ui.semantics.clearAndSetSemantics
import androidx.compose.ui.semantics.contentDescription
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import androidx.lifecycle.ViewModel
import androidx.lifecycle.compose.LifecycleResumeEffect
import androidx.lifecycle.compose.collectAsStateWithLifecycle
import androidx.lifecycle.viewModelScope
import androidx.lifecycle.viewmodel.compose.viewModel
import com.cinebase.core.model.CatalogItem
import com.cinebase.core.network.CineApi
import com.cinebase.mobile.LocalApp
import com.cinebase.mobile.ui.Corners
import com.cinebase.mobile.ui.Ghost
import com.cinebase.mobile.ui.LocalBottomBar
import com.cinebase.mobile.ui.LocalCineTheme
import com.cinebase.mobile.ui.LocalSizes
import com.cinebase.mobile.ui.Message
import com.cinebase.mobile.ui.Motion
import com.cinebase.mobile.ui.PageBar
import com.cinebase.mobile.ui.Picture
import com.cinebase.mobile.ui.Pictures
import com.cinebase.mobile.ui.Tones
import com.cinebase.mobile.ui.friendly
import com.cinebase.mobile.ui.press
import com.cinebase.mobile.ui.rememberTouch
import kotlinx.coroutines.launch
import java.time.Instant
import java.time.LocalDate
import java.time.ZoneId
import java.time.format.DateTimeFormatter
import java.util.Date
import java.util.Locale

class ScheduleModel(api: CineApi) : ViewModel() { val week = Loader(viewModelScope) { api.animeSchedule() } }

/** This week’s anime episodes, day by day, at the phone’s time. */
@Composable
fun ScheduleScreen() {
    val app = LocalApp.current
    val model = viewModel { ScheduleModel(app.container.api) }
    val s by model.week.state.collectAsStateWithLifecycle()
    var now by remember { mutableLongStateOf(System.currentTimeMillis() / 1000) }
    LifecycleResumeEffect(model) { now = System.currentTimeMillis() / 1000; model.week.freshen(20); onPauseOrDispose { } }

    Column(Modifier.fillMaxSize()) {
        PageBar("Anime schedule")
        // The week comes up out of its grey shapes
        Crossfade(when { s.data != null -> 1; s.isEmptyAndFailed -> 2; else -> 0 }, animationSpec = Motion.normal(), label = "schedule") { phase ->
            val data = s.data
            if (phase == 1 && data != null) {
                val zone = ZoneId.systemDefault()
                val today = Instant.ofEpochSecond(now).atZone(zone).toLocalDate()
                val days = remember(data, today, zone) { weekOf(data, today, zone) }
                Refreshable(s.loading, { model.week.load { app.say(it.friendly()) } }) { Week(days, today, now) }
            } else if (phase == 2) Message("The schedule didn’t load", s.error?.friendly(), icon = Icons.Rounded.CloudOff, button = "Try again") { model.week.load() }
            else GhostWeek()
        }
    }
}

@Composable
private fun GhostWeek() {
    val margin = LocalSizes.current.margin
    Column(Modifier.fillMaxSize().clipToBounds()) {
        Row(Modifier.padding(horizontal = margin - 4.dp)) { repeat(7) { Ghost(Modifier.weight(1f).padding(horizontal = 2.dp).height(60.dp), RoundedCornerShape(Corners.Panel)) } }
        Column(Modifier.padding(start = margin, end = margin, top = 16.dp), Arrangement.spacedBy(16.dp)) {
            repeat(6) {
                Row(horizontalArrangement = Arrangement.spacedBy(14.dp), verticalAlignment = Alignment.CenterVertically) {
                    Ghost(Modifier.size(62.dp, 14.dp), RoundedCornerShape(5.dp))
                    Ghost(Modifier.padding(start = 14.dp).size(52.dp, 78.dp), RoundedCornerShape(Corners.Small))
                    Ghost(Modifier.size(150.dp, 14.dp), RoundedCornerShape(5.dp))
                }
            }
        }
    }
}

@Composable
private fun Week(days: List<AirDay>, today: LocalDate, now: Long) {
    val sizes = LocalSizes.current
    val scope = rememberCoroutineScope()
    val pager = rememberPagerState(initialPage = days.indexOfFirst { it.date == today }.coerceAtLeast(0)) { days.size }
    Column(Modifier.fillMaxSize()) {
        Row(Modifier.fillMaxWidth().padding(horizontal = sizes.margin - 4.dp).selectableGroup()) {
            days.forEachIndexed { i, d ->
                DayTab(d.date, d.date == today, i == pager.currentPage, Modifier.weight(1f)) { scope.launch { pager.animateScrollToPage(i) } }
            }
        }
        HorizontalPager(pager, Modifier.fillMaxSize(), key = { it }) { i ->
            val day = days[i]
            if (day.episodes.isEmpty()) Message("No episodes on this day", null, icon = Icons.Rounded.EventBusy)
            else LazyVerticalGrid(
                GridCells.Adaptive(300.dp), Modifier.fillMaxSize(),
                contentPadding = PaddingValues(start = sizes.margin - 8.dp, end = sizes.margin - 8.dp, top = 8.dp, bottom = LocalBottomBar.current + 16.dp),
            ) {
                items(day.episodes, key = { "${it.key}#${it.episodeText}" }) { Episode(it, isPast = day.date == today && (it.airingAt ?: 0.0) < now) }
            }
        }
    }
}

private val dayName = DateTimeFormatter.ofPattern("EEE", Locale.ENGLISH)
private val dayLong = DateTimeFormatter.ofPattern("EEEE d MMMM", Locale.ENGLISH)

@Composable
private fun DayTab(date: LocalDate, isToday: Boolean, on: Boolean, modifier: Modifier, onClick: () -> Unit) {
    val ink by animateColorAsState(if (on) Tones.OnMain else Color.White, Motion.quick(), label = "ink")
    val main = Tones.Main
    val fill = animateFloatAsState(if (on) 1f else 0f, Motion.quick(), label = "day")
    val touch = rememberTouch()
    Column(
        modifier.padding(horizontal = 2.dp).press(touch).clip(RoundedCornerShape(Corners.Panel)).drawBehind { drawRect(main, alpha = fill.value) }
            .selectable(on, touch, ripple(), role = Role.Tab, onClick = onClick).defaultMinSize(minHeight = 60.dp).padding(vertical = 6.dp)
            .clearAndSetSemantics { contentDescription = (if (isToday) "Today, " else "") + dayLong.format(date) },
        Arrangement.Center, Alignment.CenterHorizontally,
    ) {
        Text(dayName.format(date), style = MaterialTheme.typography.labelMedium, color = ink.copy(alpha = .7f), maxLines = 1, softWrap = false)
        Text("${date.dayOfMonth}", style = MaterialTheme.typography.titleMedium, color = ink, maxLines = 1)
        Box(Modifier.padding(top = 2.dp).size(5.dp).clip(CircleShape).background(if (!isToday) Color.Transparent else if (on) Tones.OnMain else LocalCineTheme.current.accent))
    }
}

@Composable
private fun Episode(item: CatalogItem, isPast: Boolean) {
    val app = LocalApp.current
    val context = LocalContext.current
    val time = remember(item.airingAt, context) { item.airingAt?.let { android.text.format.DateFormat.getTimeFormat(context).format(Date(it.toLong() * 1000)) } }
    Row(
        Modifier.fillMaxWidth().clip(RoundedCornerShape(Corners.Panel)).clickable { app.nav.title(item) }.padding(8.dp).alpha(if (isPast) .6f else 1f).semantics(mergeDescendants = true) { },
        horizontalArrangement = Arrangement.spacedBy(14.dp), verticalAlignment = Alignment.CenterVertically,
    ) {
        Text(time.orEmpty(), Modifier.widthIn(min = with(LocalDensity.current) { 14.sp.toDp() * 5.5f }), style = MaterialTheme.typography.titleSmall, color = Color.White, maxLines = 1, softWrap = false)
        Picture(Pictures.poster(item.posterUrl), null, Modifier.size(52.dp, 78.dp).clip(RoundedCornerShape(Corners.Small)))
        Column(Modifier.weight(1f), Arrangement.spacedBy(2.dp)) {
            Text(item.name, style = MaterialTheme.typography.titleSmall, color = Color.White, maxLines = 2, overflow = TextOverflow.Ellipsis)
            item.episode?.let { Text("Episode $it", style = MaterialTheme.typography.bodySmall, color = Tones.Muted) }
        }
    }
}
