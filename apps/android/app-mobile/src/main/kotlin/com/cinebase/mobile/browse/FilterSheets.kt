@file:OptIn(ExperimentalLayoutApi::class)

package com.cinebase.mobile.browse

import androidx.compose.foundation.background
import androidx.compose.foundation.border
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
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.foundation.verticalScroll
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.rounded.Check
import androidx.compose.material3.Icon
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.ModalBottomSheet
import androidx.compose.material3.RangeSlider
import androidx.compose.material3.SliderDefaults
import androidx.compose.material3.Text
import androidx.compose.material3.TextButton
import androidx.compose.material3.rememberModalBottomSheetState
import androidx.compose.runtime.Composable
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.rememberCoroutineScope
import androidx.compose.runtime.saveable.rememberSaveable
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.semantics.Role
import androidx.compose.ui.semantics.contentDescription
import androidx.compose.ui.semantics.heading
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.text.style.TextAlign
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.dp
import com.cinebase.core.model.Choice
import com.cinebase.mobile.ui.LocalSizes
import com.cinebase.mobile.ui.MainButton
import com.cinebase.mobile.ui.Pick
import com.cinebase.mobile.ui.Picture
import com.cinebase.mobile.ui.Tones
import kotlinx.coroutines.launch
import kotlin.math.roundToInt

/** The choices of one filter. A tap chooses and closes. */
@Composable
internal fun ChoiceSheet(group: FilterGroup, now: String?, onChoose: (String?) -> Unit, onClose: () -> Unit) {
    val sheet = rememberModalBottomSheetState()
    val scope = rememberCoroutineScope()
    fun choose(id: String?) { onChoose(id); scope.launch { sheet.hide() }.invokeOnCompletion { onClose() } }
    val isSort = group.key == Filters.SORT
    val chosen = now ?: if (isSort) group.choices.first().key else null
    val list = rememberLazyListState(initialFirstVisibleItemIndex = (group.choices.indexOfFirst { it.key == chosen } - 2).coerceAtLeast(0))

    ModalBottomSheet(onClose, sheetState = sheet, containerColor = MaterialTheme.colorScheme.surfaceVariant, contentColor = Color.White) {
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
        if (logo != null) Picture(logo, null, Modifier.size(36.dp).clip(RoundedCornerShape(8.dp)))
        Text(name, Modifier.weight(1f), style = MaterialTheme.typography.bodyLarge, color = if (on) Color.White else Tones.Muted)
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

    ModalBottomSheet(onClose, sheetState = sheet, containerColor = MaterialTheme.colorScheme.surfaceVariant, contentColor = Color.White) {
        Row(Modifier.fillMaxWidth().padding(start = 24.dp, end = 12.dp), verticalAlignment = Alignment.CenterVertically) {
            Text("Filters", Modifier.weight(1f).semantics { heading() }, style = MaterialTheme.typography.titleLarge)
            TextButton({ put(Filters.cleared(draft)) }, enabled = draft != Filters.cleared(draft)) { Text("Clear all") }
        }
        Column(Modifier.weight(1f, fill = false).verticalScroll(rememberScrollState()).padding(bottom = 12.dp)) {
            groups.forEach { g ->
                // Anime has one year, films and shows from … to …
                val isRange = g.key == Filters.YEAR && set.formats.isEmpty()
                Row(Modifier.padding(horizontal = 24.dp).padding(top = 14.dp, bottom = 2.dp), horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                    Text(g.label, Modifier.semantics { heading() }, style = MaterialTheme.typography.titleSmall)
                    if (isRange) Text(Filters.yearText(draft) ?: "Any", style = MaterialTheme.typography.titleSmall, color = Tones.Muted)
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
        MainButton(
            "Show results", { onDone(draft); scope.launch { sheet.hide() }.invokeOnCompletion { onClose() } },
            Modifier.fillMaxWidth().padding(horizontal = 24.dp).padding(top = 8.dp, bottom = 12.dp), icon = null,
        )
    }
}

@Composable
private fun Service(c: Choice, on: Boolean, onClick: () -> Unit) {
    Column(
        Modifier.width(76.dp).clip(RoundedCornerShape(12.dp)).selectable(on, role = Role.RadioButton, onClick = onClick).padding(vertical = 6.dp),
        horizontalAlignment = Alignment.CenterHorizontally, verticalArrangement = Arrangement.spacedBy(6.dp),
    ) {
        val shape = RoundedCornerShape(14.dp)
        Box(contentAlignment = Alignment.Center) {
            Picture(c.logo, null, Modifier.size(56.dp).clip(shape).then(if (on) Modifier.border(3.dp, Tones.Main, shape) else Modifier))
            if (on) Box(Modifier.size(26.dp).clip(RoundedCornerShape(13.dp)).background(Tones.Main), contentAlignment = Alignment.Center) {
                Icon(Icons.Rounded.Check, null, tint = Tones.OnMain, modifier = Modifier.size(18.dp))
            }
        }
        Text(c.name, style = MaterialTheme.typography.labelMedium, color = if (on) Color.White else Tones.Muted, maxLines = 1, overflow = TextOverflow.Ellipsis, textAlign = TextAlign.Center)
    }
}

@Composable
private fun Years(set: FilterSet, query: Map<String, String>, onChange: (Map<String, String>) -> Unit) {
    val range = remember(query, set) { Filters.years(query, set) }
    RangeSlider(
        value = range.first.toFloat()..range.last.toFloat(),
        onValueChange = { onChange(Filters.withYears(query, it.start.roundToInt()..it.endInclusive.roundToInt(), set)) },
        modifier = Modifier.padding(horizontal = 24.dp).semantics { contentDescription = "Years" },
        valueRange = set.firstYear.toFloat()..set.lastYear.toFloat(),
        colors = SliderDefaults.colors(thumbColor = Tones.Main, activeTrackColor = Tones.Main, inactiveTrackColor = Tones.Line),
    )
}
