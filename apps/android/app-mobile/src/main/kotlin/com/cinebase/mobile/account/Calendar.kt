package com.cinebase.mobile.account

import androidx.compose.animation.core.*
import androidx.compose.foundation.*
import androidx.compose.foundation.layout.*
import androidx.compose.foundation.lazy.*
import androidx.compose.foundation.lazy.grid.*
import androidx.compose.foundation.shape.*
import androidx.compose.foundation.text.*
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.automirrored.rounded.*
import androidx.compose.material.icons.rounded.*
import androidx.compose.material3.*
import androidx.compose.runtime.*
import androidx.compose.runtime.saveable.*
import androidx.compose.ui.*
import androidx.compose.ui.draw.*
import androidx.compose.ui.graphics.*
import androidx.compose.ui.graphics.vector.ImageVector
import androidx.compose.ui.layout.*
import androidx.compose.ui.platform.*
import androidx.compose.ui.semantics.*
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.input.*
import androidx.compose.ui.text.style.*
import androidx.compose.ui.unit.*
import androidx.lifecycle.ViewModel
import androidx.lifecycle.compose.collectAsStateWithLifecycle
import androidx.lifecycle.viewModelScope
import androidx.lifecycle.viewmodel.compose.viewModel
import com.cinebase.core.data.*
import com.cinebase.core.model.*
import com.cinebase.core.network.*
import com.cinebase.mobile.*
import com.cinebase.mobile.R
import com.cinebase.mobile.ui.*
import kotlinx.coroutines.*
import kotlinx.coroutines.flow.first
import androidx.compose.animation.*
import androidx.compose.foundation.pager.*
import androidx.compose.foundation.selection.selectable
import java.time.LocalDate
import java.time.ZoneId
import java.time.format.DateTimeFormatter
import java.time.format.FormatStyle
import java.time.format.TextStyle
import java.time.temporal.ChronoUnit

/** Days around the one the page was first opened on. Each day is loaded when it comes on screen. */
class CalendarModel(private val api: CineApi) : ViewModel() {
    val first: LocalDate = LocalDate.now().minusDays(BEFORE.toLong())
    val days = mutableStateMapOf<LocalDate, Loadable<CalendarDay>>()

    fun load(day: LocalDate) {
        val now = days[day]
        // A day of which a part is missing is asked for again
        if (now?.loading == true || now?.data?.let { it.movies != null && it.shows != null && it.anime != null } == true) return
        days[day] = Loadable.loading(now?.data)
        viewModelScope.launch {
            // Minutes ahead of UTC on that day, so "today" is today where the phone is, also across a clock change
            val zone = day.atTime(12, 0).atZone(ZoneId.systemDefault()).offset.totalSeconds / 60
            days[day] = try { Loadable(api.calendarDay(day.toString(), zone)) } catch (e: CancellationException) { throw e } catch (e: Exception) { Loadable(now?.data, error = e) }
        }
    }
    companion object { const val BEFORE = 14; const val DAYS = 60 }
}

@Composable
fun CalendarScreen() {
    val app = LocalApp.current
    val vm = viewModel { CalendarModel(app.container.api) }
    val today = LocalDate.now()
    val todayAt = ChronoUnit.DAYS.between(vm.first, today).toInt().coerceIn(0, CalendarModel.DAYS - 1)
    val pager = rememberPagerState(todayAt) { CalendarModel.DAYS }
    val strip = rememberLazyListState((todayAt - 2).coerceAtLeast(0))
    val scope = rememberCoroutineScope()
    val day = vm.first.plusDays(pager.targetPage.toLong())
    val locale = LocalConfiguration.current.locales[0]
    val month = remember(day.year, day.month, locale) { DateTimeFormatter.ofPattern("LLLL yyyy", locale).format(day).replaceFirstChar { it.titlecase(locale) } }

    fun go(i: Int) { scope.launch { if (kotlin.math.abs(i - pager.currentPage) > 3) pager.scrollToPage(i) else pager.animateScrollToPage(i) } }
    // Keeps the chosen day in the middle. It is already there when the page opens; later the strip glides
    var placed by remember { mutableStateOf(false) }
    LaunchedEffect(pager.targetPage) {
        val info = snapshotFlow { strip.layoutInfo }.first { it.visibleItemsInfo.isNotEmpty() }
        val w = info.visibleItemsInfo.first().size
        val middle = -(info.viewportEndOffset + info.viewportStartOffset - w) / 2
        if (placed) strip.animateScrollToItem(pager.targetPage, middle) else strip.scrollToItem(pager.targetPage, middle)
        placed = true
    }
    PageFrame(month, actions = { if (pager.targetPage != todayAt) TextButton(onClick = { go(todayAt) }) { Text("Today", color = Color.White) } }) {
        Column {
            LazyRow(state = strip, contentPadding = PaddingValues(horizontal = LocalSizes.current.margin), horizontalArrangement = Arrangement.spacedBy(6.dp), modifier = Modifier.padding(bottom = 8.dp)) {
                items(CalendarModel.DAYS, key = { it }, contentType = { "day" }) { i -> DayButton(vm.first.plusDays(i.toLong()), i == pager.targetPage, i == todayAt, locale) { go(i) } }
            }
            HorizontalPager(pager, Modifier.weight(1f).fillMaxWidth(), key = { it }, beyondViewportPageCount = 0) { i ->
                val at = vm.first.plusDays(i.toLong())
                LaunchedEffect(at) { vm.load(at) }
                Day(vm.days[at]) { vm.load(at) }
            }
        }
    }
}

@Composable
private fun DayButton(day: LocalDate, on: Boolean, today: Boolean, locale: java.util.Locale, onClick: () -> Unit) {
    val touch = rememberTouch()
    val main = Tones.Main
    val back by animateColorAsState(if (on) main else if (today) Color.White.copy(alpha = .2f) else Tones.Fill, Motion.quick(), label = "day")
    val ink by animateColorAsState(if (on) Tones.OnMain else Color.White, Motion.quick(), label = "ink")
    val spoken = remember(day, locale) { DateTimeFormatter.ofLocalizedDate(FormatStyle.FULL).withLocale(locale).format(day) }
    Column(
        Modifier.press(touch).widthIn(min = 54.dp).heightIn(min = 60.dp).clip(RoundedCornerShape(Corners.Panel)).drawBehind { drawRect(back) }
            .selectable(on, touch, ripple(), role = Role.Tab, onClick = onClick).padding(horizontal = 6.dp, vertical = 8.dp).clearAndSetSemantics { contentDescription = if (today) "Today, $spoken" else spoken; selected = on; onClick { onClick(); true } },
        Arrangement.Center, Alignment.CenterHorizontally,
    ) {
        Text(if (today) "Today" else day.dayOfWeek.getDisplayName(TextStyle.SHORT, locale), style = MaterialTheme.typography.labelMedium, color = ink.copy(alpha = .7f), maxLines = 1)
        Text("${day.dayOfMonth}", style = MaterialTheme.typography.titleLarge, color = ink, maxLines = 1)
    }
}

@Composable
private fun Day(state: Loadable<CalendarDay>?, again: () -> Unit) {
    Stages(state ?: Loadable.loading(), { Blank("The calendar didn’t load", state?.error?.friendly(), Icons.Rounded.CloudOff, "Try again", again) }) { ComesOut(it, again) }
}

@Composable
private fun ComesOut(day: CalendarDay, again: () -> Unit) {
    if (day.movies?.isEmpty() == true && day.shows?.isEmpty() == true && day.anime?.isEmpty() == true) {
        Blank("Nothing comes out on this day", "Try the days around it.", Icons.Rounded.Event)
        return
    }
    LazyVerticalGrid(GridCells.Adaptive(300.dp), Modifier.fillMaxSize(), contentPadding = PaddingValues(bottom = LocalBottomBar.current + 24.dp)) {
        listOf("Movies" to day.movies, "Shows" to day.shows, "Anime" to day.anime).forEach { (name, list) ->
            if (list != null && list.isEmpty()) return@forEach
            item(key = name, span = { GridItemSpan(maxLineSpan) }, contentType = "head") { RowHeader(name) }
            if (list == null) item(key = "$name-failed", span = { GridItemSpan(maxLineSpan) }) {
                Row(Modifier.padding(horizontal = LocalSizes.current.margin), Arrangement.spacedBy(8.dp), Alignment.CenterVertically) {
                    Text("Couldn’t load ${name.lowercase()}.", Modifier.weight(1f), style = MaterialTheme.typography.bodyMedium, color = Tones.Muted)
                    SideButton("Try again", again)
                }
            } else itemsIndexed(list, key = { i, it -> "$name-${it.item.key}#$i" }, contentType = { _, _ -> "title" }) { _, a -> AiringRow(a) }
        }
    }
}

@OptIn(ExperimentalFoundationApi::class)
@Composable
private fun AiringRow(airing: Airing) {
    val app = LocalApp.current
    val context = LocalContext.current
    val item = airing.item
    val haptics = LocalView.current
    val time = remember(item.airingAt) { item.airingAt?.let { android.text.format.DateFormat.getTimeFormat(context).format(java.util.Date((it * 1000).toLong())) } }
    Row(
        Modifier.fillMaxWidth().combinedClickable(onLongClickLabel = "More", onLongClick = { haptics.performHapticFeedback(android.view.HapticFeedbackConstants.LONG_PRESS); app.menuFor = item }) { app.nav.title(item) }
            .padding(horizontal = LocalSizes.current.margin, vertical = 8.dp),
        Arrangement.spacedBy(14.dp), Alignment.CenterVertically,
    ) {
        Picture(Pictures.face(item.posterUrl), null, Modifier.size(58.dp, 87.dp).clip(RoundedCornerShape(Corners.Small)))
        Column(Modifier.weight(1f), Arrangement.spacedBy(3.dp)) {
            Text(item.name, style = MaterialTheme.typography.titleSmall, maxLines = 2, overflow = TextOverflow.Ellipsis)
            airing.what().takeIf { it.isNotEmpty() }?.let { Text(it, style = MaterialTheme.typography.bodySmall, color = Tones.Muted, maxLines = 2, overflow = TextOverflow.Ellipsis) }
            Row(horizontalArrangement = Arrangement.spacedBy(10.dp)) {
                (time ?: item.network)?.let { Text(it, Modifier.weight(1f, fill = false), style = MaterialTheme.typography.labelMedium, color = if (time != null) LocalCineTheme.current.accent else Tones.Dim, maxLines = 1, overflow = TextOverflow.Ellipsis) }
                item.rating?.takeIf { it > 0 }?.let { Text("★ " + String.format(java.util.Locale.US, "%.1f", it), style = MaterialTheme.typography.labelMedium, color = Tones.Star) }
            }
        }
    }
}
