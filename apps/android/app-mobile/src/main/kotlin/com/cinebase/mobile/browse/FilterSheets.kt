@file:OptIn(ExperimentalLayoutApi::class)

package com.cinebase.mobile.browse

import androidx.compose.animation.animateColorAsState
import androidx.compose.animation.fadeIn
import androidx.compose.animation.fadeOut
import androidx.compose.animation.scaleIn
import androidx.compose.foundation.background
import androidx.compose.foundation.border
import androidx.compose.foundation.gestures.awaitEachGesture
import androidx.compose.foundation.gestures.awaitFirstDown
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.ExperimentalLayoutApi
import androidx.compose.foundation.layout.FlowRow
import androidx.compose.foundation.layout.PaddingValues
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.defaultMinSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.layout.width
import androidx.compose.foundation.lazy.LazyColumn
import androidx.compose.foundation.lazy.LazyRow
import androidx.compose.foundation.lazy.items
import androidx.compose.foundation.lazy.rememberLazyListState
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.selection.selectable
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.foundation.verticalScroll
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.rounded.Check
import androidx.compose.material3.ButtonDefaults
import androidx.compose.material3.HorizontalDivider
import androidx.compose.material3.Icon
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.ModalBottomSheet
import androidx.compose.material3.RangeSlider
import androidx.compose.material3.SliderDefaults
import androidx.compose.material3.Text
import androidx.compose.material3.TextButton
import androidx.compose.material3.rememberModalBottomSheetState
import androidx.compose.material3.ripple
import androidx.compose.runtime.Composable
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.rememberCoroutineScope
import androidx.compose.runtime.rememberUpdatedState
import androidx.compose.runtime.saveable.rememberSaveable
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.input.pointer.PointerEventPass
import androidx.compose.ui.input.pointer.pointerInput
import androidx.compose.ui.semantics.Role
import androidx.compose.ui.semantics.clearAndSetSemantics
import androidx.compose.ui.semantics.contentDescription
import androidx.compose.ui.semantics.heading
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.text.style.TextAlign
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.dp
import com.cinebase.core.model.Choice
import com.cinebase.mobile.ui.Corners
import com.cinebase.mobile.ui.MainButton
import com.cinebase.mobile.ui.Motion
import com.cinebase.mobile.ui.Pick
import com.cinebase.mobile.ui.Picture
import com.cinebase.mobile.ui.Tones
import com.cinebase.mobile.ui.press
import com.cinebase.mobile.ui.rememberTouch
import kotlin.math.abs
import kotlinx.coroutines.launch
import kotlin.math.roundToInt

private val SheetShape = RoundedCornerShape(topStart = Corners.Sheet, topEnd = Corners.Sheet)

/** The choices of one filter. A tap chooses and closes. */
@Composable
internal fun ChoiceSheet(group: FilterGroup, now: String?, onChoose: (String?) -> Unit, onClose: () -> Unit) {
    val sheet = rememberModalBottomSheetState()
    val scope = rememberCoroutineScope()
    fun choose(id: String?) { onChoose(id); scope.launch { sheet.hide() }.invokeOnCompletion { onClose() } }
    val isSort = group.key == Filters.SORT
    val chosen = now ?: if (isSort) group.choices.first().key else null
    val list = rememberLazyListState(initialFirstVisibleItemIndex = (group.choices.indexOfFirst { it.key == chosen } - 2).coerceAtLeast(0))

    ModalBottomSheet(onClose, sheetState = sheet, shape = SheetShape, containerColor = Tones.Panel, contentColor = Color.White) {
        Text(group.label, Modifier.padding(horizontal = 24.dp).padding(bottom = 8.dp).semantics { heading() }, style = MaterialTheme.typography.titleLarge)
        LazyColumn(state = list, contentPadding = PaddingValues(bottom = 16.dp)) {
            if (!isSort) item(key = "any") { ChoiceLine("Any", null, chosen == null) { choose(null) } }
            items(group.choices, key = { it.key }) { c -> ChoiceLine(c.name, c.logo, c.key == chosen) { choose(c.key) } }
        }
    }
}

@Composable
private fun ChoiceLine(name: String, logo: String?, on: Boolean, onClick: () -> Unit) {
    Row(
        Modifier.fillMaxWidth().selectable(on, role = Role.RadioButton, onClick = onClick).defaultMinSize(minHeight = 52.dp).padding(horizontal = 24.dp, vertical = 8.dp),
        horizontalArrangement = Arrangement.spacedBy(14.dp), verticalAlignment = Alignment.CenterVertically,
    ) {
        if (logo != null) Picture(logo, null, Modifier.size(36.dp).clip(RoundedCornerShape(Corners.Small)))
        Text(name, Modifier.weight(1f), style = if (on) MaterialTheme.typography.titleMedium else MaterialTheme.typography.bodyLarge, color = if (on) Color.White else Color.White.copy(alpha = .86f))
        if (on) Icon(Icons.Rounded.Check, null, tint = MaterialTheme.colorScheme.primary)
    }
}

/** Every filter at once. Nothing changes behind it until "Show results". */
@Composable
internal fun AllFiltersSheet(set: FilterSet, groups: List<FilterGroup>, query: Map<String, String>, onDone: (Map<String, String>) -> Unit, onClose: () -> Unit) {
    val sheet = rememberModalBottomSheetState(skipPartiallyExpanded = true)
    val scope = rememberCoroutineScope()
    var draft by rememberSaveable { mutableStateOf(HashMap(query)) }
    fun put(next: Map<String, String>) { draft = HashMap(next) }

    ModalBottomSheet(onClose, sheetState = sheet, shape = SheetShape, containerColor = Tones.Panel, contentColor = Color.White) {
        Row(Modifier.fillMaxWidth().padding(start = 24.dp, end = 12.dp), verticalAlignment = Alignment.CenterVertically) {
            val count = Filters.count(draft)
            Text(if (count > 0) "Filters · $count" else "Filters", Modifier.weight(1f).semantics { heading() }, style = MaterialTheme.typography.titleLarge)
            TextButton({ put(Filters.cleared(draft)) }, enabled = draft != Filters.cleared(draft), colors = ButtonDefaults.textButtonColors(contentColor = Color.White, disabledContentColor = Tones.Dim.copy(alpha = .3f))) { Text("Clear all") }
        }
        Column(Modifier.weight(1f, fill = false).verticalScroll(rememberScrollState()).padding(bottom = 12.dp)) {
            groups.forEach { g ->
                // Anime has one year, films and shows from … to …
                val isRange = g.key == Filters.YEAR && set.formats.isEmpty()
                Row(Modifier.padding(horizontal = 24.dp).padding(top = 18.dp, bottom = 4.dp), horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                    Text(g.label, Modifier.semantics { heading() }, style = MaterialTheme.typography.titleMedium)
                    if (isRange) Text(Filters.yearText(draft) ?: "Any", style = MaterialTheme.typography.bodyLarge, color = Tones.Muted)
                }
                val chosen = draft[g.key] ?: if (g.key == Filters.SORT) g.choices.first().key else null
                val toggle = { c: Choice -> put(Filters.with(draft, g, c.key.takeIf { it != chosen })) }
                when {
                    isRange -> Years(set, draft, ::put)
                    g.key == "genre" -> FlowRow(Modifier.padding(horizontal = 24.dp), horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                        g.choices.forEach { c -> Pick(c.name, c.key == chosen, { toggle(c) }) }
                    }
                    else -> {
                        val at = rememberLazyListState(initialFirstVisibleItemIndex = g.choices.indexOfFirst { it.key == chosen }.coerceAtLeast(0))
                        LazyRow(state = at, contentPadding = PaddingValues(horizontal = if (g.choices.first().logo != null) 14.dp else 24.dp), horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                            items(g.choices, key = { it.key }) { c ->
                                if (c.logo != null) Service(c, c.key == chosen) { toggle(c) } else Pick(c.name, c.key == chosen, { toggle(c) })
                            }
                        }
                    }
                }
            }
        }
        HorizontalDivider(color = Tones.Line)
        MainButton(
            "Show results", { onDone(draft); scope.launch { sheet.hide() }.invokeOnCompletion { onClose() } },
            Modifier.fillMaxWidth().padding(horizontal = 24.dp).padding(vertical = 12.dp), icon = null,
        )
    }
}

@Composable
private fun Service(c: Choice, on: Boolean, onClick: () -> Unit) {
    val touch = rememberTouch()
    val edge by animateColorAsState(if (on) Tones.Main else Color.White.copy(alpha = .14f), Motion.quick(), label = "service")
    Column(
        Modifier.width(76.dp).press(touch).clip(RoundedCornerShape(Corners.Panel)).selectable(on, touch, ripple(), role = Role.RadioButton, onClick = onClick).padding(vertical = 6.dp),
        horizontalAlignment = Alignment.CenterHorizontally, verticalArrangement = Arrangement.spacedBy(6.dp),
    ) {
        val shape = RoundedCornerShape(Corners.Panel)
        Box(contentAlignment = Alignment.Center) {
            Picture(c.logo, null, Modifier.size(56.dp).clip(shape).border(if (on) 2.5.dp else 1.dp, edge, shape))
            androidx.compose.animation.AnimatedVisibility(on, enter = fadeIn(Motion.quick()) + scaleIn(Motion.quick(), .6f), exit = fadeOut(Motion.quick())) {
                Box(Modifier.size(26.dp).clip(CircleShape).background(Tones.Main), contentAlignment = Alignment.Center) {
                    Icon(Icons.Rounded.Check, null, tint = Tones.OnMain, modifier = Modifier.size(18.dp))
                }
            }
        }
        Text(c.name, style = MaterialTheme.typography.labelMedium, color = if (on) Color.White else Tones.Muted, maxLines = 1, overflow = TextOverflow.Ellipsis, textAlign = TextAlign.Center)
    }
}

@Composable
private fun Years(set: FilterSet, query: Map<String, String>, onChange: (Map<String, String>) -> Unit) {
    val range = remember(query, set) { Filters.years(query, set) }
    val now by rememberUpdatedState(query)
    val change by rememberUpdatedState(onChange)
    // The slider answers to any touch: a finger that only scrolls the sheet past it would change the years
    val scrolling = remember { booleanArrayOf(false) }
    val guard = Modifier.pointerInput(Unit) {
        awaitEachGesture {
            val down = awaitFirstDown(requireUnconsumed = false, pass = PointerEventPass.Initial)
            val before = now
            scrolling[0] = false
            var sideways = false
            do {
                val e = awaitPointerEvent(PointerEventPass.Initial)
                val d = (e.changes.firstOrNull { it.id == down.id } ?: break).position - down.position
                if (!scrolling[0] && !sideways && d.getDistance() > viewConfiguration.touchSlop) {
                    if (abs(d.y) > abs(d.x)) { scrolling[0] = true; if (now != before) change(before) } else sideways = true
                }
            } while (e.changes.any { it.pressed })
        }
    }
    RangeSlider(
        value = range.first.toFloat()..range.last.toFloat(),
        onValueChange = { if (!scrolling[0]) onChange(Filters.withYears(query, it.start.roundToInt()..it.endInclusive.roundToInt(), set)) },
        modifier = guard.padding(horizontal = 24.dp).semantics { contentDescription = "Years" },
        valueRange = set.firstYear.toFloat()..set.lastYear.toFloat(),
        colors = SliderDefaults.colors(thumbColor = Tones.Main, activeTrackColor = Tones.Main, inactiveTrackColor = Tones.Line),
    )
    Row(Modifier.fillMaxWidth().padding(horizontal = 24.dp).clearAndSetSemantics { }, horizontalArrangement = Arrangement.SpaceBetween) {
        Text("${set.firstYear}", style = MaterialTheme.typography.labelMedium, color = Tones.Muted)
        Text("${set.lastYear}", style = MaterialTheme.typography.labelMedium, color = Tones.Muted)
    }
}
